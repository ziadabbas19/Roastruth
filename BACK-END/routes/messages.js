const express = require('express');
const { sendMessage } = require('../controllers/messageController');
const { linkParams, messageSchema } = require('../validations/messageValidation');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function messageRoutes() {
    const router = express.Router();
    router.post(
        '/:linkId',
        createLimiter(5),
        validate(linkParams, 'params'),
        createLimiter(50, req => req.params.linkId),
        validate(messageSchema),
        sendMessage
    );
    return router;
};
