const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID, randomBytes } = require('node:crypto');
const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { Client } = require('pg');
const { Sequelize } = require('sequelize');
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
    assert.throws(() => databaseConfig({ ...production, DATABASE_URL: production.DATABASE_URL + '?sslmode=disable' }));
});

test('PostgreSQL foundation on a new private cluster', { timeout: 120000 }, async t => {
    const directory = await fs.mkdtemp(path.join(root, '.postgres-test-'));
    const data = path.join(directory, 'data');
    const socket = path.join(directory, 'socket');
    const role = 'roastruth_test';
    const env = { PATH: process.env.PATH, LC_ALL: 'C', NODE_ENV: 'test' };
    const run = (command, args) => exec(command, args, { cwd: root, env, timeout: 30000 });
    const cli = name => run(process.execPath, [require.resolve('sequelize-cli/lib/sequelize'), name]);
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
    await run('initdb', ['-D', data, '-U', role, '--no-locale', '--encoding=UTF8', '--auth-local=trust', '--auth-host=reject']);
    await fs.appendFile(path.join(data, 'postgresql.conf'), [
        "listen_addresses = ''",
        "unix_socket_directories = '" + socket.replaceAll("'", "''") + "'",
        'unix_socket_permissions = 0700', ''
    ].join('\n'));
    await run('pg_ctl', ['-D', data, '-l', path.join(directory, 'postgres.log'), '-w', 'start']);
    started = true;
    const admin = new Client({ host: socket, database: 'postgres', user: role, port: 5432 });
    await admin.connect();
    try {
        await admin.query('CREATE DATABASE roastruth_test');
    } finally {
        await admin.end();
    }
    env.TEST_DATABASE_URL = `postgresql://${role}@localhost/roastruth_test?host=${encodeURIComponent(socket)}`;
    db = new Sequelize(databaseConfig(env));
    const { User, Message, RefreshSession } = defineModels(db);

    await t.test('startup requires a migration, and migration up and seed are repeatable', async () => {
        await assert.rejects(connectToDB(env), { name: 'SequelizeDatabaseError' });
        await cli('db:migrate');
        await cli('db:migrate');
        backend = await connectToDB(env);
        await cli('db:seed:all');
        await cli('db:seed:all');
        assert.equal(await User.count(), 1);
        assert.equal(await Message.count(), 1);
        assert.match((await cli('db:migrate:status')).stdout, /up\s+20261127000100/);
    });

    if (!backend) return;
    await t.test('schema rollback preserves populated tables; unseed and round-trip migration succeed', async () => {
        await assert.rejects(cli('db:migrate:undo'), /Foundation rollback requires empty tables/);
        assert.equal(await Message.count(), 1);
        await cli('db:seed:undo:all');
        assert.equal(await User.count(), 0);
        await cli('db:migrate:undo');
        const [[{ table }]] = await db.query("SELECT to_regclass('public.users') AS table");
        assert.equal(table, null);
        await cli('db:migrate');
    });

    await t.test('real HTTP submissions persist privately to the intended recipient', async () => {
        running = await startServer({ ...env, HOST: '127.0.0.1', PORT: '0' });
        const base = `http://127.0.0.1:${running.server.address().port}`;
        const post = (route, data) => fetch(base + route, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
        });
        const registrations = await Promise.all([post('/api/users', { username: 'Member' }), post('/api/users', { username: 'Member' })]);
        assert.deepEqual(registrations.map(r => r.status).sort(), [201, 409]);
        const { link } = await registrations.find(r => r.status === 201).json();
        const publicId = link.split('/').pop();
        const other = await User.create({ username: 'Other Member' });
        const content = 'A private message ' + String.fromCodePoint(0x1f642);
        assert.equal((await post('/api/messaged/' + publicId, { content })).status, 201);
        const owner = await User.findOne({ where: { publicLinkId: publicId } });
        const records = await Message.findAll({ where: { recipientId: owner.id } });
        assert.deepEqual(records.map(m => m.content), [content]);
        assert.equal(await Message.count({ where: { recipientId: other.id } }), 0);
        assert.equal((await fetch(base + '/api/messages/' + publicId)).status, 404);
        assert.equal(await backend.messaging.deliverMessage(randomUUID(), content), false);
        assert.equal(await Message.count(), 1);
    });

    await t.test('PostgreSQL enforces ownership, public identifiers and content limits', async () => {
        const owner = await User.findOne({ where: { username: 'Member' } });
        await assert.rejects(User.create({ username: 'Another Member', publicLinkId: owner.publicLinkId }),
            { name: 'SequelizeUniqueConstraintError' });
        await assert.rejects(Message.create({ recipientId: randomUUID(), content: 'Hello' }),
            { name: 'SequelizeForeignKeyConstraintError' });
        await assert.rejects(Message.create({ recipientId: owner.id, content: 'x' }), { name: 'SequelizeDatabaseError' });
        await assert.rejects(owner.destroy(), error =>
            ['23001', '23503'].includes(error.original?.code)
        );
        assert.equal(await User.count({ where: { id: owner.id } }), 1);
        assert.equal(await Message.count({ where: { recipientId: owner.id } }), 1);
        const [[index]] = await db.query("SELECT indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'messages_inbox_idx'");
        assert.match(index.indexdef, /recipient_id, created_at DESC, id DESC/);
        const singleEmoji = String.fromCodePoint(0x1f642);
        const legacy = await User.create({ username: 'A' + singleEmoji, publicLinkId: 'abcd1234' });
        assert.equal(await backend.messaging.deliverMessage(legacy.publicLinkId, singleEmoji), true);
        assert.equal(await Message.count({ where: { recipientId: legacy.id } }), 1);
    });

    await t.test('session digests, lifetime and one unrevoked token per family are enforced', async () => {
        const owner = await User.findOne({ where: { username: 'Other Member' } });
        const session = {
            familyId: randomUUID(), userId: owner.id, tokenHash: randomBytes(32),
            expiresAt: new Date(Date.now() + 60000)
        };
        const first = await RefreshSession.create(session);
        await assert.rejects(RefreshSession.create({ ...session, tokenHash: randomBytes(32) }),
            { name: 'SequelizeUniqueConstraintError' });
        await assert.rejects(RefreshSession.create({ ...session, familyId: randomUUID() }),
            { name: 'SequelizeUniqueConstraintError' });
        await assert.rejects(RefreshSession.create({ ...session, familyId: randomUUID(), tokenHash: Buffer.alloc(1) }),
            { name: 'SequelizeDatabaseError' });
        await assert.rejects(RefreshSession.create({ ...session, familyId: randomUUID(), tokenHash: randomBytes(32), expiresAt: new Date(0) }),
            { name: 'SequelizeDatabaseError' });
        await db.transaction(async transaction => {
            await first.update({ revokedAt: new Date() }, { transaction });
            await RefreshSession.create({ ...session, tokenHash: randomBytes(32) }, { transaction });
        });
        assert.equal(await RefreshSession.count({ where: { familyId: session.familyId, revokedAt: null } }), 1);
    });
});
