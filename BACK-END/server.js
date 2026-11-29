const path = require('node:path');
const { once } = require('node:events');
const createApp = require('./app');
const connectToDB = require('./config/connectToDB');

async function startServer(env = process.env, adapters) {
    const port = Number(env.PORT || 9000);
    const minimumPort = env.NODE_ENV === 'test' ? 0 : 1;
    if (!Number.isInteger(port) || port < minimumPort || port > 65535) {
        throw new Error('Invalid port.');
    }

    const { close, ...services } = await connectToDB(env, adapters);
    try {
        const server = require('node:http').createServer(createApp(services));
        const stopRealtime = require('./services/realtime')(server, services);
        server.listen(port, env.HOST);
        await once(server, 'listening');
        return {
            server,
            drain: services.drain,
            async stop() {
                try {
                    await stopRealtime();
                } finally {
                    await close();
                }
            }
        };
    } catch (error) {
        await close();
        throw error;
    }
}

if (require.main === module) {
    if (process.env.NODE_ENV !== 'test') {
        require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
    }
    startServer()
        .then(({ stop }) => {
            console.info('Server is ready.');
            const shutdown = () => {
                process.removeListener('SIGTERM', shutdown);
                process.removeListener('SIGINT', shutdown);
                stop().catch(() => {
                    process.exitCode = 1;
                });
            };
            process.on('SIGTERM', shutdown);
            process.on('SIGINT', shutdown);
        })
        .catch(() => {
            console.error('Server startup failed. Check server, database, and media storage configuration.');
            process.exitCode = 1;
        });
}

module.exports = startServer;
