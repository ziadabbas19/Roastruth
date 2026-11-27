const path = require('node:path');
const databaseConfig = require('./database');

const envArg = process.argv.findIndex(arg => arg === '--env' || arg.startsWith('--env='));
if (envArg !== -1) {
    const argument = process.argv[envArg];
    const requested = argument === '--env' ? process.argv[envArg + 1] : argument.slice(6);
    if (!requested || (process.env.NODE_ENV && process.env.NODE_ENV !== requested)) {
        throw new Error('The CLI environment must agree with NODE_ENV.');
    }
    process.env.NODE_ENV = requested;
}

if (process.env.NODE_ENV !== 'test') {
    require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
}

module.exports = {
    ...databaseConfig(),
    seederStorage: 'sequelize'
};
