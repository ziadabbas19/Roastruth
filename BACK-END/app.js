const express = require('express');
const userRoutes = require('./routes/user');
const messageRoutes = require('./routes/messages');
const errorHandler = require('./middleware/errHandler');

function createApp(messaging) {
    const app = express();
    app.disable('x-powered-by');
    app.locals.messaging = messaging;
    app.use(express.json({ limit: '32kb' }));
    app.use('/api/users', userRoutes());
    app.use(['/api/messaged', '/api/messages'], messageRoutes());
    app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
    app.use(errorHandler);
    return app;
}

module.exports = createApp;
