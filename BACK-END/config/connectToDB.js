const { Sequelize, QueryTypes } = require('sequelize');
const databaseConfig = require('./database');
const defineModels = require('../models');
const messagingService = require('../services/messaging');

module.exports = async function connectToDB(env = process.env) {
    const sequelize = new Sequelize(databaseConfig(env));
    try {
        const models = defineModels(sequelize);
        const migration = await sequelize.query(
            'SELECT name FROM "SequelizeMeta" WHERE name = $1',
            { bind: ['20261127000100-create-messaging-foundation.js'], type: QueryTypes.SELECT, plain: true }
        );
        if (!migration) throw new Error('The foundation migration is pending.');
        return {
            messaging: messagingService(sequelize, models),
            close: () => sequelize.close()
        };
    } catch (error) {
        await sequelize.close();
        throw error;
    }
};
