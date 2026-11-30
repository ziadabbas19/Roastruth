/** An exact browser origin; production requires HTTPS. */
function browserOrigin(value, production) {
    const url = new URL(value);
    if (url.origin !== value || !(url.protocol === 'https:' || (!production && url.protocol === 'http:')))
        throw new Error('Invalid allowed origin.');
    return value;
}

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
    for (const origin of origins) browserOrigin(origin, production);
    // The optional admin host is allowed for browser requests; admin writes then require it.
    const adminOrigin = env.ADMIN_ORIGIN ? browserOrigin(env.ADMIN_ORIGIN.trim(), production) : null;
    if (adminOrigin) origins.add(adminOrigin);
    return { secret, production, origins, adminOrigin };
}

module.exports = authConfig;
