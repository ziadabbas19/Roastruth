const express = require('express');
const validate = require('../middleware/validator');
const { messageId, inbox, messageStates } = require('../validations/inbox');
const { reportBody } = require('../validations/moderation');
const createLimiter = require('../middleware/rateLimiter');

const { ownerReplies } = require('./replies');
const { ownerProfile } = require('./profile');
const { replySchemas } = require('../validations/replies');

module.exports = function privateRoutes(messaging, moderation, security, features) {
    const router = express.Router();
    router.use(security.noStore, security.csrf, security.required);
    router.get('/access', async (req, res) => {
        res.json({ canModerate: await moderation.allowed(res.locals.userId) });
    });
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
        const updated = await messaging.readAll(res.locals.userId);
        req.app.locals.events?.emit('inbox', res.locals.userId, 'count');
        res.json({ updated });
    });
    router.patch(
        '/messages/:id',
        validate(messageId, 'params'),
        validate(messageStates),
        async (req, res) => {
            const message = await messaging.updateMessage(res.locals.userId, req.params.id, req.body);
            if (!message) return missing(res);
            req.app.locals.events?.emit('inbox', res.locals.userId, 'count');
            res.json({ message });
        }
    );
    router.delete('/messages/:id', validate(messageId, 'params'), async (req, res) => {
        if (!(await messaging.deleteMessage(res.locals.userId, req.params.id))) return missing(res);
        req.app.locals.events?.emit('inbox', res.locals.userId, 'count');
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
    router.post(
        '/messages/:id/block',
        createLimiter(20, (req, res) => res.locals.userId),
        validate(messageId, 'params'),
        async (req, res) => {
            const result = await messaging.blockSender(res.locals.userId, req.params.id);
            if (!result.found) return missing(res);
            if (!result.blockable)
                return res.status(409).json({ code: 'unblockable', error: 'This sender cannot be blocked.' });
            return res.sendStatus(204);
        }
    );
    router.get('/blocks', async (req, res) => {
        res.json({ count: await messaging.blockedSenders(res.locals.userId) });
    });
    router.delete('/blocks', async (req, res) => {
        await messaging.unblockAll(res.locals.userId);
        res.sendStatus(204);
    });
    ownerReplies(router, features.replies, replySchemas(features.limits.reply));
    ownerProfile(router, messaging, features);
    return router;
};
