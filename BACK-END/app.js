const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const userRoutes = require('./routes/user');
const messageRoutes = require('./routes/messages');
const authRoutes = require('./routes/auth');
const privateRoutes = require('./routes/private');
const authMiddleware = require('./middleware/auth');
const errorHandler = require('./middleware/errHandler');

const { publicReplies } = require('./routes/replies');
const profileConfig = require('./config/profile');

function createApp({
    messaging,
    events,
    duo,
    studio,
    db,
    auth,
    moderation,
    config,
    replies,
    avatars,
    covers,
    usernames,
    accounts,
    oauth,
    turnstile,
    notifications,
    visits,
    admin,
    limits = profileConfig({})
}) {
    const app = express();
    app.disable('x-powered-by');
    app.locals.messaging = messaging;
    app.locals.events = events;
    const security = authMiddleware(auth, config);
    app.locals.proxyConfigured = Boolean(config.integrations?.proxy);
    app.use(require('./middleware/proxy')(config.integrations?.proxy));
    app.use(helmet(config.production ? {} : { strictTransportSecurity: false }));
    app.use(
        cors({
            origin: (origin, callback) => callback(null, config.origins.has(origin)),
            credentials: true,
            methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
            allowedHeaders: ['Content-Type', 'X-Roastruth-Request', 'X-Roastruth-Challenge']
        })
    );
    app.use(express.json({ limit: '32kb' }));
    if (duo) app.use('/api/duo', require('./routes/duo')(duo, security));
    if (studio) app.use('/api/studio', require('./routes/studio')(studio, security, turnstile));
    if (db) app.use('/api/library', require('./routes/library')(db, security));
    app.use('/api/auth', authRoutes(auth, security, { accounts, oauth, turnstile, config, usernames }));
    if (notifications)
        app.use('/api/me/notifications', require('./routes/notifications')(notifications, security));
    if (visits) {
        const { publicVisits, ownerVisits } = require('./routes/visits');
        app.use('/api/visits', publicVisits(visits, security));
        app.use('/api/me/visits', ownerVisits(visits, security));
    }
    app.use(
        '/api/me',
        privateRoutes(messaging, moderation, security, { replies, avatars, covers, usernames, limits })
    );
    if (admin)
        app.use(
            '/api/admin',
            require('./routes/admin')(admin.security, admin.data, security, { avatars, covers })
        );
    app.get('/api/addresses/:handle', security.noStore, async (req, res) => {
        const handle = req.params.handle;
        const data = handle.length <= 128 && (await messaging.resolveAddress(handle));
        return data ? res.json(data) : res.status(404).json({ error: 'Address unavailable.' });
    });
    app.use('/api/users', userRoutes(messaging, avatars, covers, security));
    app.use('/api/replies', publicReplies(replies, moderation, security, { messaging, turnstile }));
    app.use('/api', messageRoutes(security, turnstile));
    app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
    app.use(errorHandler);
    return app;
}

module.exports = createApp;
