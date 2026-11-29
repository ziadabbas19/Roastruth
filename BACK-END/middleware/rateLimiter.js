const { rateLimit } = require('express-rate-limit');

module.exports = function createLimiter(limit, keyGenerator) {
    return rateLimit({
        windowMs: 60_000,
        limit: req =>
            keyGenerator || req.roastruthIp || !req.app?.locals?.proxyConfigured ? limit : limit * 12,
        keyGenerator: keyGenerator || (req => req.roastruthIp || req.ip),
        validate: { xForwardedForHeader: false },
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: { error: 'Too many requests. Please try again later.' }
    });
};
