const { Sequelize, QueryTypes } = require('sequelize');
const databaseConfig = require('./database');
const defineModels = require('../models');
const messagingService = require('../services/messaging');
const moderationService = require('../services/moderation');
const createAuth = require('../services/auth');
const authConfig = require('./auth');

module.exports = async function connectToDB(env = process.env) {
    const sequelize = new Sequelize(databaseConfig(env));
    try {
        const models = defineModels(sequelize);
        const requiredMigrations = [
            '20261127000100-create-messaging-foundation.js',
            '20261127000300-add-accounts-and-inbox.js',
            '20261127000500-add-message-moderation.js'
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
        return {
            messaging: messagingService(sequelize, models),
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
