const {
    createHmac,
    createHash,
    createCipheriv,
    createDecipheriv,
    randomBytes,
    timingSafeEqual
} = require('node:crypto');
const bcrypt = require('bcryptjs');
const { Transaction } = require('sequelize');
const { queries, requireValue, ProductError } = require('../product-db');
const { roles, accessSql, roleLock, audit } = require('./permissions');

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
/** Idle lifetime of an unlocked admin session; activity extends it up to the absolute limit. */
const lifetime = 30 * 60 * 1000;
const absolute = 12 * 60 * 60 * 1000;
/** Sensitive actions need a password and authenticator confirmation this recent. */
const recent = 5 * 60 * 1000;
const tokenPattern = /^[\w-]{43}$/;
const digest = value => createHash('sha256').update(value).digest();
// Each write waits on the role lock first, so it must read rows committed while it waited.
const readCommitted = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

function base32(bytes) {
    const bits = [...bytes].map(byte => byte.toString(2).padStart(8, '0')).join('');
    return (bits.match(/.{1,5}/g) || []).map(chunk => alphabet[parseInt(chunk.padEnd(5, '0'), 2)]).join('');
}

function totp(secret, step) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const hmac = createHmac('sha1', secret).update(counter).digest();
    return String((hmac.readUInt32BE(hmac[19] & 15) & 0x7fffffff) % 1000000).padStart(6, '0');
}

module.exports = function adminSecurity(db, secret) {
    const query = queries(db);
    const derive = purpose =>
        createHmac('sha256', secret)
            .update('roastruth admin ' + purpose + ' v1')
            .digest();
    const encryption = derive('totp encryption');
    const recoveryKey = derive('recovery digest');
    const recoveryDigest = value => createHmac('sha256', recoveryKey).update(value).digest();
    function encrypt(id, value) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', encryption, iv);
        cipher.setAAD(Buffer.from(id));
        const data = Buffer.concat([cipher.update(value), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), data]);
    }
    function decrypt(id, value) {
        const cipher = createDecipheriv('aes-256-gcm', encryption, value.subarray(0, 12));
        cipher.setAAD(Buffer.from(id));
        cipher.setAuthTag(value.subarray(12, 28));
        return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]);
    }

    /** The caller's staff account, or null for everyone else. */
    async function who(actor, q = query) {
        if (!actor) return null;
        const account = await q.one(accessSql, [actor.userId]);
        return account?.role ? account : null;
    }

    async function session(actor, token, q = query) {
        if (!actor || typeof token !== 'string' || !tokenPattern.test(token)) return null;
        const row = await q.one(
            `UPDATE admin_sessions s SET expires_at = CASE
                WHEN s.expires_at < now() + make_interval(secs => $4::float8 - 60)
                THEN least(now() + make_interval(secs => $4::float8), s.started_at + make_interval(secs => $5::float8))
                ELSE s.expires_at END
             FROM refresh_sessions r
             WHERE s.user_id = $1 AND s.family_id = $2 AND s.digest = $3 AND s.expires_at > now()
                 AND r.user_id = s.user_id AND r.family_id = s.family_id
                 AND r.revoked_at IS NULL AND r.expires_at > now()
             RETURNING s.expires_at, s.recent_at`,
            [actor.userId, actor.familyId, digest(token), lifetime / 1000, absolute / 1000]
        );
        const account = row && (await who(actor, q));
        return account
            ? {
                  userId: account.id,
                  username: account.username,
                  role: account.role,
                  permissions: roles[account.role],
                  expiresAt: row.expires_at,
                  recent: Boolean(row.recent_at && Date.now() - row.recent_at.getTime() < recent)
              }
            : null;
    }

    function assertPermission(value, permission, elevated) {
        requireValue(value, 403, 'Unlock the admin console to continue.', 'ADMIN_LOCKED');
        // Missing permissions look like missing routes.
        requireValue(value.permissions.includes(permission), 404, 'Route not found.');
        requireValue(
            !elevated || value.recent,
            428,
            'Confirm your password and authenticator code to continue.',
            'REAUTH'
        );
    }

    async function check(actor, token, permission, elevated) {
        const value = await session(actor, token);
        assertPermission(value, permission, elevated);
        return value;
    }

    /** Runs one audited write. Rejected and failed attempts are audited too. */
    async function mutation(actor, token, { permission, elevated, action, target, reason }, perform) {
        const base = { actor: actor?.userId, action, target, reason };
        try {
            return await db.transaction(readCommitted, async transaction => {
                const q = queries(db, transaction);
                await q.one(roleLock);
                const value = await session(actor, token, q);
                assertPermission(value, permission, elevated);
                const result = await perform(q, value, transaction);
                await audit(q, {
                    ...base,
                    before: result?.before,
                    after: result?.after,
                    target: result?.target || target
                });
                return result?.data;
            });
        } catch (error) {
            if (error.code !== 'ADMIN_LOCKED')
                await audit(query, {
                    ...base,
                    outcome: error.status && error.status < 500 ? 'rejected' : 'failed'
                });
            if (error.original?.code === '23514' && /last owner/.test(error.message))
                throw new ProductError(409, 'The last owner must be retained.');
            throw error;
        }
    }

    async function factor(actor, input, operation, token) {
        const candidate = await who(actor);
        requireValue(candidate, 404, 'Route not found.');
        const passwordGood =
            input.password &&
            candidate.password_hash &&
            (await bcrypt.compare(input.password, candidate.password_hash));
        const result = await db.transaction(readCommitted, async transaction => {
            const q = queries(db, transaction);
            await q.one(roleLock);
            await q.one('SELECT id FROM users WHERE id=$1 FOR UPDATE', [actor.userId]);
            const account = await who(actor, q);
            const active =
                account &&
                (await q.one(
                    `SELECT 1 FROM refresh_sessions WHERE user_id=$1 AND family_id=$2
                     AND revoked_at IS NULL AND expires_at>now()`,
                    [actor.userId, actor.familyId]
                ));
            if (!active) return { status: 404 };
            const log = { actor: account.id, action: 'mfa.' + operation };
            const attempts = await q.one(
                `INSERT INTO admin_factor_attempts VALUES($1,now()+interval '15 minutes',1)
                 ON CONFLICT(user_id) DO UPDATE SET attempts=CASE WHEN admin_factor_attempts.expires_at<=now()
                 THEN 1 ELSE least(admin_factor_attempts.attempts+1,100) END,
                 expires_at=CASE WHEN admin_factor_attempts.expires_at<=now() THEN EXCLUDED.expires_at
                 ELSE admin_factor_attempts.expires_at END RETURNING attempts`,
                [account.id]
            );
            const denied = async (status = 401) => {
                await audit(q, { ...log, outcome: 'rejected' });
                return { status };
            };
            if (attempts.attempts > 8) return denied(429);
            const stored = await q.one('SELECT * FROM admin_factors WHERE user_id=$1', [account.id]);
            const passwordMatches = passwordGood && account.password_hash === candidate.password_hash;
            if (operation === 'enroll') {
                if (!passwordMatches || stored?.enrolled_at) return denied();
                const bytes = randomBytes(20);
                await q.one(
                    `INSERT INTO admin_factors(user_id,secret,pending_until) VALUES($1,$2,now()+interval '10 minutes')
                     ON CONFLICT(user_id) DO UPDATE SET secret=EXCLUDED.secret,pending_until=EXCLUDED.pending_until
                     RETURNING user_id`,
                    [account.id, encrypt(account.id, bytes)]
                );
                await audit(q, log);
                return { secret: base32(bytes), username: account.username };
            }
            if (
                !stored ||
                (operation === 'confirm'
                    ? stored.enrolled_at || stored.pending_until <= new Date()
                    : !stored.enrolled_at)
            )
                return denied();
            const withPassword = ['confirm', 'reauth'].includes(operation);
            if (withPassword && !passwordMatches) return denied();
            const current = operation === 'reauth' && (await session(actor, token, q));
            if (operation === 'reauth' && !current) return denied(403);
            let usedRecovery = false;
            if (operation === 'unlock' && input.recoveryCode) {
                usedRecovery = Boolean(
                    await q.one(
                        'DELETE FROM admin_recovery_codes WHERE user_id=$1 AND digest=$2 RETURNING user_id',
                        [account.id, recoveryDigest(input.recoveryCode.trim().toUpperCase())]
                    )
                );
                if (!usedRecovery) return denied();
            } else {
                const bytes = decrypt(account.id, stored.secret);
                const now = Math.floor(Date.now() / 30000);
                const entered = Buffer.from(input.code || '');
                const step = [now, now - 1, now + 1].find(
                    value =>
                        value > Number(stored.last_step) &&
                        entered.length === 6 &&
                        timingSafeEqual(entered, Buffer.from(totp(bytes, value)))
                );
                if (step === undefined) return denied();
                await q.one(
                    `UPDATE admin_factors SET last_step=$2,enrolled_at=coalesce(enrolled_at,now()),pending_until=NULL
                     WHERE user_id=$1 RETURNING user_id`,
                    [account.id, step]
                );
            }
            let recoveryCodes;
            if (operation === 'confirm') {
                await q.rows('DELETE FROM admin_recovery_codes WHERE user_id=$1 RETURNING user_id', [
                    account.id
                ]);
                recoveryCodes = Array.from({ length: 10 }, () =>
                    randomBytes(10).toString('hex').toUpperCase()
                );
                await q.rows(
                    'INSERT INTO admin_recovery_codes SELECT $1,unnest($2::bytea[]) RETURNING user_id',
                    [account.id, recoveryCodes.map(recoveryDigest)]
                );
            }
            await q.one('DELETE FROM admin_factor_attempts WHERE user_id=$1 RETURNING user_id', [account.id]);
            await audit(q, { ...log, after: { method: usedRecovery ? 'recovery' : 'totp' } });
            if (current) {
                await q.one('UPDATE admin_sessions SET recent_at=now() WHERE digest=$1 RETURNING user_id', [
                    digest(token)
                ]);
                return {};
            }
            const next = randomBytes(32).toString('base64url');
            const started = await q.one(
                `INSERT INTO admin_sessions(digest,user_id,family_id,expires_at,recent_at)
                 VALUES($1,$2,$3,now()+make_interval(secs=>$4::float8),CASE WHEN $5::boolean THEN now() END)
                 ON CONFLICT(user_id,family_id) DO UPDATE SET digest=EXCLUDED.digest,started_at=now(),
                 expires_at=EXCLUDED.expires_at,recent_at=EXCLUDED.recent_at
                 RETURNING started_at+make_interval(secs=>$6::float8) AS ends_at`,
                [
                    digest(next),
                    account.id,
                    actor.familyId,
                    lifetime / 1000,
                    operation === 'confirm',
                    absolute / 1000
                ]
            );
            return { token: next, endsAt: started.ends_at, recoveryCodes };
        });
        requireValue(
            !result.status,
            result.status,
            result.status === 404
                ? 'Route not found.'
                : result.status === 429
                  ? 'Try again in 15 minutes.'
                  : 'Administrator authentication failed.'
        );
        return result;
    }

    return {
        who,
        session,
        check,
        mutation,
        factor,
        tokenPattern,
        async state(actor, token) {
            const account = await who(actor);
            if (!account) return null;
            const enrolled = await query.one('SELECT enrolled_at FROM admin_factors WHERE user_id=$1', [
                account.id
            ]);
            const current = await session(actor, token);
            return {
                role: account.role,
                username: account.username,
                permissions: roles[account.role],
                enrolled: Boolean(enrolled?.enrolled_at),
                passwordSet: Boolean(account.password_hash),
                session: current && { expiresAt: current.expiresAt, recent: current.recent }
            };
        },
        async logout(actor, token) {
            if (!actor || !tokenPattern.test(token || '')) return;
            await db.transaction(readCommitted, async transaction => {
                const q = queries(db, transaction);
                const removed = await q.one(
                    'DELETE FROM admin_sessions WHERE digest=$1 AND user_id=$2 AND family_id=$3 RETURNING user_id',
                    [digest(token), actor.userId, actor.familyId]
                );
                if (removed) await audit(q, { actor: actor.userId, action: 'mfa.logout' });
            });
        }
    };
};
module.exports.totp = totp;
module.exports.base32 = base32;
