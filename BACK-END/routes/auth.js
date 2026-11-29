const Joi = require('joi');
const express = require('express');
const { createHash } = require('node:crypto');
const schema = require('../validations/auth');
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

    const registrationVerification = Boolean(features.config?.integrations?.mail);
    router.get('/username', createLimiter(60), async (req, res) => {
        const result = schema.username.validate(req.query);
        if (result.error && result.error.details[0].type !== 'username.reserved')
            return res.json({ status: 'invalid' });
        const username = result.value.username;
        const available = !result.error && (await features.usernames.available(null, username));
        return res.json(
            available
                ? { status: 'available' }
                : {
                      status: 'unavailable',
                      suggestions: await features.usernames.suggestions(username)
                  }
        );
    });

    router.post(
        '/register/email',
        createLimiter(12),
        validate(schema.requestCode),
        createLimiter(5, req => createHash('sha256').update(req.body.email).digest('hex')),
        ...(turnstile ? [turnstile.guard('register')] : []),
        async (req, res) => {
            if (!registrationVerification) return res.sendStatus(503);
            await accounts.requestRegistration(req.body.email, req.body.locale);
            return res.sendStatus(202);
        }
    );
    router.post(
        '/register',
        createLimiter(12),
        validate(schema.registration),
        ...(turnstile && !registrationVerification ? [turnstile.guard('register')] : []),
        async (req, res, next) => {
            if (registrationVerification && !req.body.code)
                return res.status(400).json({ code: 'REGISTRATION_CODE_REQUIRED' });
            if (!registrationVerification && features.config?.production) return res.sendStatus(503);
            try {
                const session = await auth.register(
                    req.body,
                    accounts && ((user, transaction) => accounts.welcome(user, req.body.locale, transaction)),
                    registrationVerification &&
                        (transaction =>
                            accounts.consumeRegistration(req.body.email, req.body.code, transaction)),
                    req.get('user-agent')
                );
                if (!session) return res.status(400).json({ code: 'REGISTRATION_CODE_INVALID' });
                security.setCookies(res, session);
                return res.status(201).json({ user: session.profile });
            } catch (error) {
                if (error.name !== 'SequelizeUniqueConstraintError') return next(error);
                const conflict = error.parent?.constraint;
                return res.status(409).json({
                    code: conflict === 'users_email_key' ? 'REGISTRATION_CONFLICT' : 'USERNAME_UNAVAILABLE',
                    error: 'Account could not be created.'
                });
            }
        }
    );

    const loginKey = req =>
        createHash('sha256')
            .update(
                (req.body.identifier || req.body.email || req.body.username).normalize('NFKC').toLowerCase()
            )
            .digest('hex');
    router.post(
        '/login',
        createLimiter(10),
        validate(schema.login),
        createLimiter(12, loginKey),
        ...(turnstile ? [turnstile.login] : []),
        async (req, res) => {
            const session = await auth.login(req.body, req.get('user-agent'));
            if (!session) {
                await turnstile?.failure(req);
                return res.status(401).json({ error: 'Invalid credentials.' });
            }
            if (security.getRefresh(req))
                await auth.logout?.(security.getRefresh(req), security.getBinding(req));
            security.setCookies(res, session);
            res.json({ user: session.profile });
        }
    );

    router.post('/refresh', createLimiter(30), async (req, res) => {
        const session = await auth.rotate(
            security.getRefresh(req),
            security.getBinding(req),
            req.get('user-agent')
        );
        // The response may race a newer login in another tab. Only explicit sign-out clears cookies.
        if (!session)
            return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
        if (session.pending) return res.status(409).json({ error: 'Refresh in progress.' });
        security.setCookies(res, session);
        res.sendStatus(204);
    });

    const current = async (req, res, next) => {
        const actor = await security.active(req);
        if (!actor) return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
        res.locals.actor = actor;
        next();
    };
    router.get('/sessions', current, async (req, res) => {
        res.json({ sessions: await auth.sessions(res.locals.actor) });
    });
    router.delete('/sessions/others', current, async (req, res) => {
        const count = await auth.revokeDevice(res.locals.actor);
        if (count === null)
            return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
        return res.sendStatus(204);
    });
    router.delete(
        '/sessions/:id',
        current,
        validate(Joi.object({ id: Joi.string().guid({ version: 'uuidv4' }).required() }), 'params'),
        async (req, res) => {
            const actor = res.locals.actor;
            const id = req.params.id;
            const count = await auth.revokeDevice(actor, id);
            if (count === null)
                return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
            if (!count) return res.sendStatus(404);
            if (id === actor.familyId) security.clearCookies(res);
            return res.sendStatus(204);
        }
    );
    router.post('/logout', createLimiter(30), async (req, res) => {
        await auth.logout(security.getRefresh(req), security.getBinding(req));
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
