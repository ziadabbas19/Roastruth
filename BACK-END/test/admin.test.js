const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cell, toCsv } = require('../services/admin/csv');
const { maskEmail } = require('../services/admin/console');
const { roles } = require('../services/admin/permissions');

test('CSV cells keep formulas as text', () => {
    for (const value of ['=1+1', '+1', '-2', '@SUM(A1)', '\t=1', '\r=1', '  =HYPERLINK("x")', '＝1'])
        assert.equal(cell(value).startsWith(`"'`), true, JSON.stringify(value));
    assert.equal(cell('plain'), '"plain"');
    assert.equal(cell('say "hi"'), '"say ""hi"""');
    assert.equal(cell(null), '""');
    assert.equal(cell(['password', 'google']), '"password google"');
    assert.equal(cell(new Date('2026-01-02T03:04:05Z')), '"2026-01-02T03:04:05.000Z"');
});

test('CSV export starts with a byte order mark and quotes every field', () => {
    const csv = toCsv(['username', 'displayName'], [{ username: 'a,b', displayName: 'سارة\n=cmd' }]);
    assert.equal(csv, '﻿"username","displayName"\r\n"a,b","سارة\n=cmd"\r\n');
});

test('only owners export; only owners and admins see full emails', () => {
    assert.ok(roles.owner.includes('users.export'));
    assert.ok(!roles.admin.includes('users.export'));
    assert.ok(!roles.moderator.includes('users.export'));
    assert.ok(roles.owner.includes('users.email') && roles.admin.includes('users.email'));
    assert.ok(!roles.moderator.includes('users.email'));
    assert.equal(maskEmail('target@admin.example.test'), 't***@a***.test');
    assert.equal(maskEmail(null), null);
});

test('the console cookie is host-only, HttpOnly, Secure and strict in production', () => {
    const security = require('../middleware/auth')({}, { production: true, origins: new Set() });
    const cookies = [];
    const res = { cookie: (...args) => cookies.push(args), clearCookie: (...args) => cookies.push(args) };
    const ends = new Date(Date.now() + 30 * 86400000);
    security.setAdmin(res, 'token', ends);
    security.clearAdmin(res);
    const options = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };
    assert.deepEqual(cookies, [
        ['__Host-rt_admin', 'token', { ...options, expires: ends }],
        ['__Host-rt_admin', options]
    ]);
});

const createApp = require('../app');
const authConfig = require('../config/auth');
const { once } = require('node:events');

const env = {
    JWT_SECRET: Buffer.alloc(32, 7).toString('base64url'),
    NODE_ENV: 'production',
    ALLOWED_ORIGINS: 'https://example.test'
};

test('the admin origin must be an exact HTTPS origin in production', () => {
    assert.equal(authConfig(env).adminOrigin, null);
    const config = authConfig({ ...env, ADMIN_ORIGIN: 'https://admin.example.test' });
    assert.equal(config.adminOrigin, 'https://admin.example.test');
    assert.ok(config.origins.has('https://admin.example.test') && config.origins.has('https://example.test'));
    for (const value of [
        'http://admin.example.test',
        'https://admin.example.test/',
        'https://admin.example.test/x'
    ])
        assert.throws(() => authConfig({ ...env, ADMIN_ORIGIN: value }), /Invalid allowed origin/);
});

test('with an admin host, admin writes come from it and sign-out clears the admin cookie', async t => {
    const actor = { userId: 'staff', familyId: 'family' };
    const auth = {
        activeSession: async () => actor,
        authenticate: async () => 'staff',
        logout: async () => 1
    };
    const admin = { security: { who: async () => ({ role: 'owner' }), logout: async () => {} }, data: {} };
    const config = authConfig({ ...env, ADMIN_ORIGIN: 'https://admin.example.test' });
    const server = createApp({ messaging: {}, auth, config, admin }).listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(resolve => server.close(resolve)));
    const post = (path, origin) =>
        fetch(`http://127.0.0.1:${server.address().port}${path}`, {
            method: 'POST',
            headers: {
                'X-Roastruth-Request': '1',
                cookie: '__Host-rt_access=token',
                ...(origin && { Origin: origin })
            }
        });
    assert.equal((await post('/api/admin/logout')).status, 403);
    assert.equal((await post('/api/admin/logout', 'https://example.test')).status, 403);
    const locked = await post('/api/admin/logout', 'https://admin.example.test');
    assert.equal(locked.status, 204);
    const cleared = response => response.headers.getSetCookie().some(item => /^__Host-rt_admin=;/.test(item));
    assert.ok(cleared(locked));
    // Signing in and out on the admin host uses the shared auth routes.
    const out = await post('/api/auth/logout', 'https://admin.example.test');
    assert.equal(out.status, 204);
    assert.ok(cleared(out));
    assert.ok(out.headers.getSetCookie().every(item => !/Domain=/i.test(item)));
});
