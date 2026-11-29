const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const createApp = require('../app');

async function serve(t, overrides = {}) {
    const messages = [];
    const messaging = {
        async deliverMessage(link, content) {
            if (link !== 'f00dcafe') return 'missing';
            messages.push({ link, content });
            return 'sent';
        }
    };
    const auth = { authenticate: async () => null, ...overrides };
    const config = { production: true, origins: new Set(['https://example.test']) };
    const server = createApp({ messaging, auth, config }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = `http://127.0.0.1:${server.address().port}`;
    const request = (path, options) => fetch(url + path, options);
    const post = (path, data) =>
        request(path, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Roastruth-Request': '1' },
            body: JSON.stringify(data)
        });
    return { request, post, messages };
}

test('legacy profile creation is disabled', async t => {
    const { post } = await serve(t);
    const res = await post('/api/users', { username: ' Member ' });
    assert.equal(res.status, 410);
});

test('both public submission paths deliver to the requested link', async t => {
    const { post, messages } = await serve(t);
    const content = 'Hi ' + String.fromCodePoint(0x1f642);
    for (const path of ['/api/messaged', '/api/messages']) {
        const res = await post(path + '/f00dcafe', { content });
        assert.equal(res.status, 201);
        assert.deepEqual(await res.json(), { message: 'Message sent anonymously' });
    }
    assert.deepEqual(messages, Array(2).fill({ link: 'f00dcafe', content }));
    assert.equal((await post('/api/messages/deadbeef', { content })).status, 404);
    const singleEmoji = String.fromCodePoint(0x1f642);
    assert.equal((await post('/api/messaged/f00dcafe', { content: singleEmoji })).status, 201);
    assert.equal(messages.at(-1).content, singleEmoji);
});

test('public links have no inbox reader and private routes require authentication', async t => {
    const { request } = await serve(t);
    for (const path of ['/api/messaged/f00dcafe', '/api/messages/f00dcafe']) {
        const res = await request(path);
        assert.equal(res.status, 404);
        assert.deepEqual(await res.json(), { error: 'Route not found.' });
    }
    assert.equal((await request('/api/me/messages')).status, 401);
});

test('invalid fields, public links and out-of-range content are rejected before persistence', async t => {
    const { post, messages } = await serve(t);
    assert.equal((await post('/api/messages/invalid', { content: 'hello' })).status, 400);
    for (const data of [
        {},
        { content: '  ' },
        { content: 'x'.repeat(2001) },
        { content: 'hello', extra: true }
    ]) {
        assert.equal((await post('/api/messages/f00dcafe', data)).status, 400);
    }
    assert.deepEqual(messages, []);
    assert.equal((await post('/api/auth/register', { username: ' x ' })).status, 400);
    const account = { username: 'Member', email: 'member@example.test' };
    for (const password of [' '.repeat(12), String.fromCodePoint(0x1f642).repeat(3)]) {
        assert.equal(
            (await post('/api/auth/register', { ...account, password, confirmPassword: password })).status,
            400
        );
    }
});

test('parsing and content type errors use client error status codes', async t => {
    const { request, post } = await serve(t);
    const path = '/api/auth/register';
    assert.equal(
        (await request(path, { method: 'POST', headers: { 'X-Roastruth-Request': '1' }, body: 'plain text' }))
            .status,
        415
    );
    assert.equal(
        (await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' }))
            .status,
        400
    );
    assert.equal((await post(path, { username: 'x'.repeat(33 * 1024) })).status, 413);
});

test('anonymous submissions require the CSRF header', async t => {
    const { request, messages } = await serve(t);
    const res = await request('/api/messages/f00dcafe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content: 'hello' })
    });
    assert.equal(res.status, 403);
    assert.equal(messages.length, 0);
});

test('anonymous senders get a secure, HTTP-only, lax sender cookie once', async t => {
    const { request, post } = await serve(t);
    const first = await post('/api/messages/f00dcafe', { content: 'hello' });
    const [cookie] = first.headers.getSetCookie();
    assert.match(cookie, /^__Host-rt_sender=[A-Za-z0-9_-]{43};/);
    for (const flag of [/; HttpOnly/i, /; Secure/i, /; SameSite=Lax/i, /; Path=\//])
        assert.match(cookie, flag);
    const again = await request('/api/messages/f00dcafe', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Roastruth-Request': '1',
            cookie: cookie.split(';')[0]
        },
        body: JSON.stringify({ content: 'hello again' })
    });
    assert.equal(again.status, 201);
    assert.deepEqual(again.headers.getSetCookie(), []);
});

test('submission aliases share a single rate limit', async t => {
    const { post, messages } = await serve(t);
    for (let i = 0; i < 5; i++) {
        assert.equal((await post('/api/messages/f00dcafe', { content: 'hello' })).status, 201);
    }
    const res = await post('/api/messaged/f00dcafe', { content: 'hello' });
    assert.equal(res.status, 429);
    assert.ok(res.headers.get('retry-after'));
    assert.equal(messages.length, 5);
});

test('browser security requires the CSRF header and allowed origins', async t => {
    const { request } = await serve(t);
    const path = '/api/auth/login';
    assert.equal((await request(path, { method: 'POST' })).status, 403);
    const rejected = await request(path, {
        method: 'POST',
        headers: { Origin: 'https://other.test', 'X-Roastruth-Request': '1' }
    });
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
    const allowed = await request(path, {
        method: 'OPTIONS',
        headers: { Origin: 'https://example.test', 'Access-Control-Request-Method': 'POST' }
    });
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://example.test');
    assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(allowed.headers.get('x-content-type-options'), 'nosniff');
});

test('login rate limiting and secure cookie settings', async t => {
    const { post } = await serve(t, {
        async login() {
            return {
                access: 'sample',
                refresh: 'sample',
                binding: 'sample',
                accessMaxAge: 900_000,
                expiresAt: new Date(Date.now() + 60 * 86400_000)
            };
        }
    });
    const account = { username: 'Member', password: 'sample password' };
    for (let i = 0; i < 10; i++) {
        const res = await post('/api/auth/login', account);
        assert.equal(res.status, 200);
        const cookies = res.headers.getSetCookie();
        assert.equal(cookies.length, 3);
        assert.match(cookies[0], /Max-Age=900/);
        assert.ok(cookies.slice(1).every(cookie => cookie.includes('Expires=')));
        for (const cookie of cookies) {
            assert.match(cookie, /^__Host-/);
            assert.match(cookie, /Path=\/;/);
            assert.match(cookie, /HttpOnly; Secure; SameSite=Strict/);
        }
    }
    assert.equal((await post('/api/auth/login', account)).status, 429);
});
