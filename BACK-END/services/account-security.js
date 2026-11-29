const { createHmac, randomInt, randomUUID, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const { queries } = require('./product-db');

const transactionOptions = { isolationLevel: 'READ COMMITTED' };
const MAX_ATTEMPTS = 5;
const REMAIL_MS = 60000;
const recent = value => value && Date.now() - +new Date(value) <= 5 * 60000;
const newCode = () => String(randomInt(0, 100000000)).padStart(8, '0');
const matches = (stored, expected) =>
    Buffer.isBuffer(stored) && stored.length === expected.length && timingSafeEqual(stored, expected);

module.exports = function accountSecurity(db, { User }, auth, secret, mail, jobs, securityEvent) {
    const digest = (purpose, id, destination, code) =>
        createHmac('sha256', secret)
            .update(JSON.stringify([purpose, id, destination, code]))
            .digest();
    const owner = (id, transaction) => User.unscoped().findByPk(id, { lock: true, transaction });
    const forEmail = (email, transaction) =>
        User.unscoped().findOne({ where: { email }, lock: true, transaction });

    async function deliver(kind, userId, to, locale, code, expires, transaction) {
        if (!mail || !to) return;
        await jobs.enqueue(
            'email',
            'auth:' + kind + ':' + randomUUID(),
            { kind, to, locale, code },
            { owner: userId, expires, transaction }
        );
    }

    async function createChallenge(user, purpose, destination, locale, transaction) {
        if (!mail || !destination) return;
        const { one } = queries(db, transaction);
        const old = await one('SELECT issued_at FROM auth_challenges WHERE user_id=$1 AND purpose=$2', [
            user.id,
            purpose
        ]);
        if (old && Date.now() - +old.issued_at < REMAIL_MS) return;
        const code = newCode();
        const expires = new Date(Date.now() + 10 * 60000);
        await one(
            `INSERT INTO auth_challenges(user_id,purpose,destination,digest,locale,expires_at)
            VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id,purpose) DO UPDATE SET
            destination=EXCLUDED.destination,digest=EXCLUDED.digest,locale=EXCLUDED.locale,
            expires_at=EXCLUDED.expires_at,issued_at=now(),attempts=0,used_at=NULL RETURNING user_id`,
            [user.id, purpose, destination, digest(purpose, user.id, destination, code), locale, expires]
        );
        await deliver(purpose, user.id, destination, locale, code, expires, transaction);
    }

    function tryCode(user, purpose, code, transaction) {
        const { one } = queries(db, transaction);
        return one(
            `SELECT * FROM auth_challenges WHERE user_id=$1 AND purpose=$2 AND used_at IS NULL
            AND expires_at>now() AND attempts<$3 FOR UPDATE`,
            [user.id, purpose, MAX_ATTEMPTS]
        ).then(async challenge => {
            if (!challenge || (purpose !== 'change' && challenge.destination !== user.email)) return null;
            const valid = matches(challenge.digest, digest(purpose, user.id, challenge.destination, code));
            await one(
                `UPDATE auth_challenges SET attempts=attempts+1,
                used_at=CASE WHEN $3 THEN now() END WHERE user_id=$1 AND purpose=$2 RETURNING user_id`,
                [user.id, purpose, valid]
            );
            return valid ? challenge : null;
        });
    }

    return {
        recent,
        digest,
        matches,
        newCode,
        deliver,
        async sweep() {
            await queries(db).rows('DELETE FROM registration_challenges WHERE expires_at < now()');
        },
        async welcome(user, locale, transaction) {
            await deliver('welcome', user.id, user.email, locale, undefined, undefined, transaction);
            if (!user.emailVerifiedAt) await createChallenge(user, 'verify', user.email, locale, transaction);
        },
        async requestRegistration(address, locale) {
            if (!mail) return;
            await db.transaction(transactionOptions, async transaction => {
                const { one } = queries(db, transaction);
                const code = newCode();
                const expires = new Date(Date.now() + 10 * 60000);
                const row = await one(
                    `INSERT INTO registration_challenges(email,digest,expires_at) VALUES($1,$2,$3)
                    ON CONFLICT(email) DO UPDATE SET digest=EXCLUDED.digest, expires_at=EXCLUDED.expires_at,
                        issued_at=now(), attempts=0
                    WHERE registration_challenges.issued_at <= now() - interval '1 minute' RETURNING email`,
                    [address, digest('registration', null, address, code), expires]
                );
                if (row) await deliver('registration', null, address, locale, code, expires, transaction);
            });
        },
        async consumeRegistration(address, code, transaction) {
            const { one } = queries(db, transaction);
            const row = await one(
                `UPDATE registration_challenges SET attempts=attempts+1
                WHERE email=$1 AND attempts<$2 AND expires_at>now() RETURNING digest`,
                [address, MAX_ATTEMPTS]
            );
            if (!row || !matches(row.digest, digest('registration', null, address, code))) return false;
            await one('DELETE FROM registration_challenges WHERE email=$1 RETURNING email', [address]);
            return true;
        },
        async request(purpose, { email, locale, actor }) {
            if (!mail) return;
            await db.transaction(transactionOptions, async transaction => {
                const user = actor
                    ? await owner(actor.userId, transaction)
                    : await forEmail(email, transaction);
                if (!user || (actor && !(await auth.activeFamily(actor, transaction)))) return;
                if (purpose === 'verify' && user.emailVerifiedAt) return;
                if (['otp', 'reset', 'reauth'].includes(purpose) && !user.emailVerifiedAt) return;
                if (
                    purpose === 'change' &&
                    (!email ||
                        email === user.email ||
                        !recent((await auth.activeFamily(actor, transaction))?.authenticatedAt))
                )
                    return;
                await createChallenge(
                    user,
                    purpose,
                    purpose === 'change' ? email : user.email,
                    locale,
                    transaction
                );
            });
        },
        async complete(purpose, { email, code, password, actor, locale, userAgent }) {
            if (!mail) return null;
            // Invalid public reset attempts pay the same hash cost as valid attempts.
            const passwordHash = purpose === 'reset' ? await bcrypt.hash(password, 12) : undefined;
            try {
                return await db.transaction(transactionOptions, async transaction => {
                    const user = actor
                        ? await owner(actor.userId, transaction)
                        : await forEmail(email, transaction);
                    if (!user || (['otp', 'reset', 'reauth'].includes(purpose) && !user.emailVerifiedAt))
                        return null;
                    const family = actor && (await auth.activeFamily(actor, transaction));
                    if (actor && !family) return null;
                    if (purpose === 'change' && !recent(family?.authenticatedAt)) return null;
                    const challenge = await tryCode(user, purpose, code, transaction);
                    if (!challenge) return null;
                    if (purpose === 'otp') return auth.issueFor(user, transaction, locale, userAgent);
                    if (purpose === 'reauth') await auth.updateRecent(actor.familyId, user.id, transaction);
                    if (purpose === 'verify')
                        await user.update({ emailVerifiedAt: new Date() }, { transaction });
                    if (purpose === 'change') {
                        const previous = user.emailVerifiedAt ? user.email : null;
                        await user.update(
                            { email: challenge.destination, emailVerifiedAt: new Date() },
                            { transaction }
                        );
                        await deliver('email', user.id, previous, locale, undefined, undefined, transaction);
                        await securityEvent(user, 'email', randomUUID(), locale, transaction);
                    }
                    if (purpose === 'reset') {
                        await user.update({ passwordHash }, { transaction });
                        await auth.revoke({ userId: user.id }, transaction);
                        await securityEvent(user, 'password', randomUUID(), locale, transaction);
                    }
                    if (purpose === 'change' || purpose === 'reset') {
                        await queries(db, transaction).rows(
                            'DELETE FROM auth_challenges WHERE user_id=$1 RETURNING purpose',
                            [user.id]
                        );
                    }
                    return { ok: true };
                });
            } catch (error) {
                if (error.name === 'SequelizeUniqueConstraintError') return null;
                throw error;
            }
        },
        async reauthenticate(actor, password) {
            if (!actor) return false;
            const candidate = await User.unscoped().findByPk(actor.userId);
            if (!candidate?.passwordHash || !(await bcrypt.compare(password, candidate.passwordHash)))
                return false;
            return db.transaction(transactionOptions, async transaction => {
                const user = await owner(actor.userId, transaction);
                if (
                    !user ||
                    user.passwordHash !== candidate.passwordHash ||
                    !(await auth.activeFamily(actor, transaction))
                )
                    return false;
                await auth.updateRecent(actor.familyId, user.id, transaction);
                return true;
            });
        },
        async setPassword(actor, password, locale, userAgent) {
            if (!actor) return false;
            const passwordHash = await bcrypt.hash(password, 12);
            return db.transaction(transactionOptions, async transaction => {
                const user = await owner(actor.userId, transaction);
                if (
                    !user?.emailVerifiedAt ||
                    !recent((await auth.activeFamily(actor, transaction))?.authenticatedAt)
                )
                    return false;
                await user.update({ passwordHash }, { transaction });
                await auth.revoke({ userId: user.id }, transaction);
                await queries(db, transaction).rows(
                    'DELETE FROM auth_challenges WHERE user_id=$1 RETURNING purpose',
                    [user.id]
                );
                await securityEvent(user, 'password', randomUUID(), locale, transaction);
                return auth.issueFor(user, transaction, locale, userAgent);
            });
        }
    };
};
