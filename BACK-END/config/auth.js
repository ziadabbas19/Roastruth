function authConfig(env = process.env) {
    const encoded = env.JWT_SECRET || '';
    const secret = Buffer.from(encoded, 'base64url');
    if (secret.length < 32 || secret.toString('base64url') !== encoded) {
        throw new Error('JWT_SECRET must be unpadded base64url with at least 32 random bytes.');
    }
    const production = env.NODE_ENV === 'production';
    const origins = new Set(
        (env.ALLOWED_ORIGINS || '')
            .split(',')
            .map(value => value.trim())
            .filter(Boolean)
    );
    for (const origin of origins) {
        const url = new URL(origin);
        if (
            url.origin !== origin ||
            !(url.protocol === 'https:' || (!production && url.protocol === 'http:'))
        ) {
            throw new Error('Invalid allowed origin.');
        }
    }
    return { secret, production, origins };
}

module.exports = authConfig;
