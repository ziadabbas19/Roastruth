const express = require('express');
const { registration, login } = require('../validations/auth');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function authRoutes(auth, security) {
    const router = express.Router();
    router.use(security.noStore, security.csrf);

    router.post('/register', createLimiter(5), validate(registration), async (req, res) => {
        await auth.register(req.body);
        res.status(202).json({ message: 'Registration request received.' });
    });

    router.post('/login', createLimiter(10), validate(login), async (req, res) => {
        const session = await auth.login(req.body);
        if (!session) return res.status(401).json({ error: 'Invalid credentials.' });
        security.setCookies(res, session);
        res.json({ user: session.profile });
    });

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
