const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const userRoutes = require('./routes/user');
const messageRoutes = require('./routes/messages');
const authRoutes = require('./routes/auth');
const privateRoutes = require('./routes/private');
const moderationRoutes = require('./routes/moderation');
const authMiddleware = require('./middleware/auth');
const errorHandler = require('./middleware/errHandler');

const { publicReplies } = require('./routes/replies');
const profileConfig = require('./config/profile');

function createApp({
    messaging,
    auth,
    moderation,
    config,
    replies,
    avatars,
    covers,
    usernames,
    limits = profileConfig({})
}) {
    const app = express();
    app.disable('x-powered-by');
    app.locals.messaging = messaging;
    const security = authMiddleware(auth, config);
    app.use(helmet(config.production ? {} : { strictTransportSecurity: false }));
    app.use(
        cors({
            origin: (origin, callback) => callback(null, config.origins.has(origin)),
            credentials: true,
            methods: ['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'],
            allowedHeaders: ['Content-Type', 'X-Roastruth-Request']
        })
    );
    app.use(express.json({ limit: '32kb' }));
    app.use('/api/auth', authRoutes(auth, security));
    app.use(
        '/api/me',
        privateRoutes(messaging, moderation, security, { replies, avatars, covers, usernames, limits })
    );
    app.use('/api/moderation', moderationRoutes(moderation, security));
    app.use('/api/users', userRoutes(messaging, avatars, covers, security));
    app.use('/api/replies', publicReplies(replies, moderation, security));
    app.use(['/api/messaged', '/api/messages'], messageRoutes());
    app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
    app.use(errorHandler);
    return app;
}

module.exports = createApp;
