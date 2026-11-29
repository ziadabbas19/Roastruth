const Joi = require('joi');
const schema = require('../validations/auth');
const limit = require('../middleware/rateLimiter');
const validate = require('../middleware/validator');
const { createHash } = require('node:crypto');
const providerParam = Joi.object({ provider: Joi.string().valid('google', 'x').required() }).required();
const localeBody = Joi.object({ locale: schema.locale }).required();
const safeEmail = req => createHash('sha256').update(req.body.email).digest('hex');
const invalid = res => res.status(400).json({ error: 'The code has expired or is invalid.' });
const unauthorized = res => res.status(401).json({ error: 'Authentication required.' });

module.exports = function accountRoutes(router, security, { accounts, oauth, turnstile, config }) {
    router.get('/options', (req, res) =>
        res.json({
            email: Boolean(config.integrations?.mail),
            providers: Object.keys(config.integrations?.providers || {}),
            captchaSiteKey: turnstile?.key || null
        })
    );
    if (!accounts || !oauth) return;
    const authGuard = async (req, res, next) => {
        const actor = await security.active(req);
        if (!actor) return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
        res.locals.actor = actor;
        next();
    };
    const ownerKey = (req, res) => res.locals.actor.userId;
    const guard = action => (turnstile ? [turnstile.guard(action)] : []);
    const start = body => ({ ...body, locale: body.locale || 'en' });
    const completed = (res, result) => {
        if (!result) return invalid(res);
        if (result.emailUnavailable)
            return res
                .status(409)
                .json({ code: 'EMAIL_UNAVAILABLE', error: 'This address is already in use.' });
        if (result.access) security.setCookies(res, result);
        return res.sendStatus(204);
    };

    for (const purpose of ['otp', 'reset']) {
        router.post(
            '/email/' + purpose,
            limit(12),
            validate(schema.requestCode),
            limit(3, safeEmail),
            ...guard(purpose),
            async (req, res) => {
                await accounts.request(purpose, start(req.body));
                res.sendStatus(202);
            }
        );
        router.post(
            '/email/' + purpose + '/complete',
            limit(12),
            validate(
                purpose === 'reset'
                    ? schema.publicCompletion.keys({
                          password: schema.newPassword,
                          confirmPassword: schema.confirmPassword
                      })
                    : schema.publicCompletion
            ),
            limit(6, safeEmail),
            async (req, res) => {
                const result = await accounts.complete(purpose, {
                    ...start(req.body),
                    userAgent: req.get('user-agent')
                });
                if (purpose === 'reset' && result) security.clearCookies(res);
                completed(res, result);
            }
        );
    }
    for (const purpose of ['verify', 'change', 'reauth']) {
        router.post(
            '/email/' + purpose,
            authGuard,
            limit(4, ownerKey),
            validate(purpose === 'change' ? schema.requestCode : localeBody),
            ...guard(purpose),
            async (req, res) => {
                if (purpose === 'change' && !accounts.recent(res.locals.actor.authenticatedAt))
                    return res.status(403).json({ error: 'Recent authentication required.' });
                await accounts.request(purpose, { ...start(req.body), actor: res.locals.actor });
                res.sendStatus(202);
            }
        );
        router.post(
            '/email/' + purpose + '/complete',
            authGuard,
            limit(8, ownerKey),
            validate(schema.ownerCompletion),
            async (req, res) =>
                completed(
                    res,
                    await accounts.complete(purpose, { ...start(req.body), actor: res.locals.actor })
                )
        );
    }
    router.post(
        '/reauthenticate',
        authGuard,
        limit(7, ownerKey),
        validate(Joi.object({ password: Joi.string().max(72, 'utf8').required() }).required()),
        async (req, res) =>
            (await accounts.reauthenticate(res.locals.actor, req.body.password))
                ? res.sendStatus(204)
                : unauthorized(res)
    );
    router.post(
        '/password',
        authGuard,
        limit(4, ownerKey),
        validate(
            Joi.object({
                locale: schema.locale,
                password: schema.newPassword,
                confirmPassword: schema.confirmPassword
            }).required()
        ),
        async (req, res) => {
            const result = await accounts.setPassword(
                res.locals.actor,
                req.body.password,
                req.body.locale,
                req.get('user-agent')
            );
            if (!result)
                return res.status(403).json({ error: 'Verified email and recent authentication required.' });
            completed(res, result);
        }
    );
    router.get('/connections', authGuard, async (req, res) =>
        res.json(await oauth.connections(res.locals.actor))
    );
    router.delete(
        '/connections/:provider',
        authGuard,
        limit(6, ownerKey),
        validate(providerParam, 'params'),
        validate(localeBody),
        async (req, res) => {
            const outcome = await oauth.disconnect(
                req.params.provider ? res.locals.actor : null,
                req.params.provider,
                req.body.locale
            );
            if (outcome === 'recent')
                return res.status(403).json({ error: 'Recent authentication required.' });
            if (outcome === 'last')
                return res.status(409).json({ error: 'Keep at least one sign-in method.' });
            res.sendStatus(204);
        }
    );
    router.post(
        '/:provider/start',
        limit(12),
        validate(providerParam, 'params'),
        validate(schema.oauthStart),
        async (req, res) => {
            const actor = req.body.link ? await security.active(req) : null;
            if (req.body.link && !actor)
                return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
            const result = await oauth.start(req.params.provider, req.body.locale, actor, req.body.link);
            security.setOAuthCookie(res, 'state', result.browser);
            res.json({ url: result.url });
        }
    );
    router.get('/:provider/callback', limit(20), validate(providerParam, 'params'), async (req, res) => {
        const browser = security.oauthCookie(req, 'state');
        security.clearOAuthCookie(res, 'state');
        let result;
        try {
            result = await oauth.complete(
                req.params.provider,
                {
                    state: typeof req.query.state === 'string' ? req.query.state : undefined,
                    code: typeof req.query.code === 'string' ? req.query.code : undefined
                },
                browser,
                req.get('user-agent')
            );
        } catch {
            result = { locale: 'en', status: 'error' };
        }
        if (result.session) security.setCookies(res, result.session);
        if (result.ticket) security.setOAuthCookie(res, 'signup', result.ticket, 1200000);
        res.redirect(303, '/' + result.locale + '/login?oauth=' + result.status);
    });
    router.get('/onboarding', async (req, res) => {
        const pending = await oauth.onboarding(security.oauthCookie(req, 'signup'));
        if (!pending) return res.sendStatus(404);
        res.json({ provider: pending.provider, needsEmail: !pending.email });
    });
    router.post(
        '/onboarding/email',
        limit(8),
        validate(schema.requestCode),
        limit(3, safeEmail),
        ...guard('onboarding'),
        async (req, res) => {
            await oauth.requestEmail(security.oauthCookie(req, 'signup'), req.body.email, req.body.locale);
            res.sendStatus(202);
        }
    );
    router.post('/onboarding/complete', limit(10), validate(schema.onboarding), async (req, res) => {
        const result = await oauth.finish(
            security.oauthCookie(req, 'signup'),
            req.body,
            req.get('user-agent')
        );
        if (result?.conflict)
            return res
                .status(409)
                .json({ error: 'Choose an available username or sign in to connect this account.' });
        if (!result) return invalid(res);
        security.clearOAuthCookie(res, 'signup');
        completed(res, result);
    });
};
