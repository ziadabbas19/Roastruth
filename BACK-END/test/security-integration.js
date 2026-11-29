const assert = require('node:assert/strict');
const { createECDH, generateKeyPairSync, randomBytes, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const start = require('../server');
const { queries } = require('../services/product-db');

const password = 'Fixture only initial password 7!';
const updated = 'Fixture only updated password 8!';
const origin = 'https://roastruth.test';

function cookieClient(base) {
    const jar = new Map();
    return {
        jar,
        async call(path, { method = 'GET', body, challenge } = {}) {
            const response = await fetch(base + path, {
                method,
                redirect: 'manual',
                headers: {
                    cookie: [...jar.values()].join('; '),
                    'Content-Type': 'application/json',
                    'X-Roastruth-Request': '1',
                    ...(challenge && { 'X-Roastruth-Challenge': challenge })
                },
                body: body === undefined ? undefined : JSON.stringify(body)
            });
            for (const raw of response.headers.getSetCookie()) {
                const [pair] = raw.split(';');
                const name = pair.split('=')[0];
                if (!pair.split('=')[1]) jar.delete(name);
                else jar.set(name, pair);
            }
            return response;
        }
    };
}
const post = (client, path, body, action) =>
    client.call(path, { method: 'POST', body, challenge: action && action + ':' + randomUUID() });
const status = async (operation, code) => {
    const r = await operation;
    assert.equal(r.status, code, await r.clone().text());
    return r;
};

module.exports = async function verify(t, db, env) {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...pair.publicKey.export({ format: 'jwk' }), kid: 'fixture', use: 'sig' };
    const vapid = createECDH('prime256v1');
    vapid.generateKeys();
    const deliveries = [];
    let failDelivery = false;
    const ids = new Map();
    const pushRequests = [];
    async function request(url, options) {
        const target = String(url);
        if (target.includes('/siteverify')) {
            const { response } = JSON.parse(options.body);
            const [action] = response.split(':');
            return Response.json({
                success: true,
                action,
                hostname: 'roastruth.test',
                challenge_ts: new Date().toISOString()
            });
        }
        if (target === 'https://api.brevo.com/v3/smtp/email') {
            if (failDelivery) return new Response(null, { status: 503 });
            const message = JSON.parse(options.body);
            deliveries.push(message);
            assert.ok(message.headers.IdempotencyKey);
            assert.match(message.htmlContent, /lang="(?:en|ar)"/);
            return Response.json({ messageId: 'fixture' });
        }
        if (target === 'https://oauth2.googleapis.com/token') {
            const grant = ids.get(options.body.get('code'));
            assert.ok(grant);
            assert.ok(options.body.get('code_verifier'));
            return Response.json({
                id_token: jwt.sign(
                    { sub: grant.sub, nonce: grant.nonce, email: grant.email, email_verified: true },
                    pair.privateKey,
                    {
                        algorithm: 'RS256',
                        keyid: 'fixture',
                        issuer: 'https://accounts.google.com',
                        audience: 'google-test-client',
                        expiresIn: '5m'
                    }
                )
            });
        }
        if (target === 'https://www.googleapis.com/oauth2/v3/certs') return Response.json({ keys: [jwk] });
        if (target === 'https://api.x.com/2/oauth2/token') {
            assert.equal(
                options.headers.Authorization,
                'Basic ' + Buffer.from('x-test-client:x-test-secret').toString('base64')
            );
            return Response.json({ access_token: 'local-x-grant' });
        }
        if (target === 'https://api.x.com/2/users/me') return Response.json({ data: { id: '487654321' } });
        throw new Error('Unexpected external operation in test.');
    }
    const server = await start(
        {
            ...env,
            HOST: '127.0.0.1',
            PORT: '0',
            ROASTRUTH_PUBLIC_ORIGIN: origin,
            BREVO_API_KEY: 'test-brevo-key',
            EMAIL_FROM: 'no-reply@roastruth.test',
            GOOGLE_AUTH_ENABLED: 'true',
            GOOGLE_CLIENT_ID: 'google-test-client',
            GOOGLE_CLIENT_SECRET: 'google-test-secret',
            GOOGLE_REDIRECT_URI: origin + '/api/auth/google/callback',
            X_AUTH_ENABLED: 'true',
            X_CLIENT_ID: 'x-test-client',
            X_CLIENT_SECRET: 'x-test-secret',
            X_REDIRECT_URI: origin + '/api/auth/x/callback',
            TURNSTILE_ENABLED: 'true',
            TURNSTILE_SITE_KEY: 'test-key',
            TURNSTILE_SECRET_KEY: 'test-secret',
            WEB_PUSH_ENABLED: 'true',
            VAPID_PUBLIC_KEY: vapid.getPublicKey().toString('base64url'),
            VAPID_PRIVATE_KEY: Buffer.from(
                vapid.getPrivateKey().toString('hex').padStart(64, '0'),
                'hex'
            ).toString('base64url'),
            VAPID_SUBJECT: 'mailto:test@roastruth.test'
        },
        {
            request,
            pushTransport: {
                lookup: async () => [{ address: '8.8.8.8', family: 4 }],
                post: async (url, headers, body) => {
                    pushRequests.push({ url: url.hostname, headers, body });
                    return 201;
                }
            }
        }
    );
    try {
        const base = 'http://127.0.0.1:' + server.server.address().port;
        const owner = cookieClient(base),
            stranger = cookieClient(base);
        const address = 'security-fixture@example.test';
        async function codeFor(to, subject) {
            await server.drain();
            const mail = deliveries.findLast(
                message => message.to[0].email === to && message.subject === subject
            );
            assert.ok(mail);
            const code = mail.htmlContent.match(/>(\d{8})<\/p>/)?.[1];
            assert.ok(code);
            return code;
        }
        async function oauthStart(client, provider, link = false, subject, email) {
            const begin = await status(
                post(client, '/api/auth/' + provider + '/start', { locale: 'en', link }),
                200
            );
            const authorize = new URL((await begin.json()).url);
            assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256');
            const grant = randomUUID();
            if (provider === 'google')
                ids.set(grant, { sub: subject, nonce: authorize.searchParams.get('nonce'), email });
            return (
                '/api/auth/' +
                provider +
                '/callback?' +
                new URLSearchParams({ state: authorize.searchParams.get('state'), code: grant })
            );
        }
        await t.test(
            'Turnstile and durable email challenges enforce expiry, replay and transition rules',
            async () => {
                const registration = {
                    username: 'SecurityFixture',
                    email: address,
                    password,
                    confirmPassword: password
                };
                await status(post(owner, '/api/auth/register', registration), 403);
                const challenge = 'register:' + randomUUID();
                const created = await status(
                    owner.call('/api/auth/register', {
                        method: 'POST',
                        body: registration,
                        challenge
                    }),
                    201
                );
                const ownerId = (await created.json()).user.id;
                await status(
                    owner.call('/api/auth/register', {
                        method: 'POST',
                        body: { ...registration, username: 'CaptchaReplay' },
                        challenge
                    }),
                    403
                );
                failDelivery = true;
                try {
                    await server.drain();
                    await status(owner.call('/api/me/profile'), 200);
                    await status(post(owner, '/api/auth/logout', {}), 204);
                    await status(
                        post(owner, '/api/auth/login', { username: registration.username, password }),
                        200
                    );
                } finally {
                    failDelivery = false;
                }
                await queries(db).rows(
                    'UPDATE delivery_jobs SET next_at=now() WHERE user_id=$1 AND finished_at IS NULL',
                    [ownerId]
                );
                await status(post(owner, '/api/auth/google/start', { link: true }), 403);
                await status(post(stranger, '/api/auth/email/reset', { email: address }, 'reset'), 202);
                const before = await (await owner.call('/api/me/profile')).json();
                assert.equal(before.profile.emailVerified, false);
                await status(post(stranger, '/api/auth/email/otp', { email: address }, 'otp'), 202);
                await server.drain();
                assert.equal(
                    deliveries.some(mail => mail.subject === 'Sign-in code' && mail.to[0].email === address),
                    false
                );
                const verifyCode = await codeFor(address, 'Verify your email');
                await status(post(owner, '/api/auth/email/verify/complete', { code: verifyCode }), 204);
                await status(post(owner, '/api/auth/email/verify/complete', { code: verifyCode }), 400);
                const impostor = cookieClient(base);
                const attemptedPassword = 'Pending duplicate 8!';
                await queries(db).rows(
                    "UPDATE auth_challenges SET issued_at=now()-interval '2 minutes' WHERE user_id=$1 AND purpose='verify'",
                    [ownerId]
                );
                const duplicate = await status(
                    post(
                        impostor,
                        '/api/auth/register',
                        {
                            username: 'MailboxConflict',
                            email: address,
                            password: attemptedPassword,
                            confirmPassword: attemptedPassword
                        },
                        'register'
                    ),
                    201
                );
                const pendingId = (await duplicate.json()).user.id;
                assert.notEqual(pendingId, ownerId);
                assert.equal(
                    (await (await impostor.call('/api/me/profile')).json()).profile.emailVerified,
                    false
                );
                assert.equal(
                    await queries(db).one('SELECT id FROM users WHERE email=$1 AND id=$2', [
                        address,
                        pendingId
                    ]),
                    undefined
                );
                const conflictCode = await codeFor(address, 'Verify your email');
                const incorrectCode = String((Number(conflictCode) + 1) % 100000000).padStart(8, '0');
                await status(post(impostor, '/api/auth/email/verify/complete', { code: incorrectCode }), 400);
                const denied = await status(
                    post(impostor, '/api/auth/email/verify/complete', { code: conflictCode }),
                    409
                );
                assert.equal((await denied.json()).code, 'EMAIL_UNAVAILABLE');
                await status(
                    post(impostor, '/api/auth/login', { email: address, password: attemptedPassword }),
                    401
                );
                assert.equal(
                    (await queries(db).one('SELECT id FROM users WHERE email=$1', [address])).id,
                    ownerId
                );
                await status(post(stranger, '/api/auth/email/otp', { email: address }, 'otp'), 202);
                const otp = await codeFor(address, 'Sign-in code');
                await status(
                    post(stranger, '/api/auth/email/otp/complete', { email: address, code: otp }),
                    204
                );
                await status(
                    post(stranger, '/api/auth/email/otp/complete', { email: address, code: otp }),
                    400
                );
                assert.equal((await stranger.call('/api/me/profile')).status, 200);
                await status(post(owner, '/api/auth/email/reset', { email: address }, 'reset'), 202);
                const recovery = await codeFor(address, 'Reset your password');
                await status(
                    post(owner, '/api/auth/email/reset/complete', {
                        email: address,
                        code: recovery,
                        password: 'Weak password 7',
                        confirmPassword: 'Weak password 7'
                    }),
                    400
                );

                await status(
                    post(owner, '/api/auth/email/reset/complete', {
                        email: address,
                        code: recovery,
                        password: updated,
                        confirmPassword: updated
                    }),
                    204
                );
                await status(stranger.call('/api/me/profile'), 401);
                await status(post(owner, '/api/auth/login', { email: address, password: updated }), 200);
            }
        );
        await t.test(
            'Google signature, browser-bound state, explicit linking and concurrent X signup',
            async () => {
                const outsider = cookieClient(base);
                const callback = await oauthStart(owner, 'google', true, 'test-known-google', address);
                assert.match(
                    (await status(outsider.call(callback), 303)).headers.get('location'),
                    /oauth=error$/
                );
                assert.match(
                    (await status(owner.call(callback), 303)).headers.get('location'),
                    /oauth=linked$/
                );
                assert.match(
                    (await status(owner.call(callback), 303)).headers.get('location'),
                    /oauth=error$/
                );
                const links = await (await owner.call('/api/auth/connections')).json();
                assert.equal(links.providers[0].provider, 'google');
                const signIn = await oauthStart(outsider, 'google', false, 'test-known-google', address);
                assert.match(
                    (await status(outsider.call(signIn), 303)).headers.get('location'),
                    /oauth=success$/
                );
                const collision = cookieClient(base);
                const signup = await oauthStart(collision, 'google', false, 'different-google', address);
                assert.match(
                    (await status(collision.call(signup), 303)).headers.get('location'),
                    /oauth=onboarding$/
                );
                await status(
                    post(collision, '/api/auth/onboarding/complete', { username: 'ExistingEmailCollision' }),
                    409
                );
                const google = cookieClient(base);
                const newEmail = 'google-fixture@example.test';
                const newGoogle = await oauthStart(google, 'google', false, 'test-new-google', newEmail);
                assert.match(
                    (await status(google.call(newGoogle), 303)).headers.get('location'),
                    /oauth=onboarding$/
                );
                await status(post(google, '/api/auth/onboarding/complete', { username: 'اسم_جديد' }), 400);
                await status(
                    post(google, '/api/auth/onboarding/complete', { username: 'NewGoogleFixture' }),
                    204
                );
                const googleProfile = (await (await google.call('/api/me/profile')).json()).profile;
                assert.equal(googleProfile.emailVerified, true);
                const googleSessions = (await (await google.call('/api/auth/sessions')).json()).sessions;
                assert.equal(
                    Date.parse(googleSessions[0].expiresAt) - Date.parse(googleSessions[0].createdAt),
                    60 * 86400_000
                );
                const connections = await (await google.call('/api/auth/connections')).json();
                assert.equal(connections.password, false);
                await status(post(google, '/api/auth/logout'), 204);
                const comeback = await oauthStart(google, 'google', false, 'test-new-google', newEmail);
                assert.match(
                    (await status(google.call(comeback), 303)).headers.get('location'),
                    /oauth=success$/
                );
                const fresh = cookieClient(base);
                const xCallback = await oauthStart(fresh, 'x');
                assert.match(
                    (await status(fresh.call(xCallback), 303)).headers.get('location'),
                    /oauth=onboarding$/
                );
                assert.deepEqual(await (await fresh.call('/api/auth/onboarding')).json(), {
                    provider: 'x',
                    needsEmail: true
                });
                const xEmail = 'x-fixture@example.test';
                await status(post(fresh, '/api/auth/onboarding/email', { email: xEmail }, 'onboarding'), 202);
                const xCode = await codeFor(xEmail, 'Verify your email');
                const created = await Promise.all([
                    post(fresh, '/api/auth/onboarding/complete', { username: 'XMemberFixture', code: xCode }),
                    post(fresh, '/api/auth/onboarding/complete', { username: 'XMemberFixture', code: xCode })
                ]);
                assert.deepEqual(created.map(response => response.status).sort(), [204, 400]);
                await status(
                    post(fresh, '/api/auth/password', { password: updated, confirmPassword: updated }),
                    204
                );
                await status(fresh.call('/api/auth/connections/x', { method: 'DELETE', body: {} }), 204);
            }
        );
        await t.test('Notifications enforce ownership and queue privacy-preserving push', async () => {
            const profile = (await (await owner.call('/api/me/profile')).json()).profile;
            const preferences = (await (await owner.call('/api/me/notifications/preferences')).json())
                .preferences;
            preferences.message.push = true;
            await status(
                owner.call('/api/me/notifications/preferences', { method: 'PATCH', body: { preferences } }),
                204
            );
            const clientKey = createECDH('prime256v1');
            clientKey.generateKeys();
            const key = {
                label: 'Fixture Android',
                keys: {
                    p256dh: clientKey.getPublicKey().toString('base64url'),
                    auth: randomBytes(16).toString('base64url')
                }
            };
            await status(
                post(owner, '/api/me/notifications/devices', { ...key, endpoint: 'https://127.0.0.1/admin' }),
                400
            );
            await status(
                post(owner, '/api/me/notifications/devices', {
                    ...key,
                    endpoint: 'https://fcm.googleapis.com/fcm/send/fixture-token'
                }),
                201
            );
            await status(
                post(
                    stranger,
                    '/api/messages/' + profile.publicLinkId,
                    { content: 'Never publish this message body' },
                    'anonymous'
                ),
                201
            );
            const list = await (await owner.call('/api/me/notifications')).json();
            const message = list.items.find(item => item.category === 'message');
            assert.ok(message);
            assert.equal(JSON.stringify(message).includes('Never publish'), false);
            const unauthorized = cookieClient(base);
            await status(unauthorized.call('/api/me/notifications/' + message.id, { method: 'DELETE' }), 401);
            await status(owner.call('/api/me/notifications/' + message.id, { method: 'PATCH' }), 204);
            await server.drain();
            await server.drain();
            assert.equal(pushRequests.length, 1);
            assert.equal(pushRequests[0].headers['Content-Encoding'], 'aes128gcm');
            assert.equal(pushRequests[0].body.includes(Buffer.from('Never publish')), false);
            await status(owner.call('/api/me/notifications/' + message.id, { method: 'DELETE' }), 204);
            const { one } = queries(db);
            assert.equal(
                await one('SELECT 1 AS found FROM notifications WHERE id=$1', [message.id]),
                undefined
            );
        });
    } finally {
        await server.stop();
    }
};
