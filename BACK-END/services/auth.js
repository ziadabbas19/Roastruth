const { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Op, QueryTypes, Transaction, literal } = require('sequelize');

const { lookupUsername } = require('./usernames');
const { loginEmail, legacyUsername } = require('../validations/auth');
const sessionDevice = require('./session-device');
const { staffSessionMs, staffSql } = require('./admin/permissions');

const ACCESS_SECONDS = 15 * 60;
const SESSION_MS = 60 * 24 * 60 * 60 * 1000;
const REFRESH_GRACE_MS = 45_000;
const ACTIVITY_INTERVAL_MS = 5 * 60_000;
const BCRYPT_COST = 12;
const claims = { issuer: 'roastruth', audience: 'roastruth-api', algorithm: 'HS256' };
const sessionTransaction = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const hashToken = token => createHash('sha256').update(token).digest();
const newToken = () => randomBytes(32).toString('base64url');
const validToken = token => /^[A-Za-z0-9_-]{43}$/.test(token || '');
const dummyHash = bcrypt.hash(newToken(), BCRYPT_COST);
const available = literal('auth_account_available("User")');

module.exports = function createAuth(sequelize, { User, RefreshSession }, secret, onSecurity) {
    const tokenRows = RefreshSession.unscoped();
    const familyOf = ({ userId, familyId }) => ({ userId, familyId });
    const activeWhere = where => ({ ...where, revokedAt: null, expiresAt: { [Op.gt]: new Date() } });
    const activeFamily = (actor, transaction) =>
        RefreshSession.findOne({ where: activeWhere(familyOf(actor)), transaction });
    const account = (id, transaction) =>
        User.findOne({ attributes: ['id'], where: { id, [Op.and]: available }, transaction, lock: true });
    const isStaff = async (userId, transaction) =>
        (await sequelize.query(staffSql, { bind: [userId], type: QueryTypes.SELECT, transaction })).length >
        0;
    /** Staff sign-ins end 30 days after signing in, whatever the session's own deadline. */
    const sessionEnd = async (session, transaction) =>
        (await isStaff(session.userId, transaction))
            ? new Date(Math.min(+session.expiresAt, +session.startedAt + staffSessionMs))
            : session.expiresAt;

    function credentials(session, refresh, binding) {
        const expiresIn = Math.min(ACCESS_SECONDS, Math.floor((+session.expiresAt - Date.now()) / 1000));
        const access = jwt.sign({ sid: session.familyId }, secret, {
            ...claims,
            jwtid: session.id,
            subject: session.userId,
            expiresIn
        });
        return { access, refresh, binding, expiresAt: session.expiresAt, accessMaxAge: expiresIn * 1000 };
    }

    function successor(token, id) {
        // A retry can reproduce the exact successor across workers without storing a bearer token.
        return createHmac('sha256', secret)
            .update('roastruth:refresh:v1:' + id + ':' + token)
            .digest('base64url');
    }

    async function withRefresh(token, action) {
        if (!validToken(token)) return null;
        const tokenHash = hashToken(token);
        return sequelize.transaction(sessionTransaction, async transaction => {
            const match = await RefreshSession.findOne({ where: { tokenHash }, transaction });
            if (!match || !(await account(match.userId, transaction))) return null;
            // Lock the account before rereading so rotation and revocation share the same ordering.
            const current = await tokenRows.findByPk(match.id, { transaction });
            return current ? action(current, transaction) : null;
        });
    }

    async function revoke(where, transaction) {
        const [count] = await RefreshSession.update(
            { revokedAt: new Date() },
            { where: { ...where, revokedAt: null }, transaction }
        );
        return count;
    }

    async function issueFor(user, transaction, locale, userAgent) {
        if (!(await account(user.id, transaction))) return null;
        const now = new Date();
        const binding = newToken();
        const refresh = newToken();
        const session = await RefreshSession.create(
            {
                userId: user.id,
                familyId: randomUUID(),
                tokenHash: hashToken(refresh),
                deviceHash: hashToken(binding),
                device: sessionDevice(userAgent),
                createdAt: now,
                startedAt: now,
                lastActiveAt: now,
                acknowledgedAt: now,
                authenticatedAt: now,
                expiresAt: new Date(
                    +now + ((await isStaff(user.id, transaction)) ? staffSessionMs : SESSION_MS)
                )
            },
            { transaction }
        );
        await onSecurity?.(user, 'login', session.familyId, locale, transaction);
        return {
            ...credentials(session, refresh, binding),
            profile: {
                id: user.id,
                username: user.username,
                link: '/' + encodeURIComponent(user.publicHandle),
                publicLinkId: user.publicLinkId
            }
        };
    }

    async function activeSession(token) {
        let payload;
        try {
            payload = jwt.verify(token, secret, {
                issuer: claims.issuer,
                audience: claims.audience,
                algorithms: [claims.algorithm]
            });
        } catch {
            return null;
        }
        const actor = { userId: payload.sub, familyId: payload.sid };
        const active = await activeFamily(actor);
        if (!active) return null;
        const now = new Date();
        const acknowledge = active.id === payload.jti && !active.acknowledgedAt;
        if (acknowledge || +now - +active.lastActiveAt >= ACTIVITY_INTERVAL_MS) {
            await sequelize.transaction(sessionTransaction, transaction =>
                RefreshSession.update(
                    { lastActiveAt: now, ...(acknowledge && { acknowledgedAt: now }) },
                    {
                        where: {
                            id: active.id,
                            revokedAt: null,
                            ...(acknowledge
                                ? { acknowledgedAt: null }
                                : { lastActiveAt: active.lastActiveAt })
                        },
                        transaction
                    }
                )
            );
        }
        return { ...actor, authenticatedAt: active.authenticatedAt };
    }

    return {
        issueFor,
        activeSession,
        revoke,
        activeFamily,
        /** The account this browser signed in to, even once its short access token has expired. */
        async accountOf(refresh) {
            if (!validToken(refresh)) return null;
            const session = await tokenRows.findOne({
                attributes: ['userId'],
                where: { tokenHash: hashToken(refresh) }
            });
            return session?.userId ?? null;
        },
        updateRecent(familyId, userId, transaction) {
            return RefreshSession.update(
                { authenticatedAt: new Date() },
                { where: activeWhere({ familyId, userId }), transaction }
            );
        },
        async sessions(actor) {
            const rows = await RefreshSession.findAll({
                where: activeWhere({ userId: actor.userId }),
                order: [
                    ['lastActiveAt', 'DESC'],
                    ['familyId', 'ASC']
                ]
            });
            return rows.map(row => ({
                id: row.familyId,
                device: row.device,
                current: row.familyId === actor.familyId,
                createdAt: row.startedAt,
                expiresAt: row.expiresAt,
                lastActiveAt: row.lastActiveAt
            }));
        },
        async revokeDevice(actor, familyId) {
            return sequelize.transaction(sessionTransaction, async transaction => {
                if (!(await account(actor.userId, transaction)) || !(await activeFamily(actor, transaction)))
                    return null;
                return revoke(
                    activeWhere({
                        userId: actor.userId,
                        familyId: familyId || { [Op.ne]: actor.familyId }
                    }),
                    transaction
                );
            });
        },
        async register({ username, email, password, locale }, after, userAgent) {
            const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
            return sequelize.transaction(sessionTransaction, async transaction => {
                const user = await User.create(
                    { username, pendingEmail: email, passwordHash },
                    { transaction }
                );
                await after?.(user, transaction);
                return issueFor(user, transaction, locale, userAgent);
            });
        },

        async login({ username, email, identifier, password, locale }, userAgent) {
            const address = loginEmail.validate(identifier || email || '');
            const name = legacyUsername.validate(identifier || username || '');
            const byEmail =
                !address.error && !username
                    ? await User.unscoped().findOne({ where: { email: address.value } })
                    : null;
            // Pre-existing usernames can contain @. Check both candidates so these accounts can still sign in.
            const usernameId = !email && !name.error ? await lookupUsername(sequelize, name.value) : null;
            const byName =
                usernameId === byEmail?.id
                    ? byEmail
                    : usernameId
                      ? await User.unscoped().findByPk(usernameId)
                      : null;
            const verified = async user => {
                const matches = await bcrypt.compare(password, user?.passwordHash || (await dummyHash));
                return matches && user?.passwordHash && (user.email || user.pendingEmail) ? user : null;
            };
            const emailMatch = email || (identifier && !address.error) ? await verified(byEmail) : null;
            const nameMatch = email
                ? null
                : byName && byName === byEmail
                  ? emailMatch
                  : await verified(byName);
            if (emailMatch && nameMatch && emailMatch.id !== nameMatch.id) return null;
            const candidate = emailMatch || nameMatch;
            if (!candidate) return null;

            return sequelize.transaction(sessionTransaction, async transaction => {
                const user = await User.unscoped().findByPk(candidate.id, { transaction, lock: true });
                if (
                    !user ||
                    user.passwordHash !== candidate.passwordHash ||
                    (emailMatch ? user.email !== address.value : user.username !== candidate.username)
                )
                    return null;
                return issueFor(user, transaction, locale, userAgent);
            });
        },

        rotate(token, binding, userAgent) {
            const bindingHash = validToken(binding) ? hashToken(binding) : null;
            return withRefresh(token, async (session, transaction) => {
                const now = new Date();
                const family = familyOf(session);
                const ends = await sessionEnd(session, transaction);
                if (ends <= now) {
                    // A staff sign-in past its limit ends for good, not only for this refresh.
                    if (session.expiresAt > now) await revoke(family, transaction);
                    return null;
                }
                const browserMatches = hash => hash && bindingHash && timingSafeEqual(hash, bindingHash);
                if (session.revokedAt) {
                    const current =
                        session.successorId &&
                        (await tokenRows.findOne({
                            where: activeWhere({ ...family, id: session.successorId }),
                            transaction
                        }));
                    if (
                        current &&
                        browserMatches(current.deviceHash) &&
                        (!current.acknowledgedAt || +now - +current.acknowledgedAt <= REFRESH_GRACE_MS)
                    ) {
                        // Until the successor is seen, a lost response can be recovered by this browser.
                        // After acknowledgement only the short overlap for requests in flight remains.
                        return credentials(current, successor(token, current.id), binding);
                    }
                    if (!session.deviceHash && current && +now - +session.revokedAt <= REFRESH_GRACE_MS)
                        return { pending: true };
                    if (
                        !current &&
                        session.successorId &&
                        browserMatches(session.deviceHash) &&
                        +now - +session.revokedAt <= REFRESH_GRACE_MS
                    )
                        return { pending: true };
                    await revoke(family, transaction);
                    return null;
                }
                if (session.deviceHash && !browserMatches(session.deviceHash)) {
                    await revoke(family, transaction);
                    return null;
                }
                // Keep a successor stable briefly so delayed parallel responses cannot overwrite newer cookies.
                if (
                    session.deviceHash &&
                    +session.createdAt !== +session.startedAt &&
                    +now - +session.createdAt <= REFRESH_GRACE_MS
                )
                    return credentials(session, token, binding);
                const id = randomUUID();
                const refresh = successor(token, id);
                const nextBinding = session.deviceHash ? binding : newToken();
                await session.update({ revokedAt: now, successorId: id }, { transaction });
                const next = await RefreshSession.create(
                    {
                        id,
                        ...family,
                        tokenHash: hashToken(refresh),
                        deviceHash: hashToken(nextBinding),
                        device: session.device || sessionDevice(userAgent),
                        createdAt: now,
                        startedAt: session.startedAt,
                        lastActiveAt: now,
                        expiresAt: ends,
                        authenticatedAt: session.authenticatedAt
                    },
                    { transaction }
                );
                return credentials(next, refresh, nextBinding);
            });
        },

        logout(token, binding) {
            return withRefresh(token, (session, transaction) => {
                if (
                    session.deviceHash &&
                    (!validToken(binding) || !timingSafeEqual(session.deviceHash, hashToken(binding)))
                )
                    return null;
                return revoke(familyOf(session), transaction);
            });
        },

        async logoutAll(userId) {
            await sequelize.transaction(sessionTransaction, async transaction => {
                await User.findByPk(userId, { transaction, lock: true });
                await revoke({ userId }, transaction);
            });
        },

        async authenticate(token) {
            return (await activeSession(token))?.userId ?? null;
        }
    };
};
