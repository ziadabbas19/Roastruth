const path = require('node:path');

const directories = { avatar: 'ROASTRUTH_AVATAR_DIRECTORY', cover: 'ROASTRUTH_COVER_DIRECTORY' };

function localDirectories(env) {
    const result = {};
    for (const [kind, name] of Object.entries(directories)) {
        const directory = env[name];
        if (env.NODE_ENV === 'production' && (!directory || !path.isAbsolute(directory))) {
            throw new Error(`${name} must be an absolute persistent directory in production.`);
        }
        result[kind] = directory
            ? path.resolve(directory)
            : path.resolve(__dirname, '..', '.cache', `${kind}s${env.NODE_ENV === 'test' ? '-test' : ''}`);
    }
    return result;
}

function r2Config(env) {
    const endpoint = env.R2_ENDPOINT;
    if (
        !endpoint ||
        endpoint.trim() !== endpoint ||
        !/^https:\/\/[a-f0-9]{32}(?:\.(?:eu|fedramp))?\.r2\.cloudflarestorage\.com\/?$/i.test(endpoint)
    ) {
        throw new Error('R2_ENDPOINT must be a Cloudflare R2 account HTTPS endpoint.');
    }
    const bucket = env.R2_BUCKET_NAME;
    if (!bucket || bucket.trim() !== bucket || !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) {
        throw new Error('Invalid R2_BUCKET_NAME.');
    }
    const { R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = env;
    if (!accessKeyId || /[^a-zA-Z0-9]/.test(accessKeyId)) throw new Error('Invalid R2_ACCESS_KEY_ID.');
    if (!secretAccessKey || /[^\x21-\x7e]/.test(secretAccessKey)) {
        throw new Error('Invalid R2_SECRET_ACCESS_KEY.');
    }
    return { endpoint: new URL(endpoint).origin, bucket, credentials: { accessKeyId, secretAccessKey } };
}

function storageConfig(env) {
    const provider = env.STORAGE_PROVIDER ?? (env.NODE_ENV === 'production' ? undefined : 'local');
    if (provider === 'local') return { provider, directories: localDirectories(env) };
    if (provider === 'r2') return { provider, ...r2Config(env) };
    throw new Error('STORAGE_PROVIDER must be local or r2 and is required in production.');
}

module.exports = { storageConfig, localDirectories, r2Config };
