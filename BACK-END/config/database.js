const path = require('node:path');

const railwayPrivateHost = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+railway\.internal$/i;

function databaseConfig(env = process.env) {
    const mode = env.NODE_ENV || 'development';
    if (!['development', 'test', 'production'].includes(mode)) throw new Error('Invalid NODE_ENV.');
    const setting = mode === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
    let url;
    try {
        url = new URL(env[setting]);
    } catch {
        throw new Error(`A valid ${setting} is required.`);
    }
    if (
        !['postgres:', 'postgresql:'].includes(url.protocol) ||
        !url.hostname ||
        !url.username ||
        !/^\/[^/]+$/.test(url.pathname) ||
        url.hash
    ) {
        throw new Error(`Invalid ${setting}.`);
    }

    const socket = url.searchParams.get('host');
    const sslMode = url.searchParams.get('sslmode') || (mode === 'production' ? 'verify-full' : 'disable');
    if (
        [...url.searchParams.keys()].some(key => !['host', 'sslmode'].includes(key)) ||
        (socket !== null && (!path.isAbsolute(socket) || mode === 'production')) ||
        !['disable', 'require', 'verify-full'].includes(sslMode) ||
        (mode === 'production' && sslMode === 'disable')
    ) {
        throw new Error('Unsupported database connection options.');
    }
    const allowSelfSigned = env.DB_ALLOW_SELF_SIGNED === 'true';
    if (
        allowSelfSigned &&
        (mode !== 'production' ||
            sslMode !== 'require' ||
            url.searchParams.getAll('sslmode').length !== 1 ||
            !railwayPrivateHost.test(url.hostname))
    ) {
        throw new Error(
            'DB_ALLOW_SELF_SIGNED requires production, sslmode=require and a private .railway.internal database hostname.'
        );
    }
    const ssl = sslMode === 'disable' ? false : { rejectUnauthorized: !allowSelfSigned };
    if (ssl && !allowSelfSigned && env.DB_SSL_CA) ssl.ca = env.DB_SSL_CA.replace(/\\n/g, '\n');

    const max = Number(env.DB_POOL_MAX || 5);
    if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error('Invalid DB_POOL_MAX.');
    return {
        dialect: 'postgres',
        host: socket || url.hostname.replace(/^\[|\]$/g, ''),
        port: Number(url.port || 5432),
        database: decodeURIComponent(url.pathname.slice(1)),
        username: decodeURIComponent(url.username),
        password: decodeURIComponent(url.password),
        logging: false,
        pool: { max, min: 0, acquire: 10000, idle: 10000 },
        dialectOptions: {
            connectionTimeoutMillis: 5000,
            ssl
        }
    };
}

module.exports = databaseConfig;
