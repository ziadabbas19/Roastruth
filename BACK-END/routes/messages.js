const express = require('express');
const { sendMessage } = require('../controllers/messageController');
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
        sendMessage
    );
    return router;
};
