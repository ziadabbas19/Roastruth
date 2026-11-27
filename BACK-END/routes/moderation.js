const express = require('express');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');
const { messageId } = require('../validations/inbox');
const { reportQueue, decisionBody } = require('../validations/moderation');

module.exports = function moderationRoutes(moderation, security) {
    const router = express.Router();
    const denied = res => res.status(403).json({ error: 'Moderator access required.' });
    const missing = res => res.status(404).json({ error: 'Report not found.' });
    const actor = (req, res) => res.locals.userId;
    router.use(security.noStore, security.csrf, security.required);

    router.get('/reports', createLimiter(60, actor), validate(reportQueue, 'query'), async (req, res) => {
        const result = await moderation.queue(res.locals.userId, res.locals.input);
        return result ? res.json(result) : denied(res);
    });
    router.get('/reports/:id', createLimiter(60, actor), validate(messageId, 'params'), async (req, res) => {
        const result = await moderation.detail(res.locals.userId, req.params.id);
        if (!result) return denied(res);
        return result.report ? res.json(result) : missing(res);
    });
    router.patch(
        '/reports/:id',
        createLimiter(20, actor),
        validate(messageId, 'params'),
        validate(decisionBody),
        async (req, res) => {
            const result = await moderation.decide(res.locals.userId, req.params.id, req.body.decision);
            if (!result) return denied(res);
            if (result.invalid)
                return res.status(400).json({ error: 'Only public content can be restricted.' });
            if (!result.found) return missing(res);
            if (!result.updated) return res.status(409).json({ error: 'Report already resolved.' });
            return res.sendStatus(204);
        }
    );
    return router;
};
