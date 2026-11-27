const { rateLimit } = require('express-rate-limit');

module.exports = function createLimiter(limit) {
    return rateLimit({
        windowMs: 60_000,
        limit,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many requests. Please try again later.' }
    });
};
