const { Sequelize, QueryTypes } = require('sequelize');
const databaseConfig = require('./database');
const defineModels = require('../models');
const messagingService = require('../services/messaging');
const moderationService = require('../services/moderation');
const createAuth = require('../services/auth');
const path = require('node:path');
const profileConfig = require('./profile');
const { replyService } = require('../services/replies');
const { avatarService, coverService } = require('../services/avatars');
const usernameService = require('../services/usernames');
const localAvatars = require('../storage/avatars');
const authConfig = require('./auth');

module.exports = async function connectToDB(env = process.env) {
    const sequelize = new Sequelize(databaseConfig(env));
    try {
        const models = defineModels(sequelize);
        const requiredMigrations = [
            '20261127000100-create-messaging-foundation.js',
            '20261127000300-add-accounts-and-inbox.js',
            '20261127000500-add-message-moderation.js',
            '20261127000700-add-replies-and-profile-customization.js',
            '20261127000900-add-public-reply-moderation.js',
            '20261127001100-add-profile-covers.js'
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
        const directory =
            env.ROASTRUTH_AVATAR_DIRECTORY ||
            path.resolve(__dirname, '..', '.cache', 'avatars' + (env.NODE_ENV === 'test' ? '-test' : ''));
        const avatars = avatarService(sequelize, models, localAvatars(directory));
        const coverDirectory =
            env.ROASTRUTH_COVER_DIRECTORY ||
            path.resolve(__dirname, '..', '.cache', 'covers' + (env.NODE_ENV === 'test' ? '-test' : ''));
        const covers = coverService(sequelize, models, localAvatars(coverDirectory, 'cover'));
        if (env.NODE_ENV !== 'test') await Promise.all([avatars.sweep(), covers.sweep()]);
        return {
            limits,
            avatars,
            covers,
            replies: replyService(sequelize),
            usernames: usernameService(sequelize, models, limits),
            messaging: messagingService(sequelize, models, limits),
            moderation: moderationService(sequelize),
            auth: createAuth(sequelize, models, config.secret),
            config,
            close: () => sequelize.close()
        };
    } catch (error) {
        await sequelize.close();
        throw error;
    }
};
