const express = require('express');
const { linkParams, messageSchema } = require('../validations/messageValidation');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function messageRoutes(security, turnstile) {
    const router = express.Router();
    router.post(
        '/:linkId',
        security.csrf,
        createLimiter(5),
        validate(linkParams, 'params'),
        createLimiter(50, req => req.params.linkId),
        validate(messageSchema),
        ...(turnstile ? [turnstile.guard('anonymous')] : []),
        async (req, res) => {
            const status = await req.app.locals.messaging.deliverMessage(
                req.params.linkId,
                req.body.content,
                {
                    token: security.sender(req, res),
                    badge: req.body.badge
                }
            );
            if (status === 'missing') return res.status(404).json({ error: 'User not found.' });
            return res.status(201).json({ message: 'Message sent anonymously' });
        }
    );
    return router;
};
