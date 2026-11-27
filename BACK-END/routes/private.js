const express = require('express');
const validate = require('../middleware/validator');
const { messageId, inbox, messageStates, profile } = require('../validations/inbox');
const { reportBody } = require('../validations/moderation');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function privateRoutes(messaging, moderation, security) {
    const router = express.Router();
    router.use(security.noStore, security.csrf, security.required);
    const missing = res => res.status(404).json({ error: 'Message not found.' });

    router.get('/messages', validate(inbox, 'query'), async (req, res) => {
        const result = await messaging.inbox(res.locals.userId, res.locals.input);
        if (!result) return res.status(400).json({ error: 'Invalid cursor.' });
        res.json(result);
    });
    router.get('/messages/unread-count', async (req, res) => {
        res.json({ count: await messaging.unreadCount(res.locals.userId) });
    });
    router.post('/messages/read-all', async (req, res) => {
        res.json({ updated: await messaging.readAll(res.locals.userId) });
    });
    router.patch(
        '/messages/:id',
        validate(messageId, 'params'),
        validate(messageStates),
        async (req, res) => {
            const message = await messaging.updateMessage(res.locals.userId, req.params.id, req.body);
            if (!message) return missing(res);
            res.json({ message });
        }
    );
    router.delete('/messages/:id', validate(messageId, 'params'), async (req, res) => {
        if (!(await messaging.deleteMessage(res.locals.userId, req.params.id))) return missing(res);
        res.sendStatus(204);
    });
    router.post(
        '/messages/:id/report',
        createLimiter(10, (req, res) => res.locals.userId),
        validate(messageId, 'params'),
        validate(reportBody),
        async (req, res) => {
            const result = await moderation.report(res.locals.userId, req.params.id, req.body);
            if (!result.owned) return missing(res);
            if (!result.id) return res.status(409).json({ error: 'This message has already been reported.' });
            return res.status(201).json({ report: { id: result.id, status: 'pending' } });
        }
    );
    router.get('/profile', async (req, res) => {
        res.json({ profile: await messaging.profile(res.locals.userId) });
    });
    router.patch('/profile', validate(profile), async (req, res) => {
        res.json({ profile: await messaging.updateProfile(res.locals.userId, req.body) });
    });
    router.post('/profile/regenerate-link', createLimiter(5), async (req, res) => {
        res.json({ profile: await messaging.updateProfile(res.locals.userId, { regenerate: true }) });
    });
    return router;
};
