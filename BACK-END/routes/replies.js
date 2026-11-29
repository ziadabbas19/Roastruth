const express = require('express');
const createLimiter = require('../middleware/rateLimiter');
const validate = require('../middleware/validator');
const { linkParams } = require('../validations/messageValidation');
const { replyParams, publicReplyParams, feed } = require('../validations/replies');
const { messageSchema } = require('../validations/messageValidation');
const { publicReportBody } = require('../validations/moderation');

function ownerReplies(router, replies, schemas) {
    const path = '/messages/:id/reply';
    const params = validate(replyParams, 'params');
    const missing = res => res.status(404).json({ error: 'Reply or message not found.' });
    router.get(path, params, async (req, res) => {
        const result = await replies.get(res.locals.userId, req.params.id);
        return result ? res.json(result) : missing(res);
    });
    const handle = action => async (req, res) => {
        const { status, reply } = await replies.mutate(res.locals.userId, req.params.id, action, req.body);
        if (status === 'missing') return missing(res);
        if (status === 'duplicate')
            return res.status(409).json({ error: 'This message already has a reply.' });
        if (status === 'restricted') return res.status(409).json({ error: 'Publication is restricted.' });
        if (action === 'delete') return res.sendStatus(204);
        return res.status(action === 'create' ? 201 : 200).json({ reply });
    };
    router.post(path, params, validate(schemas.create), handle('create'));
    router.patch(path, params, validate(schemas.edit), handle('edit'));
    router.delete(path, params, handle('delete'));
}

function publicReplies(replies, moderation, security, { messaging, turnstile } = {}) {
    const router = express.Router();
    const missing = res => res.status(404).json({ error: 'Public reply not found.' });
    router.use(security.noStore);
    router.get(
        '/profile/:linkId',
        validate(linkParams, 'params'),
        validate(feed, 'query'),
        async (req, res) => {
            const result = await replies.feed(req.params.linkId, res.locals.input);
            if (!result) return res.status(404).json({ error: 'Profile not found.' });
            if (result.invalid) return res.status(400).json({ error: 'Invalid cursor.' });
            return res.json(result);
        }
    );
    router.post(
        '/:id/report',
        security.csrf,
        security.required,
        createLimiter(15),
        createLimiter(8, (req, res) => res.locals.userId),
        validate(replyParams, 'params'),
        validate(publicReportBody),
        async (req, res) => {
            const result = await moderation.reportPublic(res.locals.userId, req.params.id, req.body);
            if (!result.accessible) return missing(res);
            if (!result.id) return res.status(409).json({ error: 'You have already reported this reply.' });
            return res.status(201).json({ report: { id: result.id, status: 'pending' } });
        }
    );
    router.post(
        '/:id/follow-ups',
        security.csrf,
        createLimiter(5),
        validate(publicReplyParams, 'params'),
        createLimiter(30, req => req.params.id),
        validate(messageSchema),
        ...(turnstile ? [turnstile.guard('anonymous')] : []),
        async (req, res) => {
            const status = await messaging.deliverFollowUp(req.params.id, req.body.content, {
                token: security.sender(req, res),
                badge: req.body.badge
            });
            if (status === 'missing') return missing(res);
            if (status === 'paused')
                return res.status(409).json({ code: 'paused', error: 'This inbox is paused.' });
            return res.status(201).json({ message: 'Follow-up sent anonymously' });
        }
    );
    router.get('/:id', validate(publicReplyParams, 'params'), async (req, res) => {
        const reply = await replies.publicReply(req.params.id);
        return reply ? res.json({ reply }) : missing(res);
    });
    return router;
}

module.exports = { ownerReplies, publicReplies };
