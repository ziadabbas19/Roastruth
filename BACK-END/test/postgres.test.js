const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { Client } = require('pg');
const { Sequelize } = require('sequelize');
const jwt = require('jsonwebtoken');
const databaseConfig = require('../config/database');
const connectToDB = require('../config/connectToDB');
const defineModels = require('../models');
const startServer = require('../server');

const exec = promisify(execFile);
const root = path.resolve(__dirname, '..');

test('test database selection and production TLS fail closed', () => {
    assert.throws(() => databaseConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgres://user@localhost/live' }));
    const production = { NODE_ENV: 'production', DATABASE_URL: 'postgres://user@localhost/live' };
    assert.deepEqual(databaseConfig(production).dialectOptions.ssl, { rejectUnauthorized: true });
    assert.throws(() =>
        databaseConfig({ ...production, DATABASE_URL: production.DATABASE_URL + '?sslmode=disable' })
    );
});

test('PostgreSQL foundation on a new private cluster', { timeout: 120000 }, async t => {
    const directory = await fs.mkdtemp(path.join(root, '.postgres-test-'));
    const data = path.join(directory, 'data');
    const socket = path.join(directory, 'socket');
    const role = 'roastruth_test';
    const secret = randomBytes(32);
    const env = {
        PATH: process.env.PATH,
        LC_ALL: 'C',
        NODE_ENV: 'test',
        JWT_SECRET: secret.toString('base64url')
    };
    const run = (command, args) => exec(command, args, { cwd: root, env, timeout: 60000 });
    const cli = (...args) => run(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'), ...args]);
    let started = false;
    let db;
    let backend;
    let running;
    t.after(async () => {
        try {
            if (running) await running.stop();
            if (backend) await backend.close();
            if (db) await db.close();
        } finally {
            if (started) await run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
            await fs.rm(directory, { recursive: true, force: true });
        }
    });

    await fs.mkdir(socket, { mode: 0o700 });
    await run('initdb', [
        '-D',
        data,
        '-U',
        role,
        '--no-locale',
        '--encoding=UTF8',
        '--auth-local=trust',
        '--auth-host=reject'
    ]);
    await fs.appendFile(
        path.join(data, 'postgresql.conf'),
        [
            "listen_addresses = ''",
            "unix_socket_directories = '" + socket.replaceAll("'", "''") + "'",
            'unix_socket_permissions = 0700',
            ''
        ].join('\n')
    );
    await run('pg_ctl', ['-D', data, '-l', path.join(directory, 'postgres.log'), '-w', 'start']);
    started = true;
    const admin = new Client({ host: socket, database: 'postgres', user: role, port: 5432 });
    await admin.connect();
    try {
        await admin.query('CREATE DATABASE roastruth_test');
        await admin.query(
            "ALTER DATABASE roastruth_test SET default_transaction_isolation TO 'repeatable read'"
        );
    } finally {
        await admin.end();
    }
    env.TEST_DATABASE_URL = `postgresql://${role}@localhost/roastruth_test?host=${encodeURIComponent(socket)}`;
    db = new Sequelize(databaseConfig(env));
    const { User, Message, RefreshSession } = defineModels(db);

    await t.test('startup requires a migration, and migration up and seed are repeatable', async () => {
        await assert.rejects(connectToDB(env), { name: 'SequelizeDatabaseError' });
        await cli('db:migrate', '--to', '20261127000100-create-messaging-foundation.js');
        await cli('db:seed:all');
        await assert.rejects(connectToDB(env), /Required migrations are pending/);
        await cli('db:migrate');
        backend = await connectToDB(env);
        await cli('db:seed:all');
        await cli('db:seed:all');
        assert.equal(await User.count(), 1);
        assert.equal(await Message.count(), 1);
        assert.equal((await Message.findOne()).readAt, null);
        assert.match((await cli('db:migrate:status')).stdout, /up\s+20261127000100/);
    });

    if (!backend) return;
    await t.test(
        'schema rollback preserves populated tables; unseed and round-trip migration succeed',
        async () => {
            await cli('db:migrate:undo');
            await cli('db:migrate:undo');
            await assert.rejects(cli('db:migrate:undo'), /Foundation rollback requires empty tables/);
            assert.equal(await Message.count(), 1);
            await cli('db:seed:undo:all');
            assert.equal(await User.count(), 0);
            await cli('db:migrate:undo');
            const [[{ table }]] = await db.query("SELECT to_regclass('public.users') AS table");
            assert.equal(table, null);
            await cli('db:migrate');
        }
    );

    let request;
    let login;
    let member;
    let ownerAccount;
    let secondAccount;
    const password = 'A long test password';
    await t.test(
        'registration, login and public submission preserve privacy and recipient isolation',
        async () => {
            running = await startServer({ ...env, HOST: '127.0.0.1', PORT: '0' });
            const base = `http://127.0.0.1:${running.server.address().port}`;
            request = (route, { method = 'GET', body, cookies = '' } = {}) =>
                fetch(base + route, {
                    method,
                    headers: {
                        'X-Roastruth-Request': '1',
                        cookie: cookies,
                        ...(body !== undefined && { 'Content-Type': 'application/json' })
                    },
                    body: JSON.stringify(body)
                });
            const post = (route, body) => request(route, { method: 'POST', body });
            login = async (identifier, providedPassword = password) => {
                const res = await post('/api/auth/login', { ...identifier, password: providedPassword });
                assert.equal(res.status, 200);
                return {
                    ...(await res.json()).user,
                    cookies: res.headers
                        .getSetCookie()
                        .map(item => item.split(';')[0])
                        .join('; ')
                };
            };
            const registration = { username: 'Member', email: 'MEMBER@example.test', password };
            const registrations = await Promise.all([
                post('/api/auth/register', registration),
                post('/api/auth/register', registration)
            ]);
            assert.deepEqual(
                registrations.map(r => r.status),
                [202, 202]
            );
            assert.deepEqual(await registrations[0].json(), await registrations[1].json());
            assert.equal(registrations[0].headers.getSetCookie().length, 0);
            assert.equal(await User.count({ where: { email: 'member@example.test' } }), 1);
            const account = await User.unscoped().findOne({ where: { username: 'Member' } });
            assert.match(account.passwordHash, /^\$2[aby]\$12\$/);
            assert.equal(account.emailVerifiedAt, null);
            assert.equal(
                await backend.auth.login({ username: 'Member', password: 'incorrect password' }),
                null
            );
            assert.equal(
                await backend.auth.login({ username: 'Unknown', password: 'incorrect password' }),
                null
            );
            assert.equal(await backend.auth.login({ username: 'Sample Inbox', password }), null);
            assert.equal((await post('/api/auth/login', { email: registration.email })).status, 400);
            assert.equal(
                (await post('/api/auth/register', { ...registration, emailVerifiedAt: new Date() })).status,
                400
            );
            for (const action of ['verify-email', 'recover', 'reset-password']) {
                const res = await post('/api/auth/' + action, { email: registration.email });
                assert.equal(res.status, 404);
                assert.equal(res.headers.getSetCookie().length, 0);
            }
            assert.equal((await account.reload()).emailVerifiedAt, null);
            assert.equal(
                (await post('/api/auth/register', { ...registration, password: 'x'.repeat(73) })).status,
                400
            );
            member = await login({ email: 'member@example.test' });
            const { link } = member;
            const publicId = link.split('/').pop();
            const other = await User.create({ username: 'Other Member' });
            const content = 'A private message ' + String.fromCodePoint(0x1f642);
            assert.equal((await post('/api/messaged/' + publicId, { content })).status, 201);
            const owner = await User.findOne({ where: { publicLinkId: publicId } });
            const records = await Message.findAll({ where: { recipientId: owner.id } });
            assert.deepEqual(
                records.map(m => m.content),
                [content]
            );
            assert.equal(await Message.count({ where: { recipientId: other.id } }), 0);
            assert.equal((await fetch(base + '/api/messages/' + publicId)).status, 404);
            assert.equal(await backend.messaging.deliverMessage(randomUUID(), content), false);
            assert.equal(await Message.count(), 1);
        }
    );

    await t.test('rotations, reuse and concurrent refresh revoke the right session family', async () => {
        const refresh = cookies => request('/api/auth/refresh', { method: 'POST', cookies });
        const inbox = cookies => request('/api/me/messages', { cookies });
        const rotated = await refresh(member.cookies);
        assert.equal(rotated.status, 204);
        assert.equal(await rotated.text(), '');
        const newCookies = rotated.headers
            .getSetCookie()
            .map(item => item.split(';')[0])
            .join('; ');
        assert.equal((await inbox(newCookies)).status, 200);
        assert.equal((await refresh(member.cookies)).status, 401);
        assert.equal((await inbox(newCookies)).status, 401);
        assert.equal((await refresh(newCookies)).status, 401);

        const parallel = await login({ username: 'Member' });
        const results = await Promise.all([refresh(parallel.cookies), refresh(parallel.cookies)]);
        assert.deepEqual(results.map(r => r.status).sort(), [204, 401]);
        const rotatedAgain = results
            .find(r => r.status === 204)
            .headers.getSetCookie()
            .map(item => item.split(';')[0])
            .join('; ');
        assert.equal((await inbox(rotatedAgain)).status, 401);

        const expiring = await login({ username: 'Member' });
        const token = expiring.cookies.match(/rt_refresh=([^;]+)/)[1];
        const tokenHash = createHash('sha256').update(token).digest();
        const expired = new Date(Date.now() - 60000);
        const earlier = new Date(Date.now() - 120000);
        assert.equal(
            (
                await RefreshSession.update(
                    { createdAt: earlier, expiresAt: expired },
                    { where: { tokenHash } }
                )
            )[0],
            1
        );
        assert.equal((await refresh(expiring.cookies)).status, 401);
        assert.equal((await inbox(expiring.cookies)).status, 401);

        const first = await login({ username: 'Member' });
        const second = await login({ username: 'Member' });
        const payload = jwt.decode(first.cookies.match(/rt_access=([^;]+)/)[1]);
        const expiredAccess = jwt.sign({ sid: payload.sid }, secret, {
            subject: payload.sub,
            issuer: 'roastruth',
            audience: 'roastruth-api',
            expiresIn: -1
        });
        assert.equal((await inbox('rt_access=' + expiredAccess)).status, 401);
        assert.equal(
            (await request('/api/auth/logout', { method: 'POST', cookies: first.cookies })).status,
            204
        );
        assert.equal((await inbox(first.cookies)).status, 401);
        assert.equal((await inbox(second.cookies)).status, 200);
        const third = await login({ username: 'Member' });
        assert.equal(
            (await request('/api/auth/logout-all', { method: 'POST', cookies: second.cookies })).status,
            204
        );
        assert.equal((await inbox(second.cookies)).status, 401);
        assert.equal((await inbox(third.cookies)).status, 401);
        assert.equal((await refresh(third.cookies)).status, 401);
    });

    await t.test('PostgreSQL enforces ownership, public identifiers and content limits', async () => {
        const owner = await User.findOne({ where: { username: 'Member' } });
        await assert.rejects(User.create({ username: 'Another Member', publicLinkId: owner.publicLinkId }), {
            name: 'SequelizeUniqueConstraintError'
        });
        await assert.rejects(Message.create({ recipientId: randomUUID(), content: 'Hello' }), {
            name: 'SequelizeForeignKeyConstraintError'
        });
        await assert.rejects(Message.create({ recipientId: owner.id, content: 'x' }), {
            name: 'SequelizeDatabaseError'
        });
        await assert.rejects(owner.destroy(), error => ['23001', '23503'].includes(error.original?.code));
        assert.equal(await User.count({ where: { id: owner.id } }), 1);
        assert.equal(await Message.count({ where: { recipientId: owner.id } }), 1);
        const [[index]] = await db.query(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'messages_inbox_idx'"
        );
        assert.match(index.indexdef, /recipient_id, created_at DESC, id DESC/);
        const singleEmoji = String.fromCodePoint(0x1f642);
        const legacy = await User.create({ username: 'A' + singleEmoji, publicLinkId: 'abcd1234' });
        assert.equal(await backend.messaging.deliverMessage(legacy.publicLinkId, singleEmoji), true);
        assert.equal(await Message.count({ where: { recipientId: legacy.id } }), 1);
    });

    await t.test('session digests, lifetime and one unrevoked token per family are enforced', async () => {
        const owner = await User.findOne({ where: { username: 'Other Member' } });
        const session = {
            familyId: randomUUID(),
            userId: owner.id,
            tokenHash: randomBytes(32),
            expiresAt: new Date(Date.now() + 60000)
        };
        const first = await RefreshSession.create(session);
        await assert.rejects(RefreshSession.create({ ...session, tokenHash: randomBytes(32) }), {
            name: 'SequelizeUniqueConstraintError'
        });
        await assert.rejects(RefreshSession.create({ ...session, familyId: randomUUID() }), {
            name: 'SequelizeUniqueConstraintError'
        });
        await assert.rejects(
            RefreshSession.create({ ...session, familyId: randomUUID(), tokenHash: Buffer.alloc(1) }),
            { name: 'SequelizeDatabaseError' }
        );
        await assert.rejects(
            RefreshSession.create({
                ...session,
                familyId: randomUUID(),
                tokenHash: randomBytes(32),
                expiresAt: new Date(0)
            }),
            { name: 'SequelizeDatabaseError' }
        );
        await db.transaction(async transaction => {
            await first.update({ revokedAt: new Date() }, { transaction });
            await RefreshSession.create({ ...session, tokenHash: randomBytes(32) }, { transaction });
        });
        assert.equal(
            await RefreshSession.count({ where: { familyId: session.familyId, revokedAt: null } }),
            1
        );
    });

    await t.test(
        'private inbox supports pagination and account-scoped read, archive and delete',
        async () => {
            const account = await login({ username: 'Member' });
            ownerAccount = account;
            const otherRegistration = await request('/api/auth/register', {
                method: 'POST',
                body: { username: 'Second Account', email: 'second@example.test', password }
            });
            assert.equal(otherRegistration.status, 202);
            const other = await login({ username: 'Second Account' });
            secondAccount = other;
            const inbox = '/api/me/messages';
            const as = async (client, url, status, options = {}) => {
                const res = await request(url, { cookies: client.cookies, ...options });
                assert.equal(res.status, status);
                return status === 204 ? null : res.json();
            };
            for (const [content, micros] of [
                ['First message', '000001'],
                ['Second message', '000002'],
                ['Third message', '000002']
            ]) {
                await db.query(
                    'INSERT INTO messages (recipient_id, content, created_at) VALUES ($1, $2, $3)',
                    {
                        bind: [account.id, content, '2024-01-01T00:00:00.' + micros + 'Z']
                    }
                );
            }
            const seen = [];
            let cursor;
            do {
                const page = await as(
                    account,
                    inbox + '?sort=oldest&limit=1' + (cursor ? '&cursor=' + cursor : ''),
                    200
                );
                assert.deepEqual(Object.keys(page.messages[0]).sort(), [
                    'archivedAt',
                    'content',
                    'createdAt',
                    'id',
                    'readAt'
                ]);
                seen.push(page.messages[0]);
                cursor = page.nextCursor;
                if (seen.length === 1) {
                    assert.ok(cursor);
                    await as(account, inbox + '?sort=newest&cursor=' + cursor, 400);
                }
            } while (cursor && seen.length < 5);
            assert.equal(seen.length, 4);
            assert.equal(seen[0].content, 'First message');
            assert.equal(new Set(seen.map(row => row.id)).size, 4);
            const [first, second] = seen.map(row => inbox + '/' + row.id);
            assert.deepEqual((await as(other, inbox, 200)).messages, []);
            await as(other, first, 404, { method: 'PATCH', body: { read: true } });
            await as(other, first, 404, { method: 'DELETE' });
            assert.deepEqual(await as(other, inbox + '/read-all', 200, { method: 'POST' }), { updated: 0 });
            assert.deepEqual(await as(account, inbox + '/unread-count', 200), { count: 4 });
            assert.ok(
                (await as(account, first, 200, { method: 'PATCH', body: { read: true } })).message.readAt
            );
            assert.ok(
                (await as(account, second, 200, { method: 'PATCH', body: { archived: true } })).message
                    .archivedAt
            );
            assert.deepEqual(await as(account, inbox + '/unread-count', 200), { count: 2 });
            assert.equal((await as(account, inbox + '?status=read', 200)).messages.length, 1);
            assert.equal(
                (await as(account, inbox + '?folder=archive&status=unread', 200)).messages.length,
                1
            );
            assert.deepEqual(await as(account, inbox + '/read-all', 200, { method: 'POST' }), { updated: 2 });
            assert.equal(
                (await as(account, second, 200, { method: 'PATCH', body: { archived: false } })).message
                    .archivedAt,
                null
            );
            assert.equal(
                (await as(account, first, 200, { method: 'PATCH', body: { read: false } })).message.readAt,
                null
            );
            assert.deepEqual(await as(account, inbox + '/unread-count', 200), { count: 2 });
            await as(account, first, 204, { method: 'DELETE' });
            await as(account, first, 404, { method: 'DELETE' });
            await assert.rejects(
                cli('db:migrate:undo', '--name', '20261127000300-add-accounts-and-inbox.js'),
                /requires default account and message state/
            );
        }
    );

    await t.test('profile privacy, reception toggle and link rotation apply immediately', async () => {
        const account = await login({ username: 'Member' });
        const original = account.link.split('/').pop();
        const privatePath = '/api/me/profile';
        const publicPath = '/api/users/';
        const send = id =>
            request('/api/messages/' + id, {
                method: 'POST',
                body: { content: 'New message' }
            });
        assert.equal((await request(publicPath + original)).status, 404);
        assert.equal((await request(privatePath, { cookies: account.cookies })).status, 200);
        const updated = await request(privatePath, {
            method: 'PATCH',
            cookies: account.cookies,
            body: {
                profilePublic: true,
                receiveMessages: false,
                displayName: 'Member display',
                bio: 'Brief profile'
            }
        });
        assert.equal(updated.status, 200);
        assert.equal((await send(original)).status, 404);
        const visible = await request(publicPath + original);
        assert.deepEqual((await visible.json()).profile, {
            username: 'Member',
            displayName: 'Member display',
            bio: 'Brief profile',
            receiveMessages: false
        });
        const rotated = await request(privatePath + '/regenerate-link', {
            method: 'POST',
            cookies: account.cookies
        });
        assert.equal(rotated.status, 200);
        const current = (await rotated.json()).profile.publicLinkId;
        assert.notEqual(current, original);
        assert.equal((await request(publicPath + original)).status, 404);
        assert.equal((await request(publicPath + current)).status, 200);
        assert.equal(
            (
                await request(privatePath, {
                    method: 'PATCH',
                    cookies: account.cookies,
                    body: { receiveMessages: true }
                })
            ).status,
            200
        );
        assert.equal((await send(original)).status, 404);
        assert.equal((await send(current)).status, 201);
    });

    await t.test('reporting is recipient-only, duplicate-safe and visible only to moderators', async () => {
        const pendingPath = '/api/moderation/reports';
        const target = await Message.create({ recipientId: ownerAccount.id, content: 'Reported example' });
        const privateOnly = await Message.create({
            recipientId: ownerAccount.id,
            content: 'Unreported example'
        });
        const reportPath = '/api/me/messages/' + target.id + '/report';
        const reportOptions = { method: 'POST', body: { category: 'spam', description: 'Repeated text' } };
        assert.equal((await request(reportPath, reportOptions)).status, 401);
        assert.equal(
            (await request(reportPath, { ...reportOptions, cookies: secondAccount.cookies })).status,
            404
        );
        assert.equal((await request(pendingPath, { cookies: secondAccount.cookies })).status, 403);
        assert.equal(
            (
                await request(pendingPath + '/' + randomUUID(), {
                    method: 'PATCH',
                    cookies: secondAccount.cookies,
                    body: { decision: 'reviewed' }
                })
            ).status,
            403
        );
        assert.equal(
            (
                await request('/api/me/profile', {
                    method: 'PATCH',
                    cookies: secondAccount.cookies,
                    body: { role: 'moderator' }
                })
            ).status,
            400
        );

        const asOwner = { ...reportOptions, cookies: ownerAccount.cookies };
        const submissions = await Promise.all([request(reportPath, asOwner), request(reportPath, asOwner)]);
        assert.deepEqual(submissions.map(response => response.status).sort(), [201, 409]);
        const { report } = await submissions.find(response => response.status === 201).json();
        assert.equal(report.status, 'pending');
        assert.equal(
            (await request(pendingPath + '/' + report.id, { cookies: secondAccount.cookies })).status,
            403
        );
        assert.equal(
            (
                await request('/api/me/messages/' + target.id, {
                    method: 'DELETE',
                    cookies: ownerAccount.cookies
                })
            ).status,
            204
        );

        await db.query('INSERT INTO moderators (user_id) VALUES ($1)', { bind: [secondAccount.id] });
        const asModerator = { cookies: secondAccount.cookies };
        const extra = await Message.create({
            recipientId: ownerAccount.id,
            content: 'Another reported example'
        });
        const next = await request('/api/me/messages/' + extra.id + '/report', asOwner);
        assert.equal(next.status, 201);
        const secondReport = (await next.json()).report;
        const firstPage = await (await request(pendingPath + '?limit=1', asModerator)).json();
        assert.deepEqual(
            firstPage.reports.map(item => item.id),
            [secondReport.id]
        );
        assert.deepEqual(Object.keys(firstPage.reports[0]).sort(), ['category', 'createdAt', 'id', 'status']);
        const laterPage = await (
            await request(pendingPath + '?limit=1&cursor=' + firstPage.nextCursor, asModerator)
        ).json();
        assert.deepEqual(
            laterPage.reports.map(item => item.id),
            [report.id]
        );
        assert.equal(laterPage.nextCursor, null);

        const itemPath = pendingPath + '/' + report.id;
        const detail = await request(itemPath, asModerator);
        assert.equal(detail.headers.get('cache-control'), 'no-store');
        const snapshot = (await detail.json()).report;
        assert.equal(snapshot.content, 'Reported example');
        assert.equal(snapshot.description, 'Repeated text');
        assert.equal(Object.prototype.hasOwnProperty.call(snapshot, 'reporterId'), false);
        assert.equal((await request(pendingPath + '/' + privateOnly.id, asModerator)).status, 404);
        const decide = decision => request(itemPath, { ...asModerator, method: 'PATCH', body: { decision } });
        const outcomes = await Promise.all([decide('reviewed'), decide('dismissed')]);
        assert.deepEqual(outcomes.map(item => item.status).sort(), [204, 409]);
        const [[event]] = await db.query(
            'SELECT moderator_id, decision FROM moderation_events WHERE report_id = $1',
            {
                bind: [report.id]
            }
        );
        assert.equal(event.moderator_id, secondAccount.id);
        assert.equal(event.decision, (await (await request(itemPath, asModerator)).json()).report.status);
        assert.deepEqual(
            (await (await request(pendingPath, asModerator)).json()).reports.map(item => item.id),
            [secondReport.id]
        );
        await db.query('DELETE FROM moderators WHERE user_id = $1', { bind: [secondAccount.id] });
        assert.equal((await request(itemPath, asModerator)).status, 403);
        await assert.rejects(cli('db:migrate:undo'), /Moderation rollback requires empty tables/);
    });
});
