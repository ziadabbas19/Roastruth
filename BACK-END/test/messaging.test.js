const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const createApp = require('../app');

async function serve(t, overrides = {}) {
    const messages = [];
    const service = {
        async createUser(name) {
            assert.equal(name, 'Member');
            return 'f00dcafe';
        },
        async deliverMessage(link, content) {
            if (link !== 'f00dcafe') return false;
            messages.push({ link, content });
            return true;
        },
        ...overrides
    };
    const server = createApp(service).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const url = `http://127.0.0.1:${server.address().port}`;
    const request = (path, options) => fetch(url + path, options);
    const post = (path, data) => request(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
    });
    return { request, post, messages };
}

test('profile creation preserves the share link and normalizes input', async t => {
    const { post } = await serve(t);
    const res = await post('/api/users', { username: ' Member ' });
    assert.equal(res.status, 201);
    assert.deepEqual(await res.json(), { message: 'User created', link: '/send/f00dcafe' });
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

test('public links have no inbox reader and unimplemented private routes are closed', async t => {
    const { request } = await serve(t);
    for (const path of ['/api/messaged/f00dcafe', '/api/messages/f00dcafe', '/api/me/messages']) {
        const res = await request(path);
        assert.equal(res.status, 404);
        assert.deepEqual(await res.json(), { error: 'Route not found.' });
    }
});

test('invalid fields, public links and out-of-range content are rejected before persistence', async t => {
    const { post, messages } = await serve(t);
    assert.equal((await post('/api/messages/invalid', { content: 'hello' })).status, 400);
    for (const data of [{}, { content: '  ' }, { content: 'x'.repeat(2001) }, { content: 'hello', extra: true }]) {
        assert.equal((await post('/api/messages/f00dcafe', data)).status, 400);
    }
    assert.deepEqual(messages, []);
    assert.equal((await post('/api/users', { username: ' x ' })).status, 400);
});

test('parsing and content type errors use client error status codes', async t => {
    const { request, post } = await serve(t);
    const path = '/api/users';
    assert.equal((await request(path, { method: 'POST', body: 'plain text' })).status, 415);
    assert.equal((await request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
    assert.equal((await post(path, { username: 'x'.repeat(33 * 1024) })).status, 413);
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

test('identifier conflicts produce a sanitized conflict response', async t => {
    const { post } = await serve(t, {
        async createUser() { throw Object.assign(new Error('internal detail'), { name: 'SequelizeUniqueConstraintError' }); }
    });
    const res = await post('/api/users', { username: 'Member' });
    assert.equal(res.status, 409);
    assert.deepEqual(await res.json(), { error: 'The requested identifier is already in use.' });
});
