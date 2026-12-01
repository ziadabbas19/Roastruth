const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes, createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { rootCertificates } = require('node:tls');
const { promisify } = require('node:util');
const { once } = require('node:events');
const { Client } = require('pg');
const utcInstant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;
const { Sequelize } = require('sequelize');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const sharp = require('sharp');
const databaseConfig = require('../config/database');
const connectToDB = require('../config/connectToDB');
const defineModels = require('../models');
const startServer = require('../server');
const createApp = require('../app');
const { avatarService, coverService } = require('../services/avatars');
const r2Storage = require('../storage/r2');
const localAvatars = require('../storage/avatars');
const migrateMedia = require('../scripts/migrate-media');
const { enrollStaff } = require('./http-client');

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

const railwayProduction = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://user@postgres.railway.internal/roastruth?sslmode=require'
};

test('Railway production requires explicit opt-in for TLS without certificate verification', () => {
    for (const value of [undefined, 'false', 'TRUE']) {
        const config = databaseConfig({ ...railwayProduction, DB_ALLOW_SELF_SIGNED: value });
        assert.deepEqual(config.dialectOptions.ssl, { rejectUnauthorized: true });
    }
    const config = databaseConfig({ ...railwayProduction, DB_ALLOW_SELF_SIGNED: 'true' });
    assert.equal(config.host, 'postgres.railway.internal');
    assert.deepEqual(config.dialectOptions.ssl, { rejectUnauthorized: false });
});

test('self-signed exception is rejected outside the Railway private production TLS configuration', () => {
    for (const hostname of [
        'database.example.com',
        'postgres.proxy.rlwy.net',
        'postgres.railway.internal.example.com',
        'postgres-railway.internal',
        'railway.internal',
        'postgres..railway.internal',
        '127.0.0.1',
        '[::1]'
    ]) {
        assert.throws(
            () =>
                databaseConfig({
                    ...railwayProduction,
                    DATABASE_URL: `postgresql://user@${hostname}/roastruth?sslmode=require`,
                    DB_ALLOW_SELF_SIGNED: 'true'
                }),
            /DB_ALLOW_SELF_SIGNED requires production/
        );
    }

    const allowSelfSigned = { ...railwayProduction, DB_ALLOW_SELF_SIGNED: 'true' };
    for (const search of ['', '?sslmode=verify-full', '?sslmode=require&sslmode=verify-full']) {
        assert.throws(
            () =>
                databaseConfig({
                    ...allowSelfSigned,
                    DATABASE_URL: railwayProduction.DATABASE_URL.split('?')[0] + search
                }),
            /DB_ALLOW_SELF_SIGNED requires production/
        );
    }
    assert.throws(
        () =>
            databaseConfig({
                ...allowSelfSigned,
                DATABASE_URL: railwayProduction.DATABASE_URL + '&host=/tmp'
            }),
        /Unsupported database connection options/
    );
    assert.throws(
        () => databaseConfig({ ...allowSelfSigned, NODE_ENV: 'development' }),
        /DB_ALLOW_SELF_SIGNED/
    );
    assert.throws(
        () =>
            databaseConfig({
                ...allowSelfSigned,
                NODE_ENV: 'test',
                TEST_DATABASE_URL: railwayProduction.DATABASE_URL
            }),
        /DB_ALLOW_SELF_SIGNED/
    );
});

test('verify-full supports a trusted CA and local test sockets keep TLS disabled by default', () => {
    const ca = rootCertificates[0];
    for (const configuredCA of [ca, ca.replaceAll('\n', '\\n')]) {
        const config = databaseConfig({
            ...railwayProduction,
            DATABASE_URL: railwayProduction.DATABASE_URL.replace('sslmode=require', 'sslmode=verify-full'),
            DB_SSL_CA: configuredCA
        });
        assert.deepEqual(config.dialectOptions.ssl, { rejectUnauthorized: true, ca });
    }
    const local = 'postgresql://user@localhost/roastruth?host=%2Fpostgres-test';
    const development = databaseConfig({ DATABASE_URL: local });
    const isolated = databaseConfig({
        NODE_ENV: 'test',
        TEST_DATABASE_URL: local,
        DATABASE_URL: railwayProduction.DATABASE_URL
    });
    assert.equal(development.host, '/postgres-test');
    assert.equal(development.dialectOptions.ssl, false);
    assert.deepEqual(isolated, development);
});

test('Sequelize CLI reads the same production TLS settings as the API', async () => {
    const checkConfig = `
        const assert = require('node:assert/strict');
        require('dotenv').config = () => {};
        const { seederStorage, ...cli } = require('./config/cli');
        assert.equal(seederStorage, 'sequelize');
        assert.deepEqual(cli, require('./config/database')(process.env));
        assert.deepEqual(cli.dialectOptions.ssl, { rejectUnauthorized: false });
    `;
    await exec(process.execPath, ['-e', checkConfig], {
        cwd: root,
        env: { ...railwayProduction, DB_ALLOW_SELF_SIGNED: 'true' }
    });
});

test('PostgreSQL foundation on a new private cluster', { timeout: 180000 }, async t => {
    const directory = await fs.mkdtemp(path.join(root, '.postgres-test-'));
    const data = path.join(directory, 'data');
    const socket = path.join(directory, 'socket');
    const role = 'roastruth_test';
    const secret = randomBytes(32);
    const env = {
        ROASTRUTH_AVATAR_DIRECTORY: path.join(directory, 'avatars'),
        ROASTRUTH_COVER_DIRECTORY: path.join(directory, 'covers'),
        PATH: process.env.PATH,
        LC_ALL: 'C',
        NODE_ENV: 'test',
        JWT_SECRET: secret.toString('base64url')
    };
    const run = (command, args) => exec(command, args, { cwd: root, env, timeout: 60000 });
    const hotfixMigration = '20261202000100-plain-message-links.js';
    const cli = (...args) =>
        run(process.execPath, [
            require.resolve('sequelize-cli/lib/sequelize'),
            ...args,
            ...(args.length === 1 && args[0] === 'db:migrate' ? ['--to', hotfixMigration] : [])
        ]);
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
            // A non-UTC server zone proves API timestamps do not depend on the database setting.
            "timezone = 'Africa/Cairo'",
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
    const { User, Message, RefreshSession, Reply } = defineModels(db);

    await t.test('startup requires a migration, and migration up and seed are repeatable', async () => {
        await assert.rejects(connectToDB(env), { name: 'SequelizeDatabaseError' });
        await cli('db:migrate', '--to', '20261127000100-create-messaging-foundation.js');
        await cli('db:seed:all');
        await assert.rejects(connectToDB(env), /Required migrations are pending/);
        await cli('db:migrate', '--to', '20261127000500-add-message-moderation.js');
        await db.query("INSERT INTO users (username) VALUES ('Collision A'), ('collision a')");
        await assert.rejects(cli('db:migrate'), /Case-insensitive username collision/);
        const [[collisionRows]] = await db.query(
            "SELECT count(*)::integer AS count FROM users WHERE lower(username) = 'collision a'"
        );
        assert.equal(collisionRows.count, 2);
        await db.query("DELETE FROM users WHERE lower(username) = 'collision a'");
        await cli('db:migrate', '--to', '20261129000300-notifications.js');
        await assert.rejects(connectToDB(env), /Required migrations are pending/);
        const legacyFamily = randomUUID();
        const expiredFamily = randomUUID();
        await db.query(
            `
            INSERT INTO refresh_sessions (family_id,user_id,token_hash,created_at,expires_at,revoked_at)
            SELECT $1::uuid,id,$3::bytea,now()-interval '12 days',now()+interval '18 days',now()-interval '3 days' FROM users
            UNION ALL SELECT $1::uuid,id,$4::bytea,now()-interval '3 days',now()+interval '18 days',NULL FROM users
            UNION ALL SELECT $2::uuid,id,$5::bytea,now()-interval '35 days',now()-interval '5 days',NULL FROM users
        `,
            { bind: [legacyFamily, expiredFamily, randomBytes(32), randomBytes(32), randomBytes(32)] }
        );
        await cli('db:migrate', '--to', '20261129000350-auth-hotfix.js');
        await assert.rejects(connectToDB(env), /Required migrations are pending/);
        await cli('db:migrate');
        const [legacyRows] = await db.query(
            `
            SELECT bool_and(extract(epoch FROM expires_at - started_at) = 60 * 86400) AS live_backfill,
                (SELECT expires_at < now() FROM refresh_sessions WHERE family_id = $2) AS ended_still_expired
            FROM refresh_sessions WHERE family_id = $1
        `,
            { bind: [legacyFamily, expiredFamily] }
        );
        assert.deepEqual(legacyRows[0], { live_backfill: true, ended_still_expired: true });
        await db.query('DELETE FROM refresh_sessions WHERE family_id IN ($1,$2)', {
            bind: [legacyFamily, expiredFamily]
        });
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
            await assert.rejects(cli('db:migrate:undo:all'), /Foundation rollback requires empty tables/);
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
    const password = 'A long test password 7!';
    await t.test(
        'registration, login and public submission preserve privacy and recipient isolation',
        async () => {
            running = await startServer({ ...env, HOST: '127.0.0.1', PORT: '0' });
            const base = `http://127.0.0.1:${running.server.address().port}`;
            request = (
                route,
                { method = 'GET', body, cookies = '', contentType, agent, headers = {} } = {}
            ) =>
                fetch(`http://127.0.0.1:${running.server.address().port}` + route, {
                    method,
                    headers: {
                        ...headers,
                        'X-Roastruth-Request': '1',
                        cookie: cookies,
                        ...(agent && { 'User-Agent': agent }),
                        ...(body !== undefined && { 'Content-Type': contentType || 'application/json' })
                    },
                    body: contentType ? body : JSON.stringify(body)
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
            const registration = {
                username: 'Member',
                email: 'MEMBER@example.test',
                password,
                confirmPassword: password
            };
            const registrations = await Promise.all([
                post('/api/auth/register', registration),
                post('/api/auth/register', registration)
            ]);
            assert.deepEqual(registrations.map(r => r.status).sort(), [201, 409]);
            const created = registrations.find(r => r.status === 201);
            const cookies = created.headers
                .getSetCookie()
                .map(item => item.split(';')[0])
                .join('; ');
            assert.equal((await request('/api/me/profile', { cookies })).status, 200);
            assert.equal(await User.count({ where: { email: 'member@example.test' } }), 0);
            assert.equal(await User.count({ where: { pendingEmail: 'member@example.test' } }), 1);
            for (const username of ['اسم_قديم', 'Bad Name', ' Name', 'Name ', 'Name-7', 'Name😀']) {
                const check = await request('/api/auth/username?username=' + encodeURIComponent(username));
                assert.equal((await check.json()).status, 'invalid');
            }

            assert.equal(
                (await post('/api/auth/register', { ...registration, username: 'اسم_قديم' })).status,
                400
            );
            const legacyPassword = 'old simple password';
            const legacy = await User.create({
                username: 'Legacy Café',
                email: 'legacy-username@example.test',
                passwordHash: await bcrypt.hash(legacyPassword, 4),
                profilePublic: true
            });
            const legacyLogin = await backend.auth.login({
                identifier: 'Legacy Café',
                password: legacyPassword
            });
            assert.equal(legacyLogin.profile.id, legacy.id);
            const oldLink = await request('/api/addresses/' + encodeURIComponent(legacy.username));
            assert.equal(oldLink.status, 200);

            assert.equal(
                (
                    await post('/api/auth/register', {
                        ...registration,
                        username: 'member',
                        email: 'new-member@example.test'
                    })
                ).status,
                409
            );
            assert.equal(
                (await post('/api/auth/register', { ...registration, username: 'admin' })).status,
                400
            );
            assert.equal(
                (
                    await post('/api/auth/register', {
                        ...registration,
                        username: 'MismatchUser',
                        confirmPassword: 'another password'
                    })
                ).status,
                400
            );
            const unavailable = await (await request('/api/auth/username?username=member')).json();
            assert.equal(unavailable.status, 'unavailable');
            assert.ok(unavailable.suggestions.length > 0);
            for (const name of unavailable.suggestions)
                assert.equal(
                    (await (await request('/api/auth/username?username=' + encodeURIComponent(name))).json())
                        .status,
                    'available'
                );
            assert.equal(
                (await (await request('/api/auth/username?username=admin')).json()).status,
                'unavailable'
            );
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
            assert.equal((await request('/api/auth/logout', { method: 'POST', cookies })).status, 204);
            member = await login({ username: 'Member' });
            assert.equal(member.link, '/Member');
            const publicId = member.publicLinkId;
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
            assert.equal(await backend.messaging.deliverMessage(randomUUID(), content), 'missing');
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
        assert.equal((await refresh(member.cookies)).status, 204);
        assert.equal((await refresh(member.cookies.match(/rt_refresh=[^;]+/)[0])).status, 401);
        assert.equal((await inbox(newCookies)).status, 401);
        assert.equal((await refresh(newCookies)).status, 401);

        const parallel = await login({ username: 'Member' });
        const results = await Promise.all([refresh(parallel.cookies), refresh(parallel.cookies)]);
        assert.deepEqual(results.map(r => r.status).sort(), [204, 204]);
        const field = (r, name) => r.headers.getSetCookie().find(cookie => cookie.startsWith(name + '='));
        assert.ok(field(results[0], 'rt_refresh') === field(results[1], 'rt_refresh'));
        const rotatedAgain = results
            .find(r => r.status === 204)
            .headers.getSetCookie()
            .map(item => item.split(';')[0])
            .join('; ');
        // A lost response remains recoverable even beyond the race window and after a restart.
        const originalCookies = parallel.cookies;
        const oldToken = originalCookies.match(/rt_refresh=([^;]+)/)[1];
        const oldHash = createHash('sha256').update(oldToken).digest();
        await RefreshSession.update(
            { revokedAt: new Date(Date.now() - 120_000), createdAt: new Date(Date.now() - 180_000) },
            { where: { tokenHash: oldHash } }
        );
        const secondProcess = await startServer({ ...env, HOST: '127.0.0.1', PORT: '0' });
        try {
            const recovered = await fetch(
                `http://127.0.0.1:${secondProcess.server.address().port}/api/auth/refresh`,
                {
                    method: 'POST',
                    headers: { cookie: originalCookies, 'X-Roastruth-Request': '1' }
                }
            );
            assert.equal(recovered.status, 204);
            assert.ok(field(recovered, 'rt_refresh') === field(results[0], 'rt_refresh'));
        } finally {
            await secondProcess.stop();
        }
        assert.equal((await inbox(rotatedAgain)).status, 200);
        const activeToken = rotatedAgain.match(/rt_refresh=([^;]+)/)[1];
        await RefreshSession.update(
            { acknowledgedAt: new Date(Date.now() - 120_000) },
            {
                where: { tokenHash: createHash('sha256').update(activeToken).digest() }
            }
        );
        assert.equal((await refresh(originalCookies)).status, 401);
        assert.equal((await inbox(rotatedAgain)).status, 401);

        const expiring = await login({ username: 'Member' });
        const cookie = expiring.cookies.match(/rt_access=([^;]+)/)[1];
        const claims = jwt.decode(cookie);
        assert.equal(claims.exp - claims.iat, 900);
        const { sessions } = await (
            await request('/api/auth/sessions', { cookies: expiring.cookies })
        ).json();
        const current = sessions.find(session => session.current);
        assert.equal(Date.parse(current.expiresAt) - Date.parse(current.createdAt), 60 * 86400_000);
        const refreshResponse = await refresh(expiring.cookies);
        assert.equal(refreshResponse.status, 204);
        assert.equal(
            new Date(/Expires=([^;]+)/.exec(field(refreshResponse, 'rt_refresh'))[1]).toUTCString(),
            new Date(current.expiresAt).toUTCString()
        );
        const latestToken = field(refreshResponse, 'rt_refresh').match(/rt_refresh=([^;]+)/)[1];
        const latestHash = createHash('sha256').update(latestToken).digest();
        const expired = new Date(Date.now() - 60000);
        const earlier = new Date(Date.now() - 120000);
        assert.equal(
            (
                await RefreshSession.update(
                    { createdAt: earlier, expiresAt: expired },
                    { where: { tokenHash: latestHash } }
                )
            )[0],
            1
        );
        assert.equal(
            (
                await refresh(
                    refreshResponse.headers
                        .getSetCookie()
                        .map(item => item.split(';')[0])
                        .join('; ')
                )
            ).status,
            401
        );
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

    await t.test(
        'device sessions are owned by the user and support individual and other-device revocation',
        async () => {
            await running.stop();
            running = await startServer({ ...env, HOST: '127.0.0.1', PORT: '0' });
            const desktop = await login({ identifier: 'MEMBER' });
            const phoneResponse = await request('/api/auth/login', {
                method: 'POST',
                body: { identifier: 'member', password },
                agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1'
            });
            assert.equal(phoneResponse.status, 200);
            const phone = phoneResponse.headers
                .getSetCookie()
                .map(item => item.split(';')[0])
                .join('; ');
            const list = '/api/auth/sessions';
            const sessions = (await (await request(list, { cookies: desktop.cookies })).json()).sessions;
            assert.equal(sessions.length, 2);
            assert.deepEqual(sessions.find(s => !s.current).device, {
                type: 'phone',
                browser: 'Safari',
                os: 'iOS'
            });
            const other = sessions.find(s => !s.current).id;
            assert.equal((await request(list + '/' + other, { method: 'DELETE' })).status, 401);
            const strangerResponse = await request('/api/auth/register', {
                method: 'POST',
                body: {
                    username: 'SessionOwnerCheck',
                    email: 'session-owner-check@example.test',
                    password,
                    confirmPassword: password
                }
            });
            assert.equal(strangerResponse.status, 201);
            const stranger = strangerResponse.headers
                .getSetCookie()
                .map(item => item.split(';')[0])
                .join('; ');
            assert.equal(
                (await request(list + '/' + other, { method: 'DELETE', cookies: stranger })).status,
                404
            );
            assert.equal(
                (await request(list + '/' + other, { method: 'DELETE', cookies: desktop.cookies })).status,
                204
            );
            assert.equal((await request(list, { cookies: phone })).status, 401);
            const tablet = await login({ username: 'Member' });
            assert.equal(
                (await request(list + '/others', { method: 'DELETE', cookies: desktop.cookies })).status,
                204
            );
            assert.equal((await request(list, { cookies: tablet.cookies })).status, 401);
            assert.equal((await request(list, { cookies: desktop.cookies })).status, 200);
        }
    );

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
        assert.equal(await backend.messaging.deliverMessage(legacy.publicLinkId, singleEmoji), 'sent');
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
                body: {
                    username: 'Second_Account',
                    email: 'second@example.test',
                    password,
                    confirmPassword: password
                }
            });
            assert.equal(otherRegistration.status, 201);
            const other = await login({ username: 'Second_Account' });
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
                    'canBlock',
                    'content',
                    'createdAt',
                    'id',
                    'publicationRestricted',
                    'readAt',
                    'reply'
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

    await t.test('profile privacy, reception toggle and message link changes apply immediately', async () => {
        const account = await login({ username: 'Member' });
        const original = account.publicLinkId;
        const privatePath = '/api/me/profile';
        const publicPath = '/api/users/';
        const send = id =>
            request('/api/messages/' + id, {
                method: 'POST',
                body: { content: 'New message' }
            });
        assert.equal((await request(publicPath + original)).status, 404);
        assert.equal((await request('/api/users/by-name/member')).status, 404);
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
            publicHandle: 'Member',
            displayName: 'Member display',
            bio: 'Brief profile',
            receiveMessages: false,
            avatarKey: null,
            coverKey: null,
            coverPreset: null,
            facebookUrl: null,
            xUrl: null,
            instagramUrl: null,
            snapchatUrl: null,
            websiteUrl: null
        });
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
        assert.equal((await send(original)).status, 201);
        const setLink = ending =>
            request(privatePath + '/message-link', {
                method: 'PATCH',
                cookies: account.cookies,
                body: { ending }
            });
        for (const ending of ['ab', 'Two--dashes', 'with space', 'x'.repeat(25)])
            assert.equal((await setLink(ending)).status, 400, ending);
        const custom = await setLink('Close-Friends');
        assert.equal(custom.status, 200);
        const { link, profile } = await custom.json();
        assert.deepEqual([link.handle, link.plain, link.kind], ['Member~close-friends', 'Member', 'custom']);
        assert.equal(profile.publicHandle, 'Member~close-friends');
        // The profile keeps its address but neither shows the custom link nor offers sending.
        assert.equal(profile.publicLinkId, original);
        const hidden = (await (await request(publicPath + original)).json()).profile;
        assert.deepEqual([hidden.publicHandle, hidden.receiveMessages], [null, false]);
        assert.equal((await send(original)).status, 404);
        assert.equal((await request(publicPath + original + '/address')).status, 404);
        // The short profile link names the profile, never the custom message link.
        assert.deepEqual(await (await request('/api/users/by-name/MEMBER')).json(), {
            publicLinkId: original,
            username: 'Member'
        });
        const plain = await setLink(null);
        assert.equal((await plain.json()).link.kind, 'plain');
        assert.equal((await send(original)).status, 201);
        assert.deepEqual(await (await request(publicPath + original + '/address')).json(), {
            publicHandle: 'Member'
        });
    });

    await t.test('the plain link migration moves only random links and rolls back exactly', async () => {
        const migration = '20261202000100-plain-message-links.js';
        const { usernames, messaging } = backend;
        const one = (sql, bind) => db.query(sql, { bind, type: 'SELECT', plain: true });
        const rows = (sql, bind) => db.query(sql, { bind, type: 'SELECT' });
        const resolved = async handle => (await messaging.resolveAddress(handle))?.publicHandle ?? null;
        const handle = async user => (await usernames.messageLink(user.id)).handle;
        // How "Replace link" used to work: a new link id, and the address trigger added random characters.
        const randomLink = async id =>
            (
                await one(
                    'UPDATE users SET public_link_id = gen_random_uuid()::text WHERE id = $1 RETURNING public_handle',
                    [id]
                )
            ).public_handle;

        await cli('db:migrate:undo', '--name', migration);
        const legacy = await User.create({ username: 'MoveLegacy' });
        const renamed = await User.create({ username: 'MoveOldName' });
        assert.equal((await usernames.change(renamed.id, 'MoveNewName')).status, 'ok');
        const reserved = await User.create({ username: 'support' });
        const custom = await User.create({ username: 'MoveCustom' });
        await usernames.setLink(custom.id, 'friends');
        const plain = await User.create({ username: 'MovePlain' });
        const gone = await User.create({ username: 'MoveGone' });
        const old = {};
        for (const [name, user] of Object.entries({ legacy, renamed, reserved, gone }))
            old[name] = await randomLink(user.id);
        assert.match(old.reserved, /^u-[0-9a-f]{12}~[0-9a-f]{8}$/);
        await gone.destroy();
        await db.query('INSERT INTO sender_blocks (owner_id, sender_key) VALUES ($1, $2)', {
            bind: [legacy.id, randomBytes(32)]
        });
        const ids = [legacy, renamed, reserved, custom, plain].map(user => user.id);
        const snapshot = async () => ({
            addresses: await rows(
                `SELECT key, owner_id, generation FROM public_addresses
                 WHERE owner_id = ANY($1) OR key = address_key($2) ORDER BY key`,
                [ids, old.gone]
            ),
            links: await rows('SELECT id, public_handle FROM users WHERE id = ANY($1) ORDER BY id', [ids])
        });
        const before = await snapshot();

        await cli('db:migrate');
        assert.equal(await handle(legacy), 'MoveLegacy');
        assert.equal(await handle(renamed), 'MoveNewName');
        assert.equal(await handle(reserved), old.reserved.split('~')[0]);
        assert.equal(await handle(custom), 'MoveCustom~friends');
        assert.equal(await handle(plain), 'MovePlain');
        for (const link of [old.legacy, old.renamed, old.reserved]) assert.equal(await resolved(link), null);
        // Earlier usernames redirect to the plain link; the custom link keeps working on its own.
        assert.equal(await resolved('moveoldname'), 'MoveNewName');
        assert.equal(await resolved('MoveCustom~FRIENDS'), 'MoveCustom~friends');
        assert.equal(await resolved('MoveCustom'), null);
        // A deleted account's addresses stay reserved and unused.
        assert.deepEqual(
            await one('SELECT owner_id FROM public_addresses WHERE key = address_key($1)', [old.gone]),
            {
                owner_id: null
            }
        );
        assert.equal(await resolved(old.gone), null);
        await assert.rejects(User.create({ username: 'MoveGone' }), {
            name: 'SequelizeUniqueConstraintError'
        });
        const blocks = await one('SELECT count(*)::int AS n FROM sender_blocks WHERE owner_id = $1', [
            legacy.id
        ]);
        assert.equal(blocks.n, 1);
        const moved = await rows(
            'SELECT user_id FROM legacy_link_moves WHERE user_id = ANY($1) ORDER BY user_id',
            [ids]
        );
        assert.deepEqual(
            moved.map(row => row.user_id),
            [legacy.id, renamed.id, reserved.id].sort()
        );

        // Rolling back restores every link and address exactly; migrating again moves them again.
        await cli('db:migrate:undo', '--name', migration);
        assert.deepEqual(await snapshot(), before);
        await cli('db:migrate');
        assert.equal(await handle(legacy), 'MoveLegacy');
    });

    // Staff need a verified address, a role and an unlocked console.
    async function makeStaff(account, role) {
        await db.query(
            `UPDATE users SET email = coalesce(email, pending_email), pending_email = NULL,
                email_verified_at = coalesce(email_verified_at, now()) WHERE id = $1`,
            { bind: [account.id] }
        );
        await db.query(
            `INSERT INTO admin_roles (user_id, role) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET role = $2`,
            { bind: [account.id, role] }
        );
        await db.query('DELETE FROM admin_factors WHERE user_id = $1', { bind: [account.id] });
        const call = (route, options) => request(route, { ...options, cookies: account.cookies });
        const { cookie } = await enrollStaff(call, password);
        return { cookies: account.cookies + '; ' + cookie };
    }

    await t.test('reporting is recipient-only, duplicate-safe and visible only to moderators', async () => {
        const pendingPath = '/api/admin/reports';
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
        assert.equal((await request(pendingPath, { cookies: secondAccount.cookies })).status, 404);
        assert.equal(
            (
                await request(pendingPath + '/' + randomUUID() + '/decision', {
                    method: 'POST',
                    cookies: secondAccount.cookies,
                    body: { decision: 'reviewed' }
                })
            ).status,
            404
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
            404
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

        const asModerator = await makeStaff(secondAccount, 'moderator');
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
        assert.deepEqual(Object.keys(firstPage.reports[0]).sort(), [
            'assignee',
            'category',
            'createdAt',
            'id',
            'notes',
            'status',
            'target'
        ]);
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
        for (const hidden of ['reporterId', 'owner', 'ownerId', 'senderKey', 'sender_key'])
            assert.equal(snapshot[hidden] ?? null, null, hidden);
        assert.equal((await request(pendingPath + '/' + privateOnly.id, asModerator)).status, 404);
        const decide = decision =>
            request(itemPath + '/decision', { ...asModerator, method: 'POST', body: { decision } });
        const outcomes = await Promise.all([decide('reviewed'), decide('dismissed')]);
        assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 409]);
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
        await db.query('DELETE FROM admin_roles WHERE user_id = $1', { bind: [secondAccount.id] });
        assert.equal((await request(itemPath, asModerator)).status, 404);
        await assert.rejects(
            cli('db:migrate:undo', '--name', '20261127000500-add-message-moderation.js'),
            /Moderation rollback requires empty tables/
        );
    });

    const me = '/api/me/profile';
    const inbox = '/api/me/messages';
    const as = (user, route, method = 'GET', body) =>
        request(route, { cookies: user?.cookies, method, body });

    await t.test('replies use owner-scoped atomic CRUD, preferences and server pagination', async () => {
        const owner = ownerAccount;
        const other = secondAccount;
        const { profile } = await (await as(owner, me)).json();
        const link = profile.publicLinkId;
        assert.equal(profile.defaultReplyVisibility, 'private');
        assert.equal((await (await as(other, me)).json()).profile.defaultReplyVisibility, 'private');
        const messages = await Message.bulkCreate(
            ['سؤال مختلط 📝', 'Next public question', 'Another one', 'Unanswered'].map(content => ({
                recipientId: owner.id,
                content
            }))
        );
        await assert.rejects(
            Reply.create({ messageId: messages[0].id, ownerId: other.id, content: 'Cross-account content' }),
            { name: 'SequelizeForeignKeyConstraintError' }
        );
        const [first, second, third, unanswered] = messages.map(message => `${inbox}/${message.id}`);
        const answer = 'الإجابة بالعربية\nEnglish 😀';
        const action = (who, path, method, body) => as(who, path + '/reply', method, body);
        for (const [method, body] of [
            ['POST', { content: answer }],
            ['GET'],
            ['PATCH', { visibility: 'public' }],
            ['DELETE']
        ]) {
            assert.equal((await action(other, first, method, body)).status, 404);
        }
        assert.equal((await action(null, first, 'POST', { content: answer })).status, 401);
        assert.equal((await action(owner, first, 'POST', { content: 'a'.repeat(2001) })).status, 400);
        const concurrent = await Promise.all([
            action(owner, first, 'POST', { content: answer }),
            action(owner, first, 'POST', { content: answer })
        ]);
        assert.deepEqual(concurrent.map(response => response.status).sort(), [201, 409]);
        const { reply: stored } = await concurrent.find(response => response.status === 201).json();
        assert.equal(stored.visibility, 'private');
        assert.equal(stored.publicReplyId, null);
        assert.equal(stored.publishedAt, null);
        assert.match(stored.createdAt, utcInstant);
        assert.equal(stored.content, answer);
        const [[record]] = await db.query('SELECT public_reply_id FROM replies WHERE message_id = $1', {
            bind: [messages[0].id]
        });
        const firstPublic = '/api/replies/' + record.public_reply_id;
        assert.equal((await request(firstPublic)).status, 404);
        assert.equal((await action(owner, first, 'GET')).status, 200);
        assert.equal((await as(owner, me, 'PATCH', { defaultReplyVisibility: 'public' })).status, 200);
        assert.equal((await (await action(owner, first, 'GET')).json()).reply.visibility, 'private');
        const created = await action(owner, second, 'POST', { content: 'Default public' });
        assert.equal(created.status, 201);
        const { reply: publicAnswer } = await created.json();
        assert.equal(publicAnswer.visibility, 'public');
        assert.match(publicAnswer.publishedAt, utcInstant);
        assert.equal(
            (await action(owner, third, 'POST', { content: 'Explicit private', visibility: 'private' }))
                .status,
            201
        );
        const edit = await action(owner, third, 'PATCH', { content: 'Edited', visibility: 'public' });
        assert.equal(edit.status, 200);
        const { reply: edited } = await edit.json();
        assert.equal(edited.content, 'Edited');
        assert.ok(+new Date(edited.updatedAt) >= +new Date(edited.createdAt));
        for (const value of [edited.createdAt, edited.updatedAt, edited.publishedAt])
            assert.match(value, utcInstant);
        assert.equal((await action(owner, first, 'PATCH', { visibility: 'public' })).status, 200);
        const publicResponse = await request(firstPublic);
        assert.equal(publicResponse.status, 200);
        assert.match(publicResponse.headers.get('cache-control'), /no-store/);
        const publicData = await publicResponse.text();
        assert.ok(!publicData.includes(messages[0].id) && !publicData.includes(owner.id));
        assert.equal(JSON.parse(publicData).reply.question, messages[0].content);
        assert.match(JSON.parse(publicData).reply.publishedAt, utcInstant);
        assert.equal(JSON.parse(publicData).reply.answer, answer);
        const feed = '/api/replies/profile/' + link;
        const ids = new Set();
        let cursor;
        do {
            const page = await request(feed + '?limit=1' + (cursor ? '&cursor=' + cursor : ''));
            assert.equal(page.status, 200);
            const payload = await page.json();
            assert.equal(payload.replies.length, 1);
            assert.match(payload.replies[0].publishedAt, utcInstant);
            assert.ok(!ids.has(payload.replies[0].publicReplyId));
            ids.add(payload.replies[0].publicReplyId);
            cursor = payload.nextCursor;
        } while (cursor && ids.size < 4);
        assert.equal(ids.size, 3);
        assert.equal(cursor, null);
        assert.equal((await request(feed + '?cursor=malformed')).status, 400);

        assert.equal((await as(owner, first, 'PATCH', { archived: true })).status, 200);
        assert.equal((await request(firstPublic)).status, 200);
        const archive = await (await as(owner, inbox + '?folder=archive&reply=published')).json();
        assert.deepEqual(
            archive.messages.map(row => row.id),
            [messages[0].id]
        );
        for (const value of [
            archive.messages[0].createdAt,
            archive.messages[0].reply.createdAt,
            archive.messages[0].reply.publishedAt
        ])
            assert.match(value, utcInstant);
        const privatePage = await (await as(owner, inbox + '?reply=private')).json();
        assert.deepEqual(privatePage.messages, []);
        const unreplied = await (await as(owner, inbox + '?reply=unreplied')).json();
        assert.ok(unreplied.messages.some(row => row.id === messages[3].id));
        assert.equal((await action(owner, unanswered, 'GET')).status, 404);

        assert.equal((await as(owner, me, 'PATCH', { profilePublic: false })).status, 200);
        assert.equal((await request(firstPublic)).status, 404);
        assert.equal((await request(feed)).status, 404);
        assert.equal((await (await action(owner, first, 'GET')).json()).reply.visibility, 'public');
        assert.equal((await as(owner, me, 'PATCH', { profilePublic: true })).status, 200);
        assert.equal((await request(firstPublic)).status, 200);
        assert.equal((await action(owner, first, 'PATCH', { visibility: 'private' })).status, 200);
        assert.equal((await request(firstPublic)).status, 404);
        assert.equal((await action(owner, first, 'PATCH', { visibility: 'public' })).status, 200);
        assert.equal((await request(firstPublic)).status, 200);

        const deletion = await Promise.all([
            action(owner, second, 'PATCH', { visibility: 'public' }),
            as(owner, second, 'DELETE')
        ]);
        assert.ok([200, 404].includes(deletion[0].status));
        assert.equal(deletion[1].status, 204);
        assert.equal((await request('/api/replies/' + publicAnswer.publicReplyId)).status, 404);
        assert.equal((await action(owner, third, 'DELETE')).status, 204);
        assert.ok(await Message.findByPk(messages[2].id));
        assert.equal((await request('/api/replies/' + edited.publicReplyId)).status, 404);
    });

    await t.test(
        'public moderation snapshots survive deletion and restrictions resist republishing',
        async () => {
            const target = await Message.create({
                recipientId: ownerAccount.id,
                content: 'Public reported question'
            });
            const messagePath = `${inbox}/${target.id}`;
            const replyPath = messagePath + '/reply';
            const { reply } = await (
                await as(ownerAccount, replyPath, 'POST', {
                    content: 'Public evidence',
                    visibility: 'public'
                })
            ).json();
            const path = '/api/replies/' + reply.publicReplyId;
            assert.equal((await as(null, path + '/report', 'POST', { category: 'privacy' })).status, 401);
            const reports = await Promise.all([
                as(secondAccount, path + '/report', 'POST', {
                    category: 'privacy',
                    description: 'Sensitive information'
                }),
                as(secondAccount, path + '/report', 'POST', { category: 'privacy' })
            ]);
            assert.deepEqual(reports.map(response => response.status).sort(), [201, 409]);
            const { report } = await reports.find(response => response.status === 201).json();
            const reviewPath = '/api/admin/reports/' + report.id;
            assert.equal((await as(secondAccount, reviewPath)).status, 404);
            const moderator = await makeStaff(secondAccount, 'moderator');
            const decision = await as(moderator, reviewPath + '/decision', 'POST', {
                decision: 'restricted'
            });
            assert.equal(decision.status, 200);
            assert.equal((await request(path)).status, 404);
            assert.equal((await as(ownerAccount, replyPath, 'PATCH', { visibility: 'public' })).status, 409);
            assert.equal((await as(ownerAccount, replyPath, 'DELETE')).status, 204);
            assert.equal(
                (await as(ownerAccount, replyPath, 'POST', { content: 'New', visibility: 'public' })).status,
                409
            );
            assert.equal((await as(ownerAccount, messagePath, 'DELETE')).status, 204);
            const { report: snapshot } = await (await as(moderator, reviewPath)).json();
            assert.equal(snapshot.target, 'publicReply');
            assert.equal(snapshot.content, 'Public reported question');
            assert.equal(snapshot.replySnapshot, 'Public evidence');
            assert.equal(snapshot.status, 'reviewed');
            const [[audit]] = await db.query('SELECT decision FROM moderation_events WHERE report_id = $1', {
                bind: [report.id]
            });
            assert.equal(audit.decision, 'restricted');
            await db.query('DELETE FROM admin_roles WHERE user_id = $1', { bind: [secondAccount.id] });
        }
    );

    await t.test(
        'profile links, case-insensitive username uniqueness, cooldown and stable link ownership',
        async () => {
            const profileResponse = await as(ownerAccount, me, 'PATCH', {
                displayName: 'اسم العرض 😀',
                bio: 'سيرة مختصرة',
                facebookUrl: 'https://m.facebook.com/profile.php?id=42',
                xUrl: 'https://x.com/roast_test',
                instagramUrl: 'https://www.instagram.com/roast.test/',
                snapchatUrl: 'https://www.snapchat.com/add/roasttest',
                websiteUrl: 'https://example.test/about'
            });
            assert.equal(profileResponse.status, 200);
            const { profile } = await profileResponse.json();
            for (const body of [
                { xUrl: 'https://x.com.example.test/roast_test' },
                { instagramUrl: 'https://www.instagram.com/accounts/login?next=https://example.test' },
                { facebookUrl: 'https://www.facebook.com/l.php?u=https://example.test' },
                { websiteUrl: 'javascript:alert(1)' },
                { websiteUrl: 'https://secret@example.test/path' },
                { websiteUrl: 'https://@example.test/' },
                { websiteUrl: 'data:image/png;base64,eA==' },
                { bio: 'a'.repeat(161) }
            ])
                assert.equal((await as(ownerAccount, me, 'PATCH', body)).status, 400);
            assert.equal((await as(ownerAccount, me, 'PATCH', { xUrl: '' })).status, 200);
            const { profile: publicProfile } = await (
                await request('/api/users/' + profile.publicLinkId)
            ).json();
            assert.equal(publicProfile.displayName, 'اسم العرض 😀');
            assert.equal(publicProfile.xUrl, null);
            assert.ok(
                !Object.hasOwn(publicProfile, 'email') &&
                    !Object.hasOwn(publicProfile, 'defaultReplyVisibility')
            );

            const usernamePath = me + '/username';
            const availability = async value =>
                as(ownerAccount, usernamePath + '?username=' + encodeURIComponent(value));
            assert.equal((await availability(' ＡＤＭＩＮ ')).status, 400);
            assert.equal(
                (await as(ownerAccount, usernamePath, 'PATCH', { username: 'Support' })).status,
                400
            );
            assert.equal((await (await availability('second_account')).json()).available, false);
            assert.equal((await (await availability('Case_Fold')).json()).available, true);
            const changes = await Promise.all([
                as(ownerAccount, usernamePath, 'PATCH', { username: 'Case_Fold' }),
                as(secondAccount, usernamePath, 'PATCH', { username: 'CASE_FOLD' })
            ]);
            assert.deepEqual(changes.map(response => response.status).sort(), [200, 409]);
            const winner = changes[0].status === 200 ? ownerAccount : secondAccount;
            const winnerResponse = changes.find(response => response.status === 200);
            const { profile: renamed } = await winnerResponse.json();
            assert.ok(renamed.usernameChangeAvailableAt);
            const cooldown = await as(winner, usernamePath, 'PATCH', { username: 'Another_handle' });
            assert.equal(cooldown.status, 409);
            assert.ok((await cooldown.json()).nextEligibleAt);
            assert.equal(
                (await (await as(ownerAccount, me)).json()).profile.publicLinkId,
                profile.publicLinkId
            );
            assert.equal((await as(winner, inbox)).status, 200);
            const reauth = await backend.auth.login({ username: 'case_fold', password });
            assert.equal(reauth.profile.id, winner.id);
            assert.equal(await backend.auth.login({ username: winner.username, password }), null);
        }
    );

    await t.test(
        'avatar bytes are verified, resized, replaced, removed and guarded by visibility',
        async () => {
            const actor = ownerAccount;
            const upload = (body, contentType, user = actor) =>
                request(me + '/avatar', { cookies: user?.cookies, method: 'POST', body, contentType });
            const jpeg = await sharp({
                create: { width: 40, height: 60, channels: 3, background: '#2563eb' }
            })
                .jpeg()
                .withMetadata({ orientation: 6 })
                .toBuffer();
            assert.equal((await upload(jpeg, 'image/jpeg', {})).status, 401);
            assert.equal((await upload(Buffer.from('<svg/>'), 'image/svg+xml')).status, 415);
            assert.equal((await upload(Buffer.from('<svg/>'), 'image/png')).status, 400);
            assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1), 'image/jpeg')).status, 413);
            const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: 'blue' } })
                .png()
                .toBuffer();
            assert.equal((await upload(wide, 'image/png')).status, 400);

            const first = await upload(jpeg, 'image/jpeg');
            assert.equal(first.status, 200);
            const { profile } = await first.json();
            const privatePath = me + '/avatar/' + profile.avatarKey;
            const publicPath = '/api/users/' + profile.publicLinkId + '/avatar/' + profile.avatarKey;
            assert.equal((await request(privatePath)).status, 401);
            assert.equal((await as(secondAccount, privatePath)).status, 404);
            const response = await as(actor, privatePath);
            assert.equal(response.headers.get('content-type'), 'image/webp');
            const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
            assert.deepEqual([metadata.width, metadata.height], [512, 512]);
            assert.equal(metadata.exif, undefined);
            const shown = await request(publicPath);
            assert.equal(shown.status, 200);
            // The browser keeps the image privately and revalidates it; the key never changes its bytes.
            assert.equal(shown.headers.get('cache-control'), 'private, no-cache');
            // As a browser revalidates its copy (fetch would add no-cache to a manual If-None-Match).
            const cached = {
                headers: { 'If-None-Match': shown.headers.get('etag'), 'Cache-Control': 'max-age=0' }
            };
            assert.equal(shown.headers.get('etag'), '"' + profile.avatarKey + '"');
            assert.equal((await request(publicPath, cached)).status, 304);
            assert.equal((await as(actor, me, 'PATCH', { profilePublic: false })).status, 200);
            assert.equal((await request(publicPath)).status, 404);
            // A hidden profile is never served from a cached copy.
            assert.equal((await request(publicPath, cached)).status, 404);
            assert.equal((await as(actor, privatePath)).status, 200);
            const second = await upload(jpeg, 'image/jpeg');
            assert.equal(second.status, 200);
            const { profile: replaced } = await second.json();
            assert.notEqual(replaced.avatarKey, profile.avatarKey);
            assert.equal((await as(actor, privatePath)).status, 404);
            await assert.rejects(
                fs.access(
                    path.join(
                        env.ROASTRUTH_AVATAR_DIRECTORY,
                        'roastruth-avatar-' + profile.avatarKey + '.webp'
                    )
                ),
                { code: 'ENOENT' }
            );
            assert.equal((await as(null, me + '/avatar', 'DELETE')).status, 401);
            assert.equal((await as(actor, me + '/avatar', 'DELETE')).status, 200);
            assert.equal((await as(actor, me + '/avatar/' + replaced.avatarKey)).status, 404);
            await assert.rejects(
                fs.access(
                    path.join(
                        env.ROASTRUTH_AVATAR_DIRECTORY,
                        'roastruth-avatar-' + replaced.avatarKey + '.webp'
                    )
                ),
                { code: 'ENOENT' }
            );
        }
    );

    await t.test('covers persist and enforce ownership, decoding limits and public visibility', async () => {
        const owner = ownerAccount;
        const endpoint = me + '/cover';
        const upload = (body, contentType, user = owner) =>
            request(endpoint, { cookies: user?.cookies, method: 'POST', body, contentType });
        const profile = async () => (await (await as(owner, me)).json()).profile;
        assert.equal((await as(null, endpoint, 'PATCH', { preset: 'ocean' })).status, 401);
        assert.equal((await as(owner, endpoint, 'PATCH', { preset: 'missing' })).status, 400);
        assert.equal((await as(owner, endpoint, 'PATCH', { preset: 'forest' })).status, 200);
        assert.equal((await profile()).coverPreset, 'forest');
        assert.equal((await profile()).coverKey, null);

        const bytes = await sharp({ create: { width: 201, height: 300, channels: 3, background: '#155eef' } })
            .jpeg()
            .withMetadata({ orientation: 6 })
            .toBuffer();
        assert.equal((await upload(bytes, 'image/jpeg', {})).status, 401);
        assert.equal((await upload(Buffer.from('not an image'), 'image/png')).status, 400);
        assert.equal((await upload(Buffer.alloc(8 * 1024 * 1024 + 1), 'image/webp')).status, 413);
        assert.equal((await upload(bytes, 'image/jpeg')).status, 200);
        const first = await profile();
        assert.ok(first.coverKey);
        assert.equal(first.coverPreset, null);
        const privatePath = endpoint + '/' + first.coverKey;
        const publicPath = '/api/users/' + first.publicLinkId + '/cover/' + first.coverKey;
        assert.equal((await request(privatePath)).status, 401);
        assert.equal((await as(secondAccount, privatePath)).status, 404);
        assert.equal((await request(publicPath)).status, 404);
        const owned = await as(owner, privatePath);
        assert.equal(owned.headers.get('cache-control'), 'private, no-cache');
        const meta = await sharp(Buffer.from(await owned.arrayBuffer())).metadata();
        assert.deepEqual([meta.format, meta.width, meta.height, meta.exif], ['webp', 1500, 500, undefined]);

        await as(owner, me, 'PATCH', { profilePublic: true });
        assert.equal((await request(publicPath)).status, 200);
        const inspected = (await (await request('/api/users/' + first.publicLinkId)).json()).profile;
        assert.equal(inspected.coverKey, first.coverKey);
        await as(owner, me, 'PATCH', { profilePublic: false });
        assert.equal((await request(publicPath)).status, 404);

        assert.equal((await upload(bytes, 'image/jpeg')).status, 200);
        assert.notEqual((await profile()).coverKey, first.coverKey);
        assert.equal((await as(owner, privatePath)).status, 404);
        const filePath = key => path.join(env.ROASTRUTH_COVER_DIRECTORY, 'roastruth-cover-' + key + '.webp');
        await assert.rejects(fs.access(filePath(first.coverKey)), { code: 'ENOENT' });
        const second = await profile();
        assert.equal((await as(owner, endpoint, 'PATCH', { preset: 'stars' })).status, 200);
        assert.equal((await profile()).coverPreset, 'stars');
        await assert.rejects(fs.access(filePath(second.coverKey)), { code: 'ENOENT' });
        assert.equal((await as(null, endpoint, 'DELETE')).status, 401);
        assert.equal((await as(owner, endpoint, 'DELETE')).status, 200);
        assert.equal((await profile()).coverPreset, null);
        assert.equal((await profile()).coverKey, null);
    });

    await t.test(
        'inbox search matches literal message and reply text and keeps the cursor scoped',
        async () => {
            const owner = ownerAccount;
            const other = secondAccount;
            const match = await Message.create({ recipientId: owner.id, content: 'A 30% Match' });
            const withReply = await Message.create({ recipientId: owner.id, content: 'Unrelated question' });
            await Message.create({ recipientId: other.id, content: 'External 30% Match' });
            await Reply.create({ ownerId: owner.id, messageId: withReply.id, content: '30% MATCH إجابة' });
            const result = await as(owner, inbox + '?search=30%25%20match&limit=1');
            assert.equal(result.status, 200);
            const first = await result.json();
            assert.equal(first.messages.length, 1);
            assert.ok(first.nextCursor);
            const second = await (
                await as(owner, inbox + '?search=30%25%20match&limit=1&cursor=' + first.nextCursor)
            ).json();
            assert.deepEqual(
                new Set([first.messages[0].id, second.messages[0].id]),
                new Set([match.id, withReply.id])
            );
            assert.equal(
                (await as(owner, inbox + '?search=anything&cursor=' + first.nextCursor)).status,
                400
            );
            assert.equal((await as(null, '/api/me/access')).status, 401);
            assert.deepEqual(await (await as(owner, '/api/me/access')).json(), { canModerate: false });
        }
    );

    const objects = new Map();
    const removed = [];
    let failedPut = false;
    let failedDelete = false;
    let failedGet = false;
    const remote = r2Storage(
        { bucket: 'isolated-test' },
        {
            async send(command) {
                const { Key, Body, Prefix, ContinuationToken, IfNoneMatch } = command.input;
                switch (command.constructor.name) {
                    case 'PutObjectCommand':
                        if (failedPut) throw new Error('storage unavailable');
                        if (IfNoneMatch === '*' && objects.has(Key)) {
                            throw Object.assign(new Error(), { name: 'PreconditionFailed' });
                        }
                        objects.set(Key, Body);
                        return {};
                    case 'GetObjectCommand':
                        if (failedGet) throw new Error('storage unavailable');
                        if (!objects.has(Key)) throw Object.assign(new Error(), { name: 'NoSuchKey' });
                        return { Body: { transformToByteArray: async () => objects.get(Key) } };
                    case 'DeleteObjectCommand':
                        if (failedDelete) throw new Error('storage unavailable');
                        removed.push(Key);
                        objects.delete(Key);
                        return {};
                    case 'ListObjectsV2Command': {
                        const keys = [...objects.keys()].filter(key => key.startsWith(Prefix)).sort();
                        const next = keys.find(key => !ContinuationToken || key > ContinuationToken);
                        return next
                            ? {
                                  Contents: [{ Key: next, LastModified: new Date(0) }],
                                  IsTruncated: true,
                                  NextContinuationToken: next
                              }
                            : {};
                    }
                    default:
                        throw new Error('Unexpected storage command.');
                }
            }
        }
    );

    await t.test('R2 media routes enforce privacy and keep the active object on storage failure', async t => {
        const avatars = avatarService(db, { User }, remote.avatar);
        const covers = coverService(db, { User }, remote.cover);
        const server = createApp({ ...backend, avatars, covers }).listen(0, '127.0.0.1');
        await once(server, 'listening');
        t.after(() => new Promise(resolve => server.close(resolve)));
        const owner = ownerAccount;
        const base = `http://127.0.0.1:${server.address().port}`;
        const requestMedia = (route, account, method = 'GET', body, contentType = 'application/json') =>
            fetch(base + route, {
                method,
                headers: {
                    cookie: account?.cookies || '',
                    'X-Roastruth-Request': '1',
                    ...(body && { 'Content-Type': contentType })
                },
                body
            });
        const media = await sharp({ create: { width: 40, height: 40, channels: 3, background: '#660000' } })
            .png()
            .toBuffer();
        const upload = kind => requestMedia(`${me}/${kind}`, owner, 'POST', media, 'image/png');
        const profile = async () => (await (await requestMedia(me, owner)).json()).profile;

        const first = await upload('avatar');
        assert.equal(first.status, 200);
        const { profile: current } = await first.json();
        const { avatarKey, publicLinkId } = current;
        const privatePath = `${me}/avatar/${avatarKey}`;
        const publicPath = `/api/users/${publicLinkId}/avatar/${avatarKey}`;
        assert.equal((await requestMedia(privatePath)).status, 401);
        assert.equal((await requestMedia(privatePath, secondAccount)).status, 404);
        await requestMedia(me, owner, 'PATCH', JSON.stringify({ profilePublic: false }));
        failedGet = true;
        assert.equal((await requestMedia(publicPath)).status, 404);
        assert.equal((await requestMedia(privatePath, secondAccount)).status, 404);
        const failed = await requestMedia(privatePath, owner);
        assert.equal(failed.status, 500);
        assert.deepEqual(await failed.json(), { error: 'Something went wrong.' });
        failedGet = false;

        failedPut = true;
        assert.equal((await upload('avatar')).status, 500);
        failedPut = false;
        assert.equal((await profile()).avatarKey, avatarKey);
        assert.equal((await requestMedia(privatePath, owner)).status, 200);
        await requestMedia(me, owner, 'PATCH', JSON.stringify({ profilePublic: true }));
        const publicResponse = await requestMedia(publicPath);
        assert.equal(publicResponse.status, 200);
        assert.equal(publicResponse.headers.get('content-type'), 'image/webp');
        // Kept privately by the browser and revalidated on every request.
        assert.equal(publicResponse.headers.get('cache-control'), 'private, no-cache');
        assert.equal(publicResponse.headers.get('etag'), '"' + avatarKey + '"');

        const replacements = await Promise.all([upload('avatar'), upload('avatar')]);
        assert.deepEqual(
            replacements.map(response => response.status),
            [200, 200]
        );
        const winner = (await profile()).avatarKey;
        assert.notEqual(winner, avatarKey);
        assert.equal((await requestMedia(publicPath)).status, 404);
        assert.deepEqual([...objects.keys()], [`avatars/${winner}.webp`]);

        assert.equal((await upload('cover')).status, 200);
        const { coverKey } = await profile();
        const publicCover = `/api/users/${publicLinkId}/cover/${coverKey}`;
        assert.equal((await requestMedia(publicCover)).status, 200);
        failedDelete = true;
        assert.equal((await requestMedia(`${me}/cover`, owner, 'DELETE')).status, 200);
        assert.equal((await requestMedia(publicCover)).status, 404);
        assert.equal(objects.has(`covers/${coverKey}.webp`), true);
        failedDelete = false;
        const orphan = randomUUID();
        objects.set(`avatars/${orphan}.webp`, media);
        await Promise.all([avatars.sweep(), avatars.sweep(), covers.sweep()]);
        assert.deepEqual([...objects.keys()], [`avatars/${winner}.webp`]);
        assert.ok(removed.includes(`covers/${coverKey}.webp`));
        assert.ok(removed.includes(`avatars/${orphan}.webp`));
        assert.ok(!removed.includes(`avatars/${winner}.webp`));
        assert.equal((await requestMedia(`${me}/avatar`, owner, 'DELETE')).status, 200);
        assert.equal(objects.size, 0);
    });

    await t.test(
        'media migration copies referenced files only and verifies repeated runs without overwrites',
        async () => {
            const sources = {
                avatar: localAvatars(env.ROASTRUTH_AVATAR_DIRECTORY),
                cover: localAvatars(env.ROASTRUTH_COVER_DIRECTORY, 'cover')
            };
            const avatarKey = randomUUID();
            const coverKey = randomUUID();
            const orphan = randomUUID();
            const avatar = Buffer.from('fixture avatar');
            const cover = Buffer.from('fixture cover');
            await sources.avatar.put(avatarKey, avatar);
            await sources.avatar.put(orphan, avatar);
            await User.update({ avatarKey, coverKey }, { where: { id: ownerAccount.id } });
            const dry = await migrateMedia(db, sources, null, 'dry-run');
            assert.equal(dry.avatar.readable, 1);
            assert.equal(dry.cover.missing, 1);
            assert.equal(objects.size, 0);
            await sources.cover.put(coverKey, cover);
            const missing = await migrateMedia(db, sources, remote, 'verify');
            assert.equal(missing.avatar.missing, 1);
            assert.equal(missing.cover.missing, 1);
            assert.equal(objects.size, 0);
            const copied = await migrateMedia(db, sources, remote, 'copy');
            assert.deepEqual([copied.avatar.copied, copied.cover.copied], [1, 1]);
            assert.deepEqual([copied.avatar.verified, copied.cover.verified], [1, 1]);
            assert.deepEqual(
                objects,
                new Map([
                    [`avatars/${avatarKey}.webp`, avatar],
                    [`covers/${coverKey}.webp`, cover]
                ])
            );
            const rerun = await migrateMedia(db, sources, remote, 'copy');
            assert.deepEqual([rerun.avatar.copied, rerun.cover.copied], [0, 0]);
            assert.deepEqual([rerun.avatar.verified, rerun.cover.verified], [1, 1]);
            const verified = await migrateMedia(db, sources, remote, 'verify');
            assert.deepEqual([verified.avatar.verified, verified.cover.verified], [1, 1]);
            const conflict = Buffer.from('existing different bytes');
            objects.set(`covers/${coverKey}.webp`, conflict);
            const mismatch = await migrateMedia(db, sources, remote, 'copy');
            assert.equal(mismatch.cover.different, 1);
            assert.deepEqual(objects.get(`covers/${coverKey}.webp`), conflict);
            assert.deepEqual(await sources.avatar.get(avatarKey), avatar);
            assert.deepEqual(await sources.cover.get(coverKey), cover);
            const account = await User.findByPk(ownerAccount.id);
            assert.deepEqual([account.avatarKey, account.coverKey], [avatarKey, coverKey]);
            await assert.rejects(
                exec(process.execPath, ['scripts/migrate-media.js', '--copy'], {
                    cwd: root,
                    env: { NODE_ENV: 'production' }
                }),
                { code: 1 }
            );
        }
    );
    await require('./product-integration')(t, db, backend, User);
    await require('./security-integration')(t, db, env);
    await require('./threads-integration')(t, db, env);
    await require('./admin-integration')(t, db, env, cli);
});
