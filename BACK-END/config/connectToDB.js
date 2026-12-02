const { Sequelize, QueryTypes } = require('sequelize');
const databaseConfig = require('./database');
const defineModels = require('../models');
const messagingService = require('../services/messaging');
const moderationService = require('../services/moderation');
const createAuth = require('../services/auth');
const profileConfig = require('./profile');
const { replyService } = require('../services/replies');
const { avatarService, coverService } = require('../services/avatars');
const usernameService = require('../services/usernames');
const localAvatars = require('../storage/avatars');
const r2Storage = require('../storage/r2');
const { storageConfig } = require('./storage');
const authConfig = require('./auth');
const integrationConfig = require('./integrations');
const createDelivery = require('../services/delivery');
const { createWebPush } = require('../services/web-push');
const createNotifications = require('../services/notifications');
const { sendEmail } = require('../services/email');
const createAccountSecurity = require('../services/account-security');
const createOAuth = require('../services/oauth');
const createTurnstile = require('../services/turnstile');
const senderSafety = require('../services/sender-safety');

module.exports = async function connectToDB(env = process.env, { request = fetch, pushTransport } = {}) {
    const settings = storageConfig(env);
    const sequelize = new Sequelize(databaseConfig(env));
    let remote, cleanupTimer, cleanup, deliveryTimer, delivering;
    async function close() {
        clearInterval(cleanupTimer);
        clearInterval(deliveryTimer);
        await Promise.all([cleanup, delivering]);
        remote?.close();
        await sequelize.close();
    }
    try {
        const models = defineModels(sequelize);
        const requiredMigrations = [
            '20261127000100-create-messaging-foundation.js',
            '20261127000300-add-accounts-and-inbox.js',
            '20261127000500-add-message-moderation.js',
            '20261127000700-add-replies-and-profile-customization.js',
            '20261127000900-add-public-reply-moderation.js',
            '20261127001100-add-profile-covers.js',
            '20261128000100-public-addresses.js',
            '20261128000200-question-library.js',
            '20261128000300-studio.js',
            '20261128000400-duo.js',
            '20261129000100-add-profile-share-design.js',
            '20261129000200-account-security.js',
            '20261129000300-notifications.js',
            '20261129000350-auth-hotfix.js',
            '20261129000360-optional-email-verification.js',
            '20261129000370-threads-and-sender-safety.js',
            '20261129000400-admin-console.js',
            '20261202000100-plain-message-links.js',
            '20261202000200-link-visits.js'
        ];
        const migrations = await sequelize.query(
            'SELECT name FROM "SequelizeMeta" WHERE name = ANY($1::text[])',
            {
                bind: [requiredMigrations],
                type: QueryTypes.SELECT
            }
        );
        if (migrations.length !== requiredMigrations.length)
            throw new Error('Required migrations are pending.');
        const config = authConfig(env);
        const integrations = integrationConfig(env, config.production);
        config.integrations = integrations;
        const limits = profileConfig(env);
        let storage;
        if (settings.provider === 'r2') {
            remote = r2Storage(settings);
            await remote.check();
            storage = remote;
        } else {
            storage = {
                avatar: localAvatars(settings.directories.avatar),
                background: localAvatars(
                    require('node:path').join(settings.directories.cover, 'studio'),
                    'background'
                ),
                cover: localAvatars(settings.directories.cover, 'cover')
            };
        }
        const avatars = avatarService(sequelize, models, storage.avatar);
        const covers = coverService(sequelize, models, storage.cover);
        const events = new (require('node:events').EventEmitter)();
        const jobs = createDelivery(sequelize, config.secret);
        const webPush = createWebPush(integrations.push, pushTransport);
        const notifications = createNotifications(sequelize, jobs, integrations, webPush, events);
        const securityEvent = async (user, kind, id, locale, transaction) => {
            await notifications.recordSafely(user.id, 'security', {
                dedupe: kind + ':' + id,
                kind,
                locale,
                user,
                transaction
            });
        };
        const auth = createAuth(sequelize, models, config.secret, securityEvent);
        const accounts = createAccountSecurity(
            sequelize,
            models,
            auth,
            config.secret,
            integrations.mail,
            jobs,
            securityEvent
        );
        const oauth = createOAuth(sequelize, models, auth, accounts, integrations, securityEvent, request);
        const turnstile = createTurnstile(sequelize, integrations.turnstile, config.secret, request);
        const senders = {
            ...(integrations.mail && {
                email: async (job, id, owner) => {
                    if (!job.checkAddress || (await notifications.emailAllowed(owner, job)))
                        await sendEmail(integrations.mail, integrations.origin, job, id, request);
                }
            }),
            ...(webPush && { push: notifications.pushDelivery })
        };
        const drain = () => {
            delivering ??= jobs
                .drain(senders)
                .catch(() => console.warn(JSON.stringify({ event: 'delivery_queue_unavailable' })))
                .finally(() => {
                    delivering = undefined;
                });
            return delivering;
        };
        if (Object.keys(senders).length && env.NODE_ENV !== 'test') {
            deliveryTimer = setInterval(drain, 5000);
            deliveryTimer.unref();
        }
        const safety = senderSafety(config.secret);
        const studio = require('../services/studio')(
            sequelize,
            storage.background,
            events,
            notifications,
            safety
        );
        const visits = require('../services/visits')(sequelize, safety);
        if (env.NODE_ENV !== 'test') {
            const sweep = () => {
                cleanup ??= Promise.all([
                    avatars.sweep(),
                    covers.sweep(),
                    studio.sweep(),
                    notifications.sweep(),
                    visits.sweep(),
                    jobs.sweep(),
                    oauth.sweep(),
                    turnstile.sweep()
                ])
                    .catch(() =>
                        console.warn(JSON.stringify({ level: 'warn', event: 'media_cleanup_failed' }))
                    )
                    .finally(() => {
                        cleanup = undefined;
                    });
                return cleanup;
            };
            await sweep();
            cleanupTimer = setInterval(sweep, 86400000);
            cleanupTimer.unref();
        }
        return {
            admin: {
                security: require('../services/admin/security')(sequelize, config.secret),
                data: require('../services/admin/console')(sequelize, {
                    channels: { email: senders.email, push: senders.push },
                    env
                })
            },
            duo: require('../services/duo')(sequelize, events, notifications),
            events,
            studio,
            db: sequelize,
            limits,
            avatars,
            covers,
            replies: replyService(sequelize),
            usernames: usernameService(sequelize, models, limits),
            messaging: messagingService(sequelize, models, limits, events, notifications, safety),
            moderation: moderationService(sequelize),
            auth,
            accounts,
            oauth,
            turnstile,
            notifications,
            visits,
            drain,
            config,
            close
        };
    } catch (error) {
        await close();
        throw error;
    }
};
