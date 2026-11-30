const express = require('express');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');
const schemas = require('../validations/admin');
const { toCsv } = require('../services/admin/csv');

const exportColumns = [
    'id',
    'username',
    'displayName',
    'email',
    'emailStatus',
    'status',
    'role',
    'signIn',
    'createdAt',
    'lastActiveAt',
    'profilePublic'
];

/**
 * Admin console API. Everyone without a staff role gets the generic 404, and every endpoint
 * checks its own permission on the server. Writes run through one audited transaction.
 */
module.exports = function adminRoutes(admin, data, security, media = {}) {
    const router = express.Router();
    const notFound = res => res.status(404).json({ error: 'Route not found.' });
    const actorKey = (req, res) => res.locals.actor.userId;
    const body = schema => validate(schema);
    const query = schema => validate(schema, 'query');
    const params = validate(schemas.params, 'params');

    router.use(security.noStore, async (req, res, next) => {
        const actor = await security.active(req);
        if (!actor) {
            // An expired token is refreshed by the client; visitors see nothing.
            return security.hasSession(req)
                ? res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' })
                : notFound(res);
        }
        if (!(await admin.who(actor))) return notFound(res);
        res.locals.actor = actor;
        res.locals.token = security.adminToken(req);
        next();
    });
    router.use(security.adminCsrf, createLimiter(120, actorKey));

    const read = (permission, handler) => async (req, res) => {
        const session = await admin.check(res.locals.actor, res.locals.token, permission);
        const result = await handler(req, res, session);
        return result ? res.json(result) : res.status(404).json({ error: 'Not found.' });
    };
    const write =
        ({ permission, action, elevated = false }, perform) =>
        async (req, res) => {
            const result = await admin.mutation(
                res.locals.actor,
                res.locals.token,
                {
                    permission,
                    elevated,
                    action,
                    target: req.params.id && targets[action.split('.')[0]] + req.params.id,
                    reason: req.body?.reason
                },
                (q, session) => perform(q, session, req)
            );
            res.json(result ?? { ok: true });
        };
    const mutations = createLimiter(60, actorKey);
    const targets = { user: 'user:', team: 'user:', report: 'report:', question: 'question:' };

    // Session and two-step verification.
    router.get('/state', async (req, res) => {
        res.json(await admin.state(res.locals.actor, res.locals.token));
    });
    // The per-account attempt counter in the database is the brute-force limit.
    const factor = createLimiter(20, actorKey);
    router.post('/mfa/enroll', factor, body(schemas.password), async (req, res) => {
        const { secret, username } = await admin.factor(res.locals.actor, req.body, 'enroll');
        const label = encodeURIComponent('Roastruth:' + username);
        res.json({ secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=Roastruth` });
    });
    router.post('/mfa/confirm', factor, body(schemas.confirm), async (req, res) => {
        const { token, endsAt, recoveryCodes } = await admin.factor(res.locals.actor, req.body, 'confirm');
        security.setAdmin(res, token, endsAt);
        res.json({ recoveryCodes });
    });
    router.post('/mfa/unlock', factor, body(schemas.unlock), async (req, res) => {
        const { token, endsAt } = await admin.factor(res.locals.actor, req.body, 'unlock');
        security.setAdmin(res, token, endsAt);
        res.sendStatus(204);
    });
    router.post('/mfa/reauth', factor, body(schemas.confirm), async (req, res) => {
        await admin.factor(res.locals.actor, req.body, 'reauth', res.locals.token);
        res.sendStatus(204);
    });
    router.post('/logout', async (req, res) => {
        await admin.logout(res.locals.actor, res.locals.token);
        security.clearAdmin(res);
        res.sendStatus(204);
    });

    router.get(
        '/overview',
        query(schemas.overview),
        read('overview', (req, res) => data.overview(res.locals.input))
    );

    // Users. Owners and admins see full email addresses; each distinct view is audited.
    const emails = session => session.permissions.includes('users.email');
    router.get(
        '/users',
        query(schemas.users),
        read('users.read', async (req, res, session) => {
            const result = await data.users(res.locals.input, emails(session));
            if (emails(session)) await data.emailViewed(session.userId, result.users);
            return result;
        })
    );
    router.post('/users/export', createLimiter(5, actorKey), body(schemas.exportUsers), async (req, res) => {
        const { reason, ...filters } = req.body;
        const csv = await admin.mutation(
            res.locals.actor,
            res.locals.token,
            { permission: 'users.export', elevated: true, action: 'user.export', reason },
            async q => {
                const { users, truncated } = await data.exportUsers(q, filters);
                return {
                    after: { rows: users.length, truncated, filters },
                    data: toCsv(exportColumns, users)
                };
            }
        );
        res.attachment('users.csv').type('text/csv; charset=utf-8').send(csv);
    });
    router.get(
        '/users/:id',
        params,
        read('users.read', async (req, res, session) => {
            const result = await data.user(req.params.id, {
                emails: emails(session),
                audit: session.permissions.includes('audit.read')
            });
            if (result && emails(session))
                await data.emailViewed(session.userId, [result.user], 'user:' + req.params.id);
            return result;
        })
    );
    router.get(
        '/users/:id/activity',
        params,
        query(schemas.activity),
        read('users.read', (req, res) => data.userActivity(req.params.id, res.locals.input))
    );
    router.get(
        '/users/:id/published',
        params,
        query(schemas.published),
        read('users.read', (req, res) => data.userPublished(req.params.id, res.locals.input))
    );
    // Profile images, including those of hidden profiles, for staff review.
    for (const kind of ['avatar', 'cover'])
        router.get('/users/:id/' + kind + '/:key', validate(schemas.image, 'params'), async (req, res) => {
            await admin.check(res.locals.actor, res.locals.token, 'users.read');
            const image = await media[kind + 's']?.privateImage(req.params.id, req.params.key);
            return image ? res.type('image/webp').send(image) : res.status(404).json({ error: 'Not found.' });
        });
    const userAction = (path, schema, spec, perform) =>
        router.post('/users/:id/' + path, mutations, params, body(schema), write(spec, perform));
    userAction(
        'suspend',
        schemas.suspend,
        { permission: 'users.manage', action: 'user.suspend', elevated: true },
        (q, session, req) => data.writes.suspend(q, session, req.params.id, req.body)
    );
    userAction(
        'unsuspend',
        schemas.reason,
        { permission: 'users.manage', action: 'user.unsuspend', elevated: true },
        (q, session, req) => data.writes.unsuspend(q, session, req.params.id)
    );
    userAction(
        'sessions/revoke',
        schemas.revoke,
        { permission: 'users.manage', action: 'user.sessions.revoke', elevated: true },
        (q, session, req) => data.writes.revokeSessions(q, session, req.params.id, req.body)
    );
    userAction(
        'messaging',
        schemas.messaging,
        { permission: 'users.manage', action: 'user.messaging' },
        (q, session, req) => data.writes.messaging(q, session, req.params.id, req.body)
    );
    userAction(
        'content/remove',
        schemas.content,
        { permission: 'users.content', action: 'user.content.remove' },
        (q, session, req) => data.writes.removeContent(q, session, req.params.id, req.body)
    );

    // Reports.
    router.get(
        '/reports',
        query(schemas.reports),
        read('reports.read', (req, res, session) => data.reports(res.locals.input, session.userId))
    );
    router.get(
        '/reports/:id',
        params,
        read('reports.read', req => data.report(req.params.id))
    );
    const reportAction = (path, schema, action, perform) =>
        router.post(
            '/reports/:id/' + path,
            mutations,
            params,
            body(schema),
            write({ permission: 'reports.manage', action }, perform)
        );
    reportAction('assign', schemas.assign, 'report.assign', (q, session, req) =>
        data.writes.assign(q, session, req.params.id, req.body)
    );
    reportAction('notes', schemas.note, 'report.note', (q, session, req) =>
        data.writes.note(q, session, req.params.id, req.body)
    );
    reportAction('decision', schemas.decision, 'report.decide', (q, session, req) =>
        data.writes.decide(q, session, req.params.id, req.body)
    );
    reportAction('restore', schemas.reason, 'report.restore', (q, session, req) =>
        data.writes.restore(q, session, req.params.id)
    );

    // Question library.
    router.get(
        '/library/questions',
        query(schemas.questions),
        read('library.manage', (req, res) => data.questions(res.locals.input))
    );
    router.post(
        '/library/questions',
        mutations,
        body(schemas.createQuestion),
        write({ permission: 'library.manage', action: 'question.create' }, (q, session, req) =>
            data.writes.createQuestion(q, session, req.body)
        )
    );
    router.patch(
        '/library/questions/:id',
        mutations,
        validate(schemas.questionParams, 'params'),
        body(schemas.updateQuestion),
        write({ permission: 'library.manage', action: 'question.update' }, (q, session, req) =>
            data.writes.updateQuestion(q, session, req.params.id, req.body)
        )
    );

    // Team.
    router.get(
        '/team',
        read('team.read', async () => ({ members: await data.team() }))
    );
    router.post(
        '/team',
        mutations,
        body(schemas.grant),
        write({ permission: 'team.manage', action: 'team.grant', elevated: true }, (q, session, req) =>
            data.writes.setRole(q, session, req.body)
        )
    );
    router.patch(
        '/team/:id',
        mutations,
        params,
        body(schemas.role),
        write({ permission: 'team.manage', action: 'team.change', elevated: true }, (q, session, req) =>
            data.writes.setRole(q, session, { userId: req.params.id, role: req.body.role })
        )
    );
    router.delete(
        '/team/:id',
        mutations,
        params,
        write({ permission: 'team.manage', action: 'team.remove', elevated: true }, (q, session, req) =>
            data.writes.removeRole(q, session, req.params.id)
        )
    );

    router.get(
        '/audit',
        query(schemas.audit),
        read('audit.read', (req, res) => data.audit(res.locals.input))
    );
    router.get(
        '/system',
        read('system.read', () => data.system())
    );
    router.use((req, res) => notFound(res));
    return router;
};
