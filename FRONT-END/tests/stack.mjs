import { execFile, spawn } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, appendFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { promisify } from 'node:util';

const frontend = process.cwd();
const backend = resolve(frontend, '../BACK-END');
const requireBackend = createRequire(join(backend, 'package.json'));
const { Client } = requireBackend('pg');
const startBackend = requireBackend('./server.js');
const exec = promisify(execFile);
const cluster = await mkdtemp(join(frontend, '.postgres-test-'));
const data = join(cluster, 'data');
const socket = join(cluster, 'socket');
const role = 'roastruth_e2e';
const origin = 'http://127.0.0.1:4317';
const proxySecret = randomBytes(32);
const fixturePath = join(frontend, 'build/playwright/moderator.json');
const env = { PATH: process.env.PATH, NODE_ENV: 'test', LC_ALL: 'C' };

let databaseStarted = false;
let httpBackend;
let next;
let closing;
async function shutdown() {
    closing ||= (async () => {
        if (httpBackend) {
            await httpBackend.stop();
            httpBackend = undefined;
        }
        if (next && next.exitCode === null && next.signalCode === null) {
            const exit = once(next, 'exit');
            next.kill('SIGTERM');
            await exit;
        }
        try {
            if (databaseStarted) await exec('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop'], { env });
        } finally {
            await rm(fixturePath, { force: true });
            await rm(cluster, { recursive: true, force: true });
        }
    })();
    return closing;
}
process.on('SIGTERM', () =>
    shutdown().catch(() => {
        process.exitCode = 1;
    })
);
process.on('SIGINT', () =>
    shutdown().catch(() => {
        process.exitCode = 1;
    })
);

try {
    await mkdir(socket, { mode: 0o700 });
    await exec(
        'initdb',
        [
            '-D',
            data,
            '-U',
            role,
            '--no-locale',
            '--encoding=UTF8',
            '--auth-local=trust',
            '--auth-host=reject'
        ],
        { env }
    );
    await appendFile(
        join(data, 'postgresql.conf'),
        [
            "listen_addresses = ''",
            "unix_socket_directories = '" + socket.replaceAll("'", "''") + "'",
            'unix_socket_permissions = 0700',
            ''
        ].join('\n')
    );
    await exec('pg_ctl', ['-D', data, '-l', join(cluster, 'postgres.log'), '-w', 'start'], { env });
    databaseStarted = true;
    const admin = new Client({ host: socket, database: 'postgres', user: role, port: 5432 });
    await admin.connect();
    try {
        await admin.query('CREATE DATABASE roastruth_e2e');
    } finally {
        await admin.end();
    }

    const testUrl = `postgresql://${role}@localhost/roastruth_e2e?host=${encodeURIComponent(socket)}`;
    await exec(
        process.execPath,
        [
            requireBackend.resolve('sequelize-cli/lib/sequelize'),
            'db:migrate',
            '--to',
            '20261129000400-admin-console.js'
        ],
        {
            cwd: backend,
            env: { ...env, TEST_DATABASE_URL: testUrl }
        }
    );
    httpBackend = await startBackend({
        ...env,
        TEST_DATABASE_URL: testUrl,
        ROASTRUTH_AVATAR_DIRECTORY: join(cluster, 'avatars'),
        ROASTRUTH_COVER_DIRECTORY: join(cluster, 'covers'),
        JWT_SECRET: randomBytes(32).toString('base64url'),
        ALLOWED_ORIGINS: origin,
        TRUSTED_PROXY_SECRET: proxySecret.toString('base64url'),
        PORT: '4318',
        HOST: '127.0.0.1'
    });
    const moderator = {
        username: 'ModeratorFixture',
        password: randomBytes(24).toString('base64url') + 'Aa7!'
    };
    const stamp = String(Date.now());
    const path = '/api/auth/register';
    const proof = createHmac('sha256', proxySecret)
        .update(['POST', path, '-', stamp].join('\n'))
        .digest('base64url');
    const registration = await fetch('http://127.0.0.1:4318/api/auth/register', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Roastruth-Request': '1',
            'X-Roastruth-Edge-IP': '-',
            'X-Roastruth-Edge-Time': stamp,
            'X-Roastruth-Edge-Proof': proof
        },
        body: JSON.stringify({
            ...moderator,
            confirmPassword: moderator.password,
            email: 'moderator-fixture@example.test'
        })
    });
    if (registration.status !== 201) throw new Error('Test moderator registration failed.');
    const appClient = new Client({ host: socket, database: 'roastruth_e2e', user: role, port: 5432 });
    await appClient.connect();
    try {
        // Staff accounts need a verified address; the browser test enrolls two-step verification.
        await appClient.query(
            `UPDATE users SET email = pending_email, pending_email = NULL, email_verified_at = now()
             WHERE username = $1`,
            [moderator.username]
        );
        const grant = await appClient.query(
            "INSERT INTO admin_roles (user_id, role) SELECT id, 'moderator' FROM users WHERE username = $1",
            [moderator.username]
        );
        if (grant.rowCount !== 1) throw new Error('Test moderator role was not created.');
    } finally {
        await appClient.end();
    }
    await mkdir(join(frontend, 'build/playwright'), { recursive: true });
    await writeFile(fixturePath, JSON.stringify(moderator), { mode: 0o600 });
    const webOptions = {
        cwd: frontend,
        stdio: 'inherit',
        env: {
            PATH: process.env.PATH,
            BACKEND_API_URL: 'http://127.0.0.1:4318',
            TRUSTED_PROXY_SECRET: proxySecret.toString('base64url'),
            ROASTRUTH_PUBLIC_ORIGIN: origin,
            NEXT_TELEMETRY_DISABLED: '1',
            ROASTRUTH_E2E_BUILD: '1'
        }
    };
    const cli = 'node_modules/next/dist/bin/next';
    next = spawn(process.execPath, [cli, 'build', '--webpack'], webOptions);
    if ((await once(next, 'exit'))[0] !== 0) throw new Error('Test build failed.');
    next = spawn(process.execPath, [cli, 'start', '--hostname', '127.0.0.1', '--port', '4317'], webOptions);
    const [code] = await once(next, 'exit');
    if (code && !closing) process.exitCode = code;
    await shutdown();
} catch {
    console.error('Isolated browser test stack failed to start or stop.');
    process.exitCode = 1;
    await shutdown();
}
