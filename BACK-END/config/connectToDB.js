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

module.exports = async function connectToDB(env = process.env) {
    const settings = storageConfig(env);
    const sequelize = new Sequelize(databaseConfig(env));
    let remote, cleanupTimer, cleanup;
    async function close() {
        clearInterval(cleanupTimer);
        await cleanup;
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
            '20261129000100-add-profile-share-design.js'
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
        const studio = require('../services/studio')(sequelize, storage.background, events);
        if (env.NODE_ENV !== 'test') {
            const sweep = () => {
                cleanup ??= Promise.all([avatars.sweep(), covers.sweep(), studio.sweep()])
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
            duo: require('../services/duo')(sequelize, events),
            events,
            studio,
            db: sequelize,
            limits,
            avatars,
            covers,
            replies: replyService(sequelize),
            usernames: usernameService(sequelize, models, limits),
            messaging: messagingService(sequelize, models, limits, events),
            moderation: moderationService(sequelize),
            auth: createAuth(sequelize, models, config.secret),
            config,
            close
        };
    } catch (error) {
        await close();
        throw error;
    }
};
