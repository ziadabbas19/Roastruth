const express = require('express');
const { linkParams, addressParams, messageSchema } = require('../validations/messageValidation');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

/**
 * Anonymous messages, sent through a message link (/addresses/{handle}/messages) or an older
 * /send/{id} link (/messages/{id}), which works only while the account's link is public.
 */
module.exports = function messageRoutes(security, turnstile) {
    const router = express.Router();
    const send = (params, key, method) => [
        security.csrf,
        createLimiter(5),
        validate(params, 'params'),
        createLimiter(50, req => req.params[key].toLowerCase()),
        validate(messageSchema),
        ...(turnstile ? [turnstile.guard('anonymous')] : []),
        async (req, res) => {
            const status = await req.app.locals.messaging[method](req.params[key], req.body.content, {
                token: security.sender(req, res),
                badge: req.body.badge
            });
            if (status === 'missing') return res.status(404).json({ error: 'User not found.' });
            return res.status(201).json({ message: 'Message sent anonymously' });
        }
    ];
    router.post(['/messages/:linkId', '/messaged/:linkId'], send(linkParams, 'linkId', 'deliverMessage'));
    router.post('/addresses/:handle/messages', send(addressParams, 'handle', 'deliverToAddress'));
    return router;
};
