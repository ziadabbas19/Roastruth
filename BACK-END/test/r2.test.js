const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { storageConfig } = require('../config/storage');
const r2Storage = require('../storage/r2');

const env = {
    NODE_ENV: 'production',
    STORAGE_PROVIDER: 'r2',
    R2_ENDPOINT: 'https://00000000000000000000000000000000.r2.cloudflarestorage.com',
    R2_BUCKET_NAME: 'roastruth-media',
    R2_ACCESS_KEY_ID: 'TestKey',
    R2_SECRET_ACCESS_KEY: 'SyntheticTestKey'
};
const config = storageConfig(env);

test('storage configuration fails closed for production and explicit R2 selection', () => {
    assert.equal(storageConfig({ NODE_ENV: 'development' }).provider, 'local');
    assert.match(storageConfig({ NODE_ENV: 'test' }).directories.cover, /covers-test$/);
    for (const provider of [undefined, '', 's3', 'local']) {
        assert.throws(() => storageConfig({ NODE_ENV: 'production', STORAGE_PROVIDER: provider }));
    }
    assert.throws(() =>
        storageConfig({ ...env, STORAGE_PROVIDER: 'local', ROASTRUTH_AVATAR_DIRECTORY: './relative' })
    );
    assert.equal(
        storageConfig({
            ...env,
            STORAGE_PROVIDER: 'local',
            ROASTRUTH_AVATAR_DIRECTORY: '/private/avatars',
            ROASTRUTH_COVER_DIRECTORY: '/private/covers'
        }).provider,
        'local'
    );
    assert.equal(config.provider, 'r2');
    for (const name of ['R2_ENDPOINT', 'R2_BUCKET_NAME', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) {
        assert.throws(() => storageConfig({ ...env, [name]: undefined }), new RegExp(name));
    }
    for (const endpoint of [
        env.R2_ENDPOINT.replace('https:', 'http:'),
        env.R2_ENDPOINT + '/roastruth-media',
        env.R2_ENDPOINT + '?key=value',
        env.R2_ENDPOINT + '.example.org',
        'https://user:password@' + new URL(env.R2_ENDPOINT).host,
        'https://roastruth.com'
    ]) {
        assert.throws(() => storageConfig({ ...env, R2_ENDPOINT: endpoint }), /R2_ENDPOINT/);
    }
    assert.throws(() => storageConfig({ ...env, R2_BUCKET_NAME: '../other-bucket' }), /R2_BUCKET_NAME/);
    assert.throws(() => storageConfig({ ...env, R2_SECRET_ACCESS_KEY: '   ' }), /R2_SECRET_ACCESS_KEY/);
});

test('R2 uses private create-only objects with independent avatar and cover names', async () => {
    const requests = [];
    const key = randomUUID();
    const bytes = Buffer.from('media bytes');
    let closed = false;
    const remote = r2Storage(config, {
        async send(command, { abortSignal }) {
            assert.equal(abortSignal.aborted, false);
            requests.push([command.constructor.name, command.input]);
            return { Body: { transformToByteArray: async () => new Uint8Array(bytes) } };
        },
        destroy() {
            closed = true;
        }
    });
    const bucket = { Bucket: env.R2_BUCKET_NAME };
    const cover = { ...bucket, Key: `covers/${key}.webp` };
    const avatar = { ...bucket, Key: `avatars/${key}.webp` };
    await remote.check();
    await remote.avatar.put(key, bytes);
    await remote.cover.put(key, bytes);
    await remote.background.put(key, bytes);
    assert.deepEqual(await remote.avatar.get(key), bytes);
    await remote.cover.remove(key);
    await remote.cover.remove(key);
    await assert.rejects(remote.cover.get('../secret'), /Invalid profile media storage key/);
    await assert.rejects(remote.cover.get(key + '\n'), /Invalid profile media storage key/);
    await assert.rejects(remote.cover.put('untrusted', bytes), /Invalid profile media storage key/);
    await assert.rejects(remote.avatar.remove('avatars/' + key), /Invalid profile media storage key/);
    assert.deepEqual(requests, [
        ['HeadBucketCommand', bucket],
        ['PutObjectCommand', { ...avatar, Body: bytes, ContentType: 'image/webp', IfNoneMatch: '*' }],
        ['PutObjectCommand', { ...cover, Body: bytes, ContentType: 'image/webp', IfNoneMatch: '*' }],
        [
            'PutObjectCommand',
            {
                ...bucket,
                Key: `backgrounds/${key}.webp`,
                Body: bytes,
                ContentType: 'image/webp',
                IfNoneMatch: '*'
            }
        ],
        ['GetObjectCommand', avatar],
        ['DeleteObjectCommand', cover],
        ['DeleteObjectCommand', cover]
    ]);
    remote.close();
    assert.equal(closed, true);
});

test('R2 distinguishes missing objects from bucket, permission, and transfer failures', async () => {
    let failure;
    const remote = r2Storage(config, {
        async send() {
            if (failure) throw failure;
            return {
                Body: {
                    async transformToByteArray() {
                        throw new Error('Interrupted transfer');
                    }
                }
            };
        }
    });
    const key = randomUUID();
    failure = Object.assign(new Error(), { name: 'NoSuchKey' });
    assert.equal(await remote.avatar.get(key), null);
    for (const name of ['AccessDenied', 'NoSuchBucket', 'TimeoutError']) {
        failure = Object.assign(new Error(), { name });
        await assert.rejects(remote.check(), { name });
        await assert.rejects(remote.avatar.get(key), { name });
        await assert.rejects(remote.avatar.put(key, Buffer.from('media')), { name });
        await assert.rejects(remote.cover.remove(key), { name });
        await assert.rejects(Array.fromAsync(remote.cover.candidates(Date.now())), { name });
    }
    failure = null;
    await assert.rejects(remote.avatar.get(key), /Interrupted transfer/);
});

test('R2 cleanup streams all pages and ignores unexpected or fresh objects', async () => {
    const first = randomUUID();
    const last = randomUUID();
    const tokens = [];
    const cutoff = Date.now();
    const old = new Date(cutoff - 1);
    const remote = r2Storage(config, {
        async send(command) {
            assert.equal(command.constructor.name, 'ListObjectsV2Command');
            assert.equal(command.input.Bucket, env.R2_BUCKET_NAME);
            assert.equal(command.input.Prefix, 'covers/');
            const token = command.input.ContinuationToken;
            tokens.push(token);
            if (!token) {
                return {
                    IsTruncated: true,
                    NextContinuationToken: 'second',
                    Contents: [
                        { Key: `covers/${first}.webp`, LastModified: old },
                        { Key: `avatars/${first}.webp`, LastModified: old },
                        { Key: `covers/extra/${first}.webp`, LastModified: old },
                        { Key: 'covers/note.webp', LastModified: old },
                        { Key: `covers/${randomUUID()}.png`, LastModified: old },
                        { Key: `covers/${randomUUID()}.webp`, LastModified: new Date(cutoff) },
                        { Key: `covers/${randomUUID()}.webp` }
                    ]
                };
            }
            if (token === 'second') return { IsTruncated: true, NextContinuationToken: 'third' };
            return { Contents: [{ Key: `covers/${last}.webp`, LastModified: old }] };
        }
    });
    const candidates = remote.cover.candidates(cutoff);
    assert.deepEqual(await candidates.next(), { value: first, done: false });
    assert.deepEqual(tokens, [undefined]);
    assert.deepEqual(await Array.fromAsync(candidates), [last]);
    assert.deepEqual(tokens, [undefined, 'second', 'third']);
});

test('R2 rejects an incomplete or repeated continuation token', async () => {
    for (const token of [undefined, 'repeated']) {
        const remote = r2Storage(config, {
            async send() {
                return { IsTruncated: true, NextContinuationToken: token };
            }
        });
        await assert.rejects(Array.fromAsync(remote.avatar.candidates(Date.now())), /continuation token/);
    }
});
