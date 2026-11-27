const { rateLimit } = require('express-rate-limit');

module.exports = function createLimiter(limit, keyGenerator) {
    return rateLimit({
        windowMs: 60_000,
        limit,
        ...(keyGenerator && { keyGenerator }),
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many requests. Please try again later.' }
    });
};
