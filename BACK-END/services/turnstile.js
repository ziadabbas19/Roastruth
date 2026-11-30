const { createHash, createHmac } = require('node:crypto');
const { queries } = require('./product-db');

module.exports = function turnstile(db, config, secret, request = fetch) {
    const { one, rows } = queries(db);
    const key = value =>
        createHmac('sha256', secret)
            .update('login:' + value)
            .digest();
    const keys = req => [
        key(
            'actor:' +
                (req.body.identifier || req.body.email || req.body.username).normalize('NFKC').toLowerCase()
        ),
        key('ip:' + (req.roastruthIp || req.ip))
    ];

    async function check(req, action) {
        if (!config) return true;
        const response = req.get('x-roastruth-challenge');
        if (!response || response.length > 2048) return false;
        try {
            const challenge = await request('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
                method: 'POST',
                redirect: 'error',
                signal: AbortSignal.timeout(4500),
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ secret: config.secret, response, remoteip: req.roastruthIp })
            });
            if (!challenge.ok) return false;
            const { success, hostname, action: verifiedAction, challenge_ts } = await challenge.json();
            const age = Date.now() - Date.parse(challenge_ts);
            if (
                !success ||
                !config.hostnames.has(hostname) ||
                verifiedAction !== action ||
                !(age >= -30000 && age <= 300000)
            )
                return false;
            const digest = createHash('sha256').update(response).digest();
            return Boolean(
                await one(
                    `INSERT INTO turnstile_redemptions(digest,expires_at)
                VALUES($1,now()+interval '6 minutes') ON CONFLICT DO NOTHING RETURNING digest`,
                    [digest]
                )
            );
        } catch {
            return false;
        }
    }
    const rejected = res =>
        res.status(403).json({ code: 'challenge', error: 'Complete the verification challenge.' });
    return {
        key: config?.key,
        guard: action => async (req, res, next) => ((await check(req, action)) ? next() : rejected(res)),
        async login(req, res, next) {
            if (!config) return next();
            const limits = await rows(
                'SELECT bucket,failures FROM auth_login_attempts WHERE bucket=ANY($1::bytea[]) AND expires_at>now()',
                [keys(req)]
            );
            const hot = limits.some(row => row.failures >= (row.bucket.equals(keys(req)[0]) ? 3 : 15));
            return !hot || (await check(req, 'login')) ? next() : rejected(res);
        },
        async failure(req) {
            if (!config) return;
            for (const bucket of keys(req)) {
                await one(
                    `INSERT INTO auth_login_attempts(bucket,failures,expires_at) VALUES($1,1,now()+interval '15 minutes')
                    ON CONFLICT(bucket) DO UPDATE SET failures=CASE WHEN auth_login_attempts.expires_at<=now() THEN 1 ELSE
                    least(auth_login_attempts.failures+1,1000) END,expires_at=CASE WHEN auth_login_attempts.expires_at<=now()
                    THEN EXCLUDED.expires_at ELSE auth_login_attempts.expires_at END RETURNING bucket`,
                    [bucket]
                );
            }
        },
        async sweep() {
            await rows('DELETE FROM auth_login_attempts WHERE expires_at<now() RETURNING bucket');
            await rows('DELETE FROM turnstile_redemptions WHERE expires_at<now() RETURNING digest');
        }
    };
};
