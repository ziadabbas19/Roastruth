function enabled(value) {
    return /^(?:1|true)$/i.test(value || '');
}

module.exports = function integrations(env, production) {
    const origin = new URL(
        env.ROASTRUTH_PUBLIC_ORIGIN || (production ? 'https://roastruth.com' : 'http://localhost:3000')
    );
    if (
        origin.href !== origin.origin + '/' ||
        !(origin.protocol === 'https:' || (!production && origin.protocol === 'http:'))
    )
        throw new Error('ROASTRUTH_PUBLIC_ORIGIN must be a valid HTTP(S) origin.');
    const providers = {};
    for (const [code, prefix] of [
        ['google', 'GOOGLE'],
        ['x', 'X']
    ]) {
        if ((code === 'x' && env.NODE_ENV !== 'test') || !enabled(env[prefix + '_AUTH_ENABLED'])) continue;
        const clientId = env[prefix + '_CLIENT_ID'];
        const secret = env[prefix + '_CLIENT_SECRET'];
        const redirect = env[prefix + '_REDIRECT_URI'];
        if (!clientId || !secret || redirect !== origin.origin + '/api/auth/' + code + '/callback')
            throw new Error(prefix + ' OAuth requires client credentials and the canonical callback URL.');
        providers[code] = { clientId, secret, redirect };
    }
    const mail = env.BREVO_API_KEY
        ? {
              key: env.BREVO_API_KEY,
              sender: {
                  email: env.EMAIL_FROM || 'no-reply@roastruth.com',
                  name: env.EMAIL_FROM_NAME || 'Roastruth'
              }
          }
        : null;
    if (mail) mail.format = env.EMAIL_CONTENT_FORMAT || 'html';
    if (mail && !['html', 'text'].includes(mail.format))
        throw new Error('EMAIL_CONTENT_FORMAT must be html or text.');
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail.sender.email))
        throw new Error('EMAIL_FROM must be a verified Brevo sender address.');
    const turnstile = enabled(env.TURNSTILE_ENABLED)
        ? {
              key: env.TURNSTILE_SITE_KEY,
              secret: env.TURNSTILE_SECRET_KEY,
              hostname: env.TURNSTILE_HOSTNAME || origin.hostname
          }
        : null;
    // Sign-in on the admin host can show the same challenge.
    if (turnstile)
        turnstile.hostnames = new Set([
            turnstile.hostname,
            env.ADMIN_ORIGIN && new URL(env.ADMIN_ORIGIN).hostname
        ]);
    if (
        turnstile &&
        (!turnstile.key ||
            !turnstile.secret ||
            (production &&
                (turnstile.hostname !== origin.hostname ||
                    /^\d[xX]0{8,}/.test(turnstile.key) ||
                    /^\d[xX]0{8,}/.test(turnstile.secret))))
    )
        throw new Error('Turnstile requires production credentials and the canonical hostname.');
    const push = enabled(env.WEB_PUSH_ENABLED)
        ? {
              publicKey: env.VAPID_PUBLIC_KEY,
              privateKey: env.VAPID_PRIVATE_KEY,
              subject: env.VAPID_SUBJECT
          }
        : null;
    const proxy = env.TRUSTED_PROXY_SECRET ? Buffer.from(env.TRUSTED_PROXY_SECRET, 'base64url') : null;
    if (proxy && (proxy.length < 32 || proxy.toString('base64url') !== env.TRUSTED_PROXY_SECRET))
        throw new Error('TRUSTED_PROXY_SECRET must contain at least 32 base64url-encoded random bytes.');

    return { origin: origin.origin, providers, mail, turnstile, push, proxy };
};
