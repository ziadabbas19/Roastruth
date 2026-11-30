const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const start = require('../server');
const grantAdmin = require('../scripts/grant-admin');
const { queries } = require('../services/product-db');
const { client, expectStatus, proxySecret, authenticatorCode, enrollStaff } = require('./http-client');

const password = 'Admin fixture password 7!';

module.exports = async function adminConsole(t, db, env, cli) {
    const server = await start({
        ...env,
        HOST: '127.0.0.1',
        PORT: '0',
        TRUSTED_PROXY_SECRET: proxySecret.toString('base64url')
    });
    const { one } = queries(db);
    const base = 'http://127.0.0.1:' + server.server.address().port;
    // Every admin response is kept so the leak check can inspect all of them.
    const seen = [];
    const people = {};
    async function person(name) {
        const who = client(base);
        const call = who.call;
        who.call = async (path, options) => {
            const response = await call(path, options);
            if (path.startsWith('/api/admin')) seen.push({ path, body: await response.clone().text() });
            return response;
        };
        const email = name.toLowerCase() + '@admin.example.test';
        await expectStatus(
            who.call('/api/auth/register', {
                method: 'POST',
                body: { username: name, email, password, confirmPassword: password }
            }),
            201
        );
        const row = await one(
            `UPDATE users SET email = pending_email, pending_email = NULL, email_verified_at = now()
             WHERE username = $1 RETURNING id, public_link_id AS "linkId"`,
            [name]
        );
        people[name] = Object.assign(who, { id: row.id, linkId: row.linkId, email });
        return who;
    }
    const json = async response => (await response).json();
    const post = (who, path, body = {}) => who.call('/api/admin' + path, { method: 'POST', body });
    const get = (who, path) => who.call('/api/admin' + path);
    const audits = (action, target) =>
        db.query(
            `SELECT actor_id, action, target, reason, before_state, after_state, outcome FROM admin_audit
             WHERE action = $1 AND ($2::text IS NULL OR target = $2) ORDER BY id`,
            { bind: [action, target ?? null], type: 'SELECT' }
        );
    // Lets the next authenticator code through, as if the last used code's 30 seconds had passed.
    const freshCode = async (who, secret) => {
        const step = Math.floor(Date.now() / 30000);
        await one('UPDATE admin_factors SET last_step = $2 WHERE user_id = $1 RETURNING user_id', [
            who.id,
            step - 1
        ]);
        return authenticatorCode(secret);
    };
    const elevate = who =>
        one('UPDATE admin_sessions SET recent_at = now() WHERE user_id = $1 RETURNING user_id', [who.id]);

    try {
        const [owner, admin, moderator, member, target] = await Promise.all(
            ['Founder', 'Operator', 'Reviewer', 'Bystander', 'Target'].map(person)
        );
        const visitor = client(base);
        const factors = {};

        await t.test('the first owner is granted from the command line only', async () => {
            await assert.rejects(grantAdmin(env, ['nobody-here']), /No account uses that username/);
            await assert.rejects(grantAdmin(env, ['Founder', 'superuser']), /Usage/);
            assert.match(await grantAdmin(env, ['founder']), /Granted owner/);
            const [entry] = await audits('cli.grant', 'user:' + owner.id);
            assert.deepEqual(
                [entry.actor_id, entry.reason, entry.after_state],
                [null, 'cli', { role: 'owner' }]
            );
            await expectStatus(
                member.call('/api/me/profile', { method: 'PATCH', body: { role: 'owner' } }),
                400
            );
            await expectStatus(get(member, '/state'), 404);
        });

        await t.test('two-step verification unlocks a short admin session', async () => {
            const state = await json(get(owner, '/state'));
            assert.deepEqual([state.role, state.enrolled, state.session], ['owner', false, null]);
            const locked = await expectStatus(get(owner, '/overview'), 403);
            assert.equal((await locked.json()).code, 'ADMIN_LOCKED');
            await expectStatus(post(owner, '/mfa/enroll', { password: 'wrong password' }), 401);
            factors.owner = await enrollStaff(owner.call, password);
            assert.match(
                factors.owner.uri,
                /^otpauth:\/\/totp\/Roastruth%3AFounder\?secret=[A-Z2-7]{32}&issuer=Roastruth$/
            );
            assert.equal(factors.owner.recoveryCodes.length, 10);
            const cookie = factors.owner.response.headers
                .getSetCookie()
                .find(item => item.startsWith('rt_admin='));
            assert.match(cookie, /HttpOnly/i);
            assert.match(cookie, /SameSite=Strict/i);
            const stored = await one('SELECT secret FROM admin_factors WHERE user_id = $1', [owner.id]);
            assert.equal(stored.secret.toString('latin1').includes(factors.owner.secret), false);
            await expectStatus(post(owner, '/mfa/enroll', { password }), 401);

            await expectStatus(get(owner, '/overview?timeZone=Mars/Base'), 400);
            await expectStatus(get(owner, "/overview?timeZone=UTC';--"), 400);
            const overview = await json(get(owner, '/overview?days=7&timeZone=America/Los_Angeles'));
            assert.equal(overview.timeZone, 'America/Los_Angeles');
            assert.deepEqual(Object.keys(overview.totals).sort(), [
                'followUps',
                'messages',
                'openReports',
                'published',
                'suspended',
                'users'
            ]);
            assert.equal(overview.daily.length, 7);
            assert.ok(overview.daily.at(-1).signups >= 5);
            const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(
                new Date()
            );
            assert.equal(overview.daily.at(-1).day, today);

            await expectStatus(post(owner, '/logout'), 204);
            await expectStatus(get(owner, '/overview'), 403);
            await expectStatus(post(owner, '/mfa/unlock', { recoveryCode: '0'.repeat(20) }), 401);
            const [code] = factors.owner.recoveryCodes;
            await expectStatus(post(owner, '/mfa/unlock', { recoveryCode: code.toLowerCase() }), 204);
            await expectStatus(get(owner, '/overview'), 200);
            await expectStatus(post(owner, '/logout'), 204);
            await expectStatus(post(owner, '/mfa/unlock', { recoveryCode: code }), 401);
            await expectStatus(
                post(owner, '/mfa/unlock', { code: await freshCode(owner, factors.owner.secret) }),
                204
            );

            await one(
                "UPDATE admin_sessions SET expires_at = now() - interval '1 second' WHERE user_id = $1 RETURNING user_id",
                [owner.id]
            );
            await expectStatus(get(owner, '/overview'), 403);
            await one(
                "UPDATE admin_sessions SET expires_at = now() + interval '15 minutes' WHERE user_id = $1 RETURNING user_id",
                [owner.id]
            );
            await expectStatus(get(owner, '/overview'), 200);
        });

        await t.test('owners build the team; roles cannot be raised by their holders', async () => {
            await one(
                "UPDATE admin_sessions SET recent_at = now() - interval '10 minutes' WHERE user_id = $1 RETURNING user_id",
                [owner.id]
            );
            const stale = await expectStatus(
                post(owner, '/team', { username: 'Operator', role: 'admin' }),
                428
            );
            assert.equal((await stale.json()).code, 'REAUTH');
            await expectStatus(
                post(owner, '/mfa/reauth', {
                    password: 'wrong',
                    code: await freshCode(owner, factors.owner.secret)
                }),
                401
            );
            await expectStatus(
                post(owner, '/mfa/reauth', {
                    password,
                    code: await freshCode(owner, factors.owner.secret)
                }),
                204
            );
            await expectStatus(post(owner, '/team', { username: 'operator', role: 'admin' }), 200);
            await expectStatus(post(owner, '/team', { username: 'Reviewer', role: 'moderator' }), 200);
            factors.admin = await enrollStaff(admin.call, password);
            factors.moderator = await enrollStaff(moderator.call, password);

            await expectStatus(post(admin, '/team', { username: 'Bystander', role: 'owner' }), 403);
            await expectStatus(
                admin.call('/api/admin/team/' + admin.id, { method: 'PATCH', body: { role: 'owner' } }),
                403
            );
            await expectStatus(admin.call('/api/admin/team/' + owner.id, { method: 'DELETE' }), 403);
            await expectStatus(
                admin.call('/api/admin/team/' + owner.id, { method: 'PATCH', body: { role: 'moderator' } }),
                403
            );
            await elevate(owner);
            const lastOwner = await expectStatus(
                owner.call('/api/admin/team/' + owner.id, { method: 'DELETE' }),
                409
            );
            assert.match((await lastOwner.json()).error, /last owner/);
            await expectStatus(
                owner.call('/api/admin/team/' + owner.id, { method: 'PATCH', body: { role: 'admin' } }),
                409
            );
            await expectStatus(post(admin, '/team', { username: 'Bystander', role: 'moderator' }), 200);
            await expectStatus(admin.call('/api/admin/team/' + member.id, { method: 'DELETE' }), 200);
            await expectStatus(get(member, '/state'), 404);

            const { members } = await json(get(admin, '/team'));
            assert.deepEqual(
                members.map(row => [row.username, row.role, row.mfaEnrolled]),
                [
                    ['Founder', 'owner', true],
                    ['Operator', 'admin', true],
                    ['Reviewer', 'moderator', true]
                ]
            );
            const rejected = await db.query(
                "SELECT count(*)::integer AS count FROM admin_audit WHERE action LIKE 'team.%' AND outcome = 'rejected'",
                { type: 'SELECT' }
            );
            assert.ok(rejected[0].count >= 5);
        });

        // Fixtures: a public profile with a published Q&A and one public report.
        await expectStatus(
            target.call('/api/me/profile', {
                method: 'PATCH',
                body: { profilePublic: true, bio: 'Visible biography' }
            }),
            200
        );
        await expectStatus(
            visitor.call('/api/messages/' + target.linkId, {
                method: 'POST',
                body: { content: 'Public question' }
            }),
            201
        );
        await expectStatus(
            visitor.call('/api/messages/' + target.linkId, {
                method: 'POST',
                body: { content: 'Private inbox note' }
            }),
            201
        );
        const inbox = (await json(target.call('/api/me/messages'))).messages;
        const question = inbox.find(message => message.content === 'Public question');
        const { reply } = await json(
            target.call('/api/me/messages/' + question.id + '/reply', {
                method: 'POST',
                body: { content: 'Public answer', visibility: 'public' }
            })
        );
        const { report: publicReport } = await json(
            member.call('/api/replies/' + reply.publicReplyId + '/report', {
                method: 'POST',
                body: { category: 'privacy', description: 'Shares an address' }
            })
        );
        const privateMessage = inbox.find(message => message.content === 'Private inbox note');
        const { report: inboxReport } = await json(
            target.call('/api/me/messages/' + privateMessage.id + '/report', {
                method: 'POST',
                body: { category: 'spam' }
            })
        );

        await t.test('every endpoint hides from visitors and members and checks each role', async () => {
            const unknown = randomUUID();
            const reason = { reason: 'Permission check' };
            // [method, path, body, roles allowed]
            const endpoints = [
                ['GET', '/state', undefined, 'staff'],
                ['POST', '/mfa/unlock', { code: '000000' }, 'staff'],
                ['GET', '/overview', undefined, 'staff'],
                ['GET', '/users', undefined, 'staff'],
                ['GET', '/users/' + unknown, undefined, 'staff'],
                ['POST', `/users/${unknown}/email`, reason, 'admin'],
                ['POST', `/users/${unknown}/suspend`, reason, 'admin'],
                ['POST', `/users/${unknown}/unsuspend`, reason, 'admin'],
                ['POST', `/users/${unknown}/sessions/revoke`, reason, 'admin'],
                ['POST', `/users/${unknown}/messaging`, { ...reason, locked: true }, 'admin'],
                ['POST', `/users/${unknown}/content/remove`, { ...reason, field: 'bio' }, 'staff'],
                ['GET', '/reports', undefined, 'staff'],
                ['GET', '/reports/' + unknown, undefined, 'staff'],
                ['POST', `/reports/${unknown}/assign`, { assignee: 'me' }, 'staff'],
                ['POST', `/reports/${unknown}/notes`, { note: 'x' }, 'staff'],
                ['POST', `/reports/${unknown}/decision`, { decision: 'dismissed' }, 'staff'],
                ['POST', `/reports/${unknown}/restore`, reason, 'staff'],
                ['GET', '/library/questions', undefined, 'admin'],
                [
                    'POST',
                    '/library/questions',
                    {
                        categoryId: 'missing',
                        question: { en: 'Q', ar: 'س' },
                        options: [
                            { en: 'A', ar: 'أ' },
                            { en: 'B', ar: 'ب' }
                        ]
                    },
                    'admin'
                ],
                ['PATCH', '/library/questions/missing-question', { disabled: true }, 'admin'],
                ['GET', '/team', undefined, 'admin'],
                ['POST', '/team', { username: 'nobody-at-all', role: 'moderator' }, 'admin'],
                ['PATCH', '/team/' + unknown, { role: 'moderator' }, 'admin'],
                ['DELETE', '/team/' + unknown, undefined, 'admin'],
                ['GET', '/audit', undefined, 'admin'],
                ['GET', '/system', undefined, 'admin']
            ];
            await elevate(admin);
            await elevate(moderator);
            for (const [method, path, body, allowed] of endpoints) {
                for (const [name, who, permitted] of [
                    ['visitor', visitor, false],
                    ['member', member, false],
                    ['moderator', moderator, allowed === 'staff'],
                    ['admin', admin, true]
                ]) {
                    const response = await who.call('/api/admin' + path, { method, body });
                    const text = await response.text();
                    const hidden = response.status === 404 && JSON.parse(text).error === 'Route not found.';
                    assert.equal(hidden, !permitted, `${name} ${method} ${path}: ${response.status} ${text}`);
                }
            }
            await expectStatus(visitor.call('/api/admin/does-not-exist'), 404);
            const signedOut = client(base);
            signedOut.jar.set('rt_access', 'rt_access=expired');
            const expired = await expectStatus(signedOut.call('/api/admin/state'), 401);
            assert.equal((await expired.json()).code, 'AUTH_REQUIRED');
        });

        await t.test('user search, detail and email reveal stay masked until logged', async () => {
            const page = await json(get(moderator, '/users?q=tar&status=all&sort=username'));
            assert.deepEqual(
                page.users.map(user => user.username),
                ['Target']
            );
            assert.equal(page.users[0].email, 't***@a***.test');
            const byEmail = await json(get(admin, '/users?q=' + encodeURIComponent(target.email)));
            assert.deepEqual(
                byEmail.users.map(user => user.id),
                [target.id]
            );
            const moderatorEmail = await json(get(moderator, '/users?q=' + encodeURIComponent(target.email)));
            assert.deepEqual(moderatorEmail.users, []);
            const sorted = await json(get(admin, '/users?sort=oldest&limit=2'));
            assert.equal(sorted.users.length, 2);
            assert.equal(sorted.hasMore, true);
            const staff = await json(get(admin, '/users?role=staff&sort=username'));
            assert.deepEqual(
                staff.users.map(user => user.role),
                ['owner', 'admin', 'moderator']
            );

            const { user } = await json(get(moderator, '/users/' + target.id));
            assert.equal(user.email, 't***@a***.test');
            assert.equal(user.bio, 'Visible biography');
            assert.deepEqual(user.counts, {
                received: 2,
                followUps: 0,
                replies: 1,
                published: 1,
                sessions: 1,
                reportsFiled: 1
            });
            assert.deepEqual(
                user.reports.map(item => item.id),
                [publicReport.id]
            );
            for (const leak of [
                'Private inbox note',
                'password',
                'passwordHash',
                'senderKey',
                'blockedWords'
            ])
                assert.equal(JSON.stringify(user).includes(leak), false, leak);

            await one('UPDATE admin_sessions SET recent_at = NULL WHERE user_id = $1 RETURNING user_id', [
                admin.id
            ]);
            await expectStatus(
                post(admin, `/users/${target.id}/email`, { reason: 'Support ticket 42' }),
                428
            );
            await elevate(admin);
            const revealed = await json(
                post(admin, `/users/${target.id}/email`, { reason: 'Support ticket 42' })
            );
            assert.deepEqual(revealed, { email: target.email, verified: true });
            const entries = await audits('user.email.reveal', 'user:' + target.id);
            assert.deepEqual(
                entries.map(entry => [entry.actor_id, entry.reason, entry.outcome]),
                [
                    [admin.id, 'Support ticket 42', 'rejected'],
                    [admin.id, 'Support ticket 42', 'success']
                ]
            );
            assert.equal(JSON.stringify(entries).includes(target.email), false);
        });

        await t.test('suspension closes sessions and public pages until lifted', async () => {
            await elevate(admin);
            const profilePath = '/api/users/' + target.linkId;
            const replyPath = '/api/replies/' + reply.publicReplyId;
            await expectStatus(post(admin, `/users/${admin.id}/suspend`, { reason: 'Self' }), 409);
            await expectStatus(post(admin, `/users/${moderator.id}/suspend`, { reason: 'Staff' }), 409);
            await expectStatus(
                post(admin, `/users/${target.id}/unsuspend`, { reason: 'Not suspended' }),
                409
            );
            const suspended = await json(
                post(admin, `/users/${target.id}/suspend`, { reason: 'Spam wave', days: 3 })
            );
            assert.equal(suspended.status, 'suspended');
            assert.ok(new Date(suspended.suspendedUntil) > new Date(Date.now() + 2.9 * 86400000));
            await expectStatus(target.call('/api/me/profile'), 401);
            const login = client(base);
            await expectStatus(
                login.call('/api/auth/login', { method: 'POST', body: { identifier: 'Target', password } }),
                401
            );
            for (const path of [
                profilePath,
                replyPath,
                '/api/replies/profile/' + target.linkId,
                '/api/addresses/Target'
            ])
                await expectStatus(visitor.call(path), 404);
            await expectStatus(
                visitor.call('/api/messages/' + target.linkId, {
                    method: 'POST',
                    body: { content: 'While suspended' }
                }),
                404
            );
            const listed = await json(get(admin, '/users?status=suspended'));
            assert.deepEqual(
                listed.users.map(user => user.id),
                [target.id]
            );

            await expectStatus(
                post(admin, `/users/${target.id}/unsuspend`, { reason: 'Appeal accepted' }),
                200
            );
            await expectStatus(visitor.call(profilePath), 200);
            await expectStatus(visitor.call(replyPath), 200);
            await expectStatus(
                target.call('/api/auth/login', { method: 'POST', body: { identifier: 'Target', password } }),
                200
            );

            // A timed suspension ends on its own.
            await expectStatus(
                post(admin, `/users/${target.id}/suspend`, { reason: 'Cooling off', days: 1 }),
                200
            );
            await one(
                "UPDATE users SET suspended_until = now() - interval '1 second' WHERE id = $1 RETURNING id",
                [target.id]
            );
            await expectStatus(visitor.call(profilePath), 200);
            await expectStatus(
                target.call('/api/auth/login', { method: 'POST', body: { identifier: 'Target', password } }),
                200
            );
            await expectStatus(post(admin, `/users/${target.id}/unsuspend`, { reason: 'Expired' }), 409);
            const history = await audits('user.suspend', 'user:' + target.id);
            assert.deepEqual(
                history.filter(entry => entry.outcome === 'success').map(entry => entry.reason),
                ['Spam wave', 'Cooling off']
            );
            assert.equal(history[1].before_state.status, 'active');
        });

        await t.test('messaging lock, content removal and session revocation are audited', async () => {
            const link = '/api/messages/' + target.linkId;
            await expectStatus(
                post(moderator, `/users/${target.id}/messaging`, { reason: 'Not mine', locked: true }),
                404
            );
            await expectStatus(
                post(admin, `/users/${target.id}/messaging`, { reason: 'Abuse reports', locked: true }),
                200
            );
            await expectStatus(
                visitor.call(link, { method: 'POST', body: { content: 'Blocked by lock' } }),
                404
            );
            const own = (await json(target.call('/api/me/profile'))).profile;
            assert.deepEqual([own.receiveMessages, own.messagingLocked], [true, true]);
            assert.equal(
                (await json(visitor.call('/api/users/' + target.linkId))).profile.receiveMessages,
                false
            );
            await expectStatus(
                post(admin, `/users/${target.id}/messaging`, { reason: 'Again', locked: true }),
                409
            );
            await expectStatus(
                post(admin, `/users/${target.id}/messaging`, { reason: 'Resolved', locked: false }),
                200
            );
            await expectStatus(
                visitor.call(link, { method: 'POST', body: { content: 'After unlock' } }),
                201
            );

            await expectStatus(
                post(moderator, `/users/${target.id}/content/remove`, { reason: 'Doxxing', field: 'bio' }),
                200
            );
            assert.equal((await json(visitor.call('/api/users/' + target.linkId))).profile.bio, null);
            await expectStatus(
                post(moderator, `/users/${target.id}/content/remove`, { reason: 'Again', field: 'bio' }),
                409
            );
            const [removal] = await audits('user.content.remove', 'user:' + target.id);
            assert.deepEqual(
                [removal.actor_id, removal.before_state, removal.after_state],
                [moderator.id, { bio: true }, { bio: false }]
            );

            await elevate(admin);
            await expectStatus(post(admin, `/users/${admin.id}/sessions/revoke`, { reason: 'Self' }), 409);
            const revoked = await json(
                post(admin, `/users/${target.id}/sessions/revoke`, { reason: 'Compromised' })
            );
            assert.ok(revoked.revoked >= 1);
            await expectStatus(target.call('/api/me/profile'), 401);
        });

        await t.test('reports can be assigned, annotated, hidden and restored', async () => {
            const queue = await json(get(moderator, '/reports?status=pending&assigned=unassigned'));
            const queued = queue.reports.map(item => item.id);
            assert.ok(queued.includes(publicReport.id) && queued.includes(inboxReport.id));
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/assign`, { assignee: member.id }),
                400
            );
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/assign`, { assignee: 'me' }),
                200
            );
            assert.deepEqual(
                (await json(get(moderator, '/reports?assigned=me'))).reports.map(item => item.id),
                [publicReport.id]
            );
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/notes`, { note: 'Checking the address' }),
                200
            );
            const { report } = await json(get(admin, '/reports/' + publicReport.id));
            assert.deepEqual(
                [report.content, report.replySnapshot, report.owner, report.assignee, report.restricted],
                ['Public question', 'Public answer', 'Target', 'Reviewer', false]
            );
            assert.deepEqual(
                report.notes.map(note => [note.author, note.note]),
                [['Reviewer', 'Checking the address']]
            );
            assert.deepEqual(
                report.history.map(entry => entry.action),
                ['report.assign', 'report.note']
            );

            const { report: privateReport } = await json(get(moderator, '/reports/' + inboxReport.id));
            assert.equal(privateReport.content, 'Private inbox note');
            assert.deepEqual(
                [privateReport.owner, privateReport.ownerId, privateReport.slug],
                [null, null, null]
            );

            await expectStatus(
                post(moderator, `/reports/${inboxReport.id}/decision`, { decision: 'restricted' }),
                400
            );
            await expectStatus(
                post(moderator, `/reports/${inboxReport.id}/restore`, { reason: 'Nothing hidden' }),
                400
            );
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/restore`, { reason: 'Not hidden' }),
                409
            );
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/decision`, {
                    decision: 'restricted',
                    reason: 'Address shown'
                }),
                200
            );
            await expectStatus(visitor.call('/api/replies/' + reply.publicReplyId), 404);
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/decision`, { decision: 'dismissed' }),
                409
            );
            await expectStatus(
                post(moderator, `/reports/${publicReport.id}/restore`, { reason: 'Address was fake' }),
                200
            );
            await expectStatus(visitor.call('/api/replies/' + reply.publicReplyId), 200);
            const after = (await json(get(moderator, '/reports/' + publicReport.id))).report;
            assert.deepEqual(
                after.history.map(entry => entry.action),
                ['report.assign', 'report.note', 'report.decide', 'report.restore']
            );
            assert.equal(after.slug, reply.slug);
        });

        await t.test('the question library edits both languages and disables questions', async () => {
            const body = {
                categoryId: 'ethics',
                question: { en: 'Would you return a lost wallet?', ar: 'هترجّع محفظة ضايعة؟' },
                options: [
                    { en: 'Yes', ar: 'أيوه' },
                    { en: 'No', ar: 'لأ' }
                ]
            };
            await expectStatus(post(moderator, '/library/questions', body), 404);
            const { id } = await json(post(admin, '/library/questions', body));
            assert.match(id, /^ethics-u[0-9a-f]{8}-choice$/);
            const publicQuestion = await json(visitor.call('/api/library/questions/' + id));
            assert.deepEqual(
                publicQuestion.options.map(option => option.id),
                ['a', 'b', 'other']
            );
            const path = '/api/admin/library/questions/' + id;
            await expectStatus(
                admin.call(path, {
                    method: 'PATCH',
                    body: {
                        question: { en: 'Would you return a found wallet?', ar: 'هترجّع محفظة لقيتها؟' },
                        options: [{ id: 'a', label: { en: 'Always', ar: 'دايمًا' } }]
                    }
                }),
                200
            );
            await expectStatus(
                admin.call(path, {
                    method: 'PATCH',
                    body: { options: [{ id: 'c', label: { en: 'x', ar: 'س' } }] }
                }),
                400
            );
            const edited = await json(visitor.call('/api/library/questions/' + id));
            assert.equal(edited.question.ar, 'هترجّع محفظة لقيتها؟');
            assert.equal(edited.options[0].label.en, 'Always');
            await expectStatus(admin.call(path, { method: 'PATCH', body: { disabled: true } }), 200);
            await expectStatus(visitor.call('/api/library/questions/' + id), 404);
            const listed = await json(get(admin, '/library/questions?status=disabled'));
            assert.deepEqual(
                listed.questions.map(item => item.id),
                [id]
            );
            assert.ok(listed.categories.length >= 10);
            await expectStatus(admin.call(path, { method: 'PATCH', body: { disabled: false } }), 200);
            await expectStatus(visitor.call('/api/library/questions/' + id), 200);
            assert.deepEqual(
                (await audits('question.update', 'question:' + id))
                    .filter(entry => entry.outcome === 'success')
                    .map(entry => entry.after_state.disabled),
                [false, true, false]
            );
        });

        await t.test('audit log is append-only and searchable; system health reports state', async () => {
            await assert.rejects(db.query("UPDATE admin_audit SET reason = 'changed'"), /append only/);
            await assert.rejects(db.query('DELETE FROM admin_audit'), /append only/);
            await assert.rejects(db.query('TRUNCATE admin_audit'), /append only/);
            const first = await json(get(admin, '/audit?action=user.&limit=2'));
            assert.equal(first.entries.length, 2);
            assert.ok(first.entries.every(entry => entry.action.startsWith('user.')));
            const second = await json(get(admin, '/audit?action=user.&limit=2&cursor=' + first.nextCursor));
            assert.ok(Number(second.entries[0].id) < Number(first.entries[1].id));
            const byActor = await json(get(admin, '/audit?actor=reviewer&outcome=success'));
            assert.ok(
                byActor.entries.length > 0 && byActor.entries.every(entry => entry.actor === 'Reviewer')
            );
            const byTarget = await json(get(admin, '/audit?target=user:' + target.id));
            assert.ok(byTarget.entries.some(entry => entry.action === 'user.suspend'));

            await one(
                `INSERT INTO delivery_jobs (dedupe, channel, payload, expires_at, finished_at, failed_at)
                 VALUES ($1, 'email', ''::bytea, now() + interval '1 day', now(), now()) RETURNING id`,
                ['admin-test-' + randomUUID()]
            );
            const system = await json(get(admin, '/system'));
            assert.equal(system.version, require('../package.json').version);
            assert.deepEqual(system.migrations.pending, []);
            assert.equal(system.migrations.latest, '20261129000400-admin-console.js');
            assert.equal(system.delivery.find(row => row.channel === 'email').failed24h, 1);
        });

        await t.test('admin responses never carry secrets or anonymous sender identity', async () => {
            const secrets = await one(
                `SELECT array_agg(encode(sender_key, 'hex')) FILTER (WHERE sender_key IS NOT NULL) AS keys,
                    (SELECT array_agg(password_hash) FROM users) AS hashes FROM messages`
            );
            const everything = seen.map(entry => entry.body).join('\n');
            for (const value of [...(secrets.keys || []), ...secrets.hashes].filter(Boolean))
                assert.equal(everything.includes(value), false);
            for (const word of [
                'sender_key',
                'senderKey',
                'asker_key',
                'password_hash',
                'passwordHash',
                'digest',
                'token_hash'
            ])
                assert.equal(everything.includes(word), false, word);
            const fullEmails = seen.filter(
                entry => !entry.path.endsWith('/email') && entry.body.includes('@admin.example.test')
            );
            assert.deepEqual(fullEmails, []);
        });

        await t.test('rollback refuses to discard admin decisions', async () => {
            await assert.rejects(cli('db:migrate:undo'), /Admin console rollback would discard/);
        });
    } finally {
        await server.stop();
    }
};
