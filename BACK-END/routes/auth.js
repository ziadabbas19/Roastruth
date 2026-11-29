const express = require('express');
const { createHash } = require('node:crypto');
const { registration, login } = require('../validations/auth');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function authRoutes(auth, security, features = {}) {
    const router = express.Router();
    const { accounts, turnstile } = features;
    router.use(security.noStore, security.csrf, (req, res, next) => {
        res.set('Referrer-Policy', 'no-referrer');
        next();
    });
    require('./account-security')(router, security, { config: {}, ...features });

    router.post(
        '/register',
        createLimiter(5),
        validate(registration),
        ...(turnstile ? [turnstile.guard('register')] : []),
        async (req, res) => {
            await auth.register(
                req.body,
                accounts && ((user, transaction) => accounts.welcome(user, req.body.locale, transaction))
            );
            res.status(202).json({ message: 'Registration request received.' });
        }
    );

    const loginKey = req =>
        createHash('sha256')
            .update((req.body.email || req.body.username).normalize('NFKC').toLowerCase())
            .digest('hex');
    router.post(
        '/login',
        createLimiter(10),
        validate(login),
        createLimiter(12, loginKey),
        ...(turnstile ? [turnstile.login] : []),
        async (req, res) => {
            const session = await auth.login(req.body);
            if (!session) {
                await turnstile?.failure(req);
                return res.status(401).json({ error: 'Invalid credentials.' });
            }
            if (security.getRefresh(req)) await auth.logout?.(security.getRefresh(req));
            security.setCookies(res, session);
            res.json({ user: session.profile });
        }
    );

    router.post('/refresh', createLimiter(30), async (req, res) => {
        const session = await auth.rotate(security.getRefresh(req));
        if (!session) {
            security.clearCookies(res);
            return res.status(401).json({ error: 'Authentication required.' });
        }
        security.setCookies(res, session);
        res.sendStatus(204);
    });

    router.post('/logout', createLimiter(30), async (req, res) => {
        await auth.logout(security.getRefresh(req));
        security.clearCookies(res);
        res.sendStatus(204);
    });

    router.post('/logout-all', createLimiter(10), security.required, async (req, res) => {
        await auth.logoutAll(res.locals.userId);
        security.clearCookies(res);
        res.sendStatus(204);
    });
    return router;
};
