const { createHmac, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');

module.exports = function trustedProxy(secret) {
    return (req, res, next) => {
        if (!secret) return next();
        const ip = req.get('x-roastruth-edge-ip');
        const stamp = req.get('x-roastruth-edge-time');
        const signature = req.get('x-roastruth-edge-proof');
        const pathname = req.originalUrl.split('?')[0];
        const digest = createHmac('sha256', secret)
            .update([req.method, pathname, ip, stamp].join('\n'))
            .digest();
        const trusted =
            (ip === '-' || isIP(ip || '')) &&
            /^\d{13}$/.test(stamp || '') &&
            Math.abs(Date.now() - +stamp) < 30000 &&
            /^[A-Za-z0-9_-]{43}$/.test(signature || '') &&
            timingSafeEqual(digest, Buffer.from(signature, 'base64url'));
        if (trusted && ip !== '-') req.roastruthIp = ip;
        if (!trusted && /^\/api\//.test(pathname) && !['GET', 'HEAD', 'OPTIONS'].includes(req.method))
            return res.status(403).json({ error: 'Request must pass through the configured frontend.' });
        next();
    };
};
