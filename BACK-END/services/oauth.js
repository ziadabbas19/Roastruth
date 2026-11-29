const { createHash, createPublicKey, randomBytes, randomUUID } = require('node:crypto');
const jwt = require('jsonwebtoken');
const { queries, requireValue } = require('./product-db');
const { emailAddress } = require('../validations/auth');

const random = () => randomBytes(32).toString('base64url');
const hash = value =>
    createHash('sha256')
        .update(value || '')
        .digest();
const token = /^[A-Za-z0-9_-]{43}$/;
const transactionOptions = { isolationLevel: 'READ COMMITTED' };
const providerUrls = {
    google: {
        authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
        exchange: 'https://oauth2.googleapis.com/token',
        scope: 'openid email profile'
    },
    x: {
        authorize: 'https://x.com/i/oauth2/authorize',
        exchange: 'https://api.x.com/2/oauth2/token',
        scope: 'users.read tweet.read'
    }
};

module.exports = function oauthService(db, { User }, auth, email, config, securityEvent, request = fetch) {
    let googleKeys,
        expires = 0;
    async function json(url, options = {}) {
        const response = await request(url, {
            ...options,
            redirect: 'error',
            signal: AbortSignal.timeout(7000)
        });
        if (!response.ok) throw new Error('Identity provider unavailable.');
        return response.json();
    }
    async function verifiedGoogle(idToken, attempt) {
        const decoded =
            typeof idToken === 'string' && idToken.length < 12000 && jwt.decode(idToken, { complete: true });
        const kid = decoded?.header.kid;
        if (!kid || decoded.header.alg !== 'RS256') throw new Error('Invalid Google token.');
        if (Date.now() > expires || !googleKeys?.some(key => key.kid === kid)) {
            const reply = await json('https://www.googleapis.com/oauth2/v3/certs');
            googleKeys = Array.isArray(reply.keys) ? reply.keys : [];
            expires = Date.now() + 3600000;
        }
        const key = googleKeys.find(value => value.kid === kid && value.kty === 'RSA' && value.use === 'sig');
        if (!key) throw new Error('Invalid Google signature.');
        const data = jwt.verify(idToken, createPublicKey({ key, format: 'jwk' }), {
            algorithms: ['RS256'],
            audience: config.providers.google.clientId,
            issuer: ['https://accounts.google.com', 'accounts.google.com']
        });
        if (
            typeof data.sub !== 'string' ||
            !data.sub ||
            data.sub.length > 255 ||
            data.nonce !== attempt.nonce ||
            !Number.isFinite(data.exp) ||
            !Number.isFinite(data.iat) ||
            data.iat > Date.now() / 1000 + 60 ||
            (Array.isArray(data.aud) && data.azp !== config.providers.google.clientId) ||
            (data.azp && data.azp !== config.providers.google.clientId)
        )
            throw new Error('Invalid Google claims.');
        const address = emailAddress.validate(data.email);
        return {
            subject: data.sub,
            email: data.email_verified === true && !address.error ? address.value : null
        };
    }
    async function identity(provider, code, attempt) {
        const settings = config.providers[provider];
        const fields = new URLSearchParams({
            code,
            grant_type: 'authorization_code',
            redirect_uri: settings.redirect,
            code_verifier: attempt.verifier
        });
        const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
        if (provider === 'google') {
            fields.set('client_id', settings.clientId);
            fields.set('client_secret', settings.secret);
        } else {
            headers.Authorization =
                'Basic ' + Buffer.from(settings.clientId + ':' + settings.secret).toString('base64');
        }
        const issued = await json(providerUrls[provider].exchange, { method: 'POST', headers, body: fields });
        if (provider === 'google') return verifiedGoogle(issued.id_token, attempt);
        if (typeof issued.access_token !== 'string' || !issued.access_token)
            throw new Error('Invalid X token.');
        const data = (
            await json('https://api.x.com/2/users/me', {
                headers: { Authorization: 'Bearer ' + issued.access_token }
            })
        ).data;
        if (!data || typeof data.id !== 'string' || !/^\d{1,30}$/.test(data.id))
            throw new Error('Invalid X account.');
        return { subject: data.id, email: null };
    }
    async function lockIdentity(lookup, provider, subject) {
        await lookup.one('SELECT pg_advisory_xact_lock(hashtextextended($1,9121)) AS locked', [
            provider + ':' + subject
        ]);
        return lookup.one('SELECT user_id FROM oauth_accounts WHERE provider=$1 AND subject=$2', [
            provider,
            subject
        ]);
    }
    const findUser = (id, transaction) => User.unscoped().findByPk(id, { transaction, lock: true });

    return {
        async start(provider, locale, actor, link) {
            const settings = config.providers[provider];
            requireValue(settings, 404, 'Sign-in provider unavailable.');
            requireValue(
                !link || email.recent(actor?.authenticatedAt),
                403,
                'Recent authentication required.'
            );
            if (link) {
                const user = await User.findByPk(actor.userId, { attributes: ['emailVerifiedAt'] });
                requireValue(user?.emailVerifiedAt, 403, 'Verified email required.');
            }
            const state = random(),
                browser = random(),
                verifier = random(),
                nonce = random();
            await queries(db).one(
                `INSERT INTO oauth_attempts(state,browser,provider,locale,user_id,family_id,verifier,nonce,expires_at)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+interval '10 minutes') RETURNING state`,
                [
                    hash(state),
                    hash(browser),
                    provider,
                    locale,
                    link ? actor.userId : null,
                    link ? actor.familyId : null,
                    verifier,
                    nonce
                ]
            );
            const destination = new URL(providerUrls[provider].authorize);
            destination.search = new URLSearchParams({
                client_id: settings.clientId,
                redirect_uri: settings.redirect,
                response_type: 'code',
                scope: providerUrls[provider].scope,
                state,
                code_challenge: hash(verifier).toString('base64url'),
                code_challenge_method: 'S256',
                ...(provider === 'google' ? { nonce, prompt: 'select_account' } : {})
            });
            return { url: destination.href, browser };
        },
        async complete(provider, { state, code }, browser, userAgent) {
            if (!config.providers[provider] || !token.test(state || '') || !token.test(browser || ''))
                return { locale: 'en', status: 'error' };
            const attempt = await queries(db).one(
                `DELETE FROM oauth_attempts WHERE state=$1 AND browser=$2
                AND provider=$3 AND expires_at>now() RETURNING *`,
                [hash(state), hash(browser), provider]
            );
            if (!attempt) return { locale: 'en', status: 'error' };
            const locale = attempt.locale;
            if (typeof code !== 'string' || !code || code.length > 2048)
                return { locale, status: 'cancelled' };
            const { subject, email: address } = await identity(provider, code, attempt);
            return db.transaction(transactionOptions, async transaction => {
                const lookup = queries(db, transaction);
                const existing = await lockIdentity(lookup, provider, subject);
                const actor = attempt.user_id && { userId: attempt.user_id, familyId: attempt.family_id };
                if (actor) {
                    const user = await findUser(actor.userId, transaction);
                    if (
                        !user?.emailVerifiedAt ||
                        !email.recent((await auth.activeFamily(actor, transaction))?.authenticatedAt)
                    )
                        return { locale, status: 'recent' };
                    if (existing)
                        return { locale, status: existing.user_id === user.id ? 'linked' : 'conflict' };
                    const mine = await lookup.one(
                        'SELECT 1 AS exists FROM oauth_accounts WHERE user_id=$1 AND provider=$2',
                        [user.id, provider]
                    );
                    if (mine) return { locale, status: 'conflict' };
                    await lookup.one(
                        'INSERT INTO oauth_accounts(provider,subject,user_id) VALUES($1,$2,$3) RETURNING subject',
                        [provider, subject, user.id]
                    );
                    await securityEvent(user, 'connection', randomUUID(), locale, transaction);
                    return { locale, status: 'linked' };
                }
                if (existing) {
                    const user = await findUser(existing.user_id, transaction);
                    if (!user) return { locale, status: 'error' };
                    const session = await auth.issueFor(user, transaction, locale, userAgent);
                    return { locale, status: session ? 'success' : 'error', session };
                }
                const ticket = random();
                await lookup.one(
                    `INSERT INTO oauth_onboarding(ticket,provider,subject,email,expires_at)
                    VALUES($1,$2,$3,$4,now()+interval '20 minutes') RETURNING ticket`,
                    [hash(ticket), provider, subject, address]
                );
                return { locale, status: 'onboarding', ticket };
            });
        },
        async onboarding(ticket) {
            if (!token.test(ticket || '')) return null;
            return queries(db).one(
                'SELECT provider,email FROM oauth_onboarding WHERE ticket=$1 AND expires_at>now()',
                [hash(ticket)]
            );
        },
        async requestEmail(ticket, address, locale) {
            if (!token.test(ticket || '') || !config.mail) return;
            await db.transaction(transactionOptions, async transaction => {
                const { one } = queries(db, transaction);
                const pending = await one(
                    'SELECT * FROM oauth_onboarding WHERE ticket=$1 AND expires_at>now() FOR UPDATE',
                    [hash(ticket)]
                );
                if (
                    !pending ||
                    pending.email ||
                    (pending.issued_at && Date.now() - +pending.issued_at < 60000)
                )
                    return;
                const code = email.newCode();
                await one(
                    'UPDATE oauth_onboarding SET destination=$2,digest=$3,issued_at=now(),attempts=0 WHERE ticket=$1 RETURNING ticket',
                    [hash(ticket), address, email.digest('onboarding', ticket, address, code)]
                );
                await email.deliver('verify', null, address, locale, code, pending.expires_at, transaction);
            });
        },
        async finish(ticket, data, userAgent) {
            if (!token.test(ticket || '')) return null;
            // Commit failed attempts separately from username availability checks.
            try {
                return await db.transaction(transactionOptions, async transaction => {
                    const lookup = queries(db, transaction);
                    const pending = await lookup.one(
                        'SELECT * FROM oauth_onboarding WHERE ticket=$1 AND expires_at>now() FOR UPDATE',
                        [hash(ticket)]
                    );
                    if (!pending) return null;
                    if (!pending.email) {
                        if (!config.mail || !pending.digest || pending.attempts >= 5 || !data.code)
                            return null;
                        const ok = email.matches(
                            pending.digest,
                            email.digest('onboarding', ticket, pending.destination, data.code)
                        );
                        await lookup.one(
                            'UPDATE oauth_onboarding SET attempts=attempts+1 WHERE ticket=$1 RETURNING ticket',
                            [hash(ticket)]
                        );
                        if (!ok) return null;
                    }
                    const address = pending.email || pending.destination;
                    const existing = await lockIdentity(lookup, pending.provider, pending.subject);
                    if (existing) return { conflict: true };
                    if (await lookup.one('SELECT 1 AS exists FROM users WHERE email=$1', [address]))
                        return { conflict: true };
                    const user = await User.create(
                        { username: data.username, email: address, emailVerifiedAt: new Date() },
                        { transaction }
                    );
                    await lookup.one(
                        'INSERT INTO oauth_accounts(provider,subject,user_id) VALUES($1,$2,$3) RETURNING subject',
                        [pending.provider, pending.subject, user.id]
                    );
                    await lookup.one('DELETE FROM oauth_onboarding WHERE ticket=$1 RETURNING ticket', [
                        hash(ticket)
                    ]);
                    await email.welcome(user, data.locale, transaction);
                    return auth.issueFor(user, transaction, data.locale, userAgent);
                });
            } catch (error) {
                if (error.name === 'SequelizeUniqueConstraintError') return { conflict: true };
                throw error;
            }
        },
        async connections(actor) {
            const user = await User.unscoped().findByPk(actor.userId);
            const providers = await queries(db).rows(
                'SELECT provider,connected_at AS "connectedAt" FROM oauth_accounts WHERE user_id=$1 ORDER BY provider',
                [actor.userId]
            );
            return {
                providers,
                password: Boolean(user?.passwordHash),
                email: user?.email || user?.pendingEmail || null,
                verified: Boolean(user?.emailVerifiedAt),
                recent: Boolean(email.recent(actor.authenticatedAt))
            };
        },
        async disconnect(actor, provider, locale) {
            return db.transaction(transactionOptions, async transaction => {
                const user = await findUser(actor.userId, transaction);
                if (!user || !email.recent((await auth.activeFamily(actor, transaction))?.authenticatedAt))
                    return 'recent';
                const { one, rows } = queries(db, transaction);
                const links = await rows('SELECT provider FROM oauth_accounts WHERE user_id=$1', [user.id]);
                if (!links.some(link => link.provider === provider)) return 'done';
                const other = links.some(
                    link => link.provider !== provider && config.providers[link.provider]
                );
                if (!other && !(user.email && user.passwordHash) && !(config.mail && user.emailVerifiedAt))
                    return 'last';
                await one('DELETE FROM oauth_accounts WHERE user_id=$1 AND provider=$2 RETURNING provider', [
                    user.id,
                    provider
                ]);
                await securityEvent(user, 'connection', randomUUID(), locale, transaction);
                return 'done';
            });
        },
        async sweep() {
            const { rows } = queries(db);
            await Promise.all(
                ['oauth_attempts', 'oauth_onboarding'].map(table =>
                    rows('DELETE FROM ' + table + ' WHERE expires_at<now() RETURNING expires_at')
                )
            );
        }
    };
};
