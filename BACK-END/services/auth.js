const { createHash, randomBytes, randomUUID } = require('node:crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Op, Transaction } = require('sequelize');

const { lookupUsername } = require('./usernames');

const ACCESS_SECONDS = 5 * 60;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const BCRYPT_COST = 12;
const claims = { issuer: 'roastruth', audience: 'roastruth-api', algorithm: 'HS256' };
const sessionTransaction = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const hashToken = token => createHash('sha256').update(token).digest();
const dummyHash = bcrypt.hash(randomBytes(32).toString('base64url'), BCRYPT_COST);

module.exports = function createAuth(sequelize, { User, RefreshSession }, secret, onSecurity) {
    async function issue(userId, familyId, expiresAt, transaction, authenticatedAt) {
        const refresh = randomBytes(32).toString('base64url');
        await RefreshSession.create(
            {
                userId,
                familyId,
                tokenHash: hashToken(refresh),
                expiresAt,
                authenticatedAt
            },
            { transaction }
        );
        const access = jwt.sign({ sid: familyId }, secret, {
            ...claims,
            subject: userId,
            expiresIn: ACCESS_SECONDS
        });
        return { access, refresh, expiresAt };
    }

    async function withRefresh(token, action) {
        if (!/^[A-Za-z0-9_-]{43}$/.test(token || '')) return null;
        const tokenHash = hashToken(token);
        // Lock by user and read again with a fresh snapshot after a concurrent rotation commits.
        return sequelize.transaction(sessionTransaction, async transaction => {
            const match = await RefreshSession.findOne({ where: { tokenHash }, transaction });
            if (!match) return null;
            if (!(await User.findByPk(match.userId, { transaction, lock: true }))) return null;
            const current = await RefreshSession.findByPk(match.id, { transaction });
            return current ? action(current, transaction) : null;
        });
    }

    async function revoke(where, transaction) {
        await RefreshSession.update(
            { revokedAt: new Date() },
            {
                where: { ...where, revokedAt: null },
                transaction
            }
        );
    }

    async function issueFor(user, transaction, locale) {
        const familyId = randomUUID();
        const sent = await issue(
            user.id,
            familyId,
            new Date(Date.now() + SESSION_MS),
            transaction,
            new Date()
        );
        await onSecurity?.(user, 'login', familyId, locale, transaction);
        return {
            ...sent,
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
        const active = await RefreshSession.findOne({
            attributes: ['authenticatedAt'],
            where: {
                userId: payload.sub,
                familyId: payload.sid,
                revokedAt: null,
                expiresAt: { [Op.gt]: new Date() }
            }
        });
        return active
            ? { userId: payload.sub, familyId: payload.sid, authenticatedAt: active.authenticatedAt }
            : null;
    }

    return {
        issueFor,
        activeSession,
        revoke,
        activeFamily({ userId, familyId }, transaction) {
            return RefreshSession.findOne({
                where: { userId, familyId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
                transaction
            });
        },
        updateRecent(familyId, userId, transaction) {
            return RefreshSession.update(
                { authenticatedAt: new Date() },
                {
                    where: { familyId, userId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
                    transaction
                }
            );
        },
        async register({ username, email, password }, after) {
            const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
            try {
                return await sequelize.transaction(sessionTransaction, async transaction => {
                    const user = await User.create({ username, email, passwordHash }, { transaction });
                    await after?.(user, transaction);
                    return user.id;
                });
            } catch (error) {
                if (error.name !== 'SequelizeUniqueConstraintError') throw error;
            }
        },

        async login({ username, email, password, locale }) {
            const usernameId = email ? null : await lookupUsername(sequelize, username);
            const account = email
                ? await User.unscoped().findOne({ where: { email } })
                : usernameId
                  ? await User.unscoped().findByPk(usernameId)
                  : null;
            const valid = await bcrypt.compare(password, account?.passwordHash || (await dummyHash));
            if (!valid || !account?.passwordHash || !account.email) return null;

            return sequelize.transaction(sessionTransaction, async transaction => {
                const user = await User.unscoped().findByPk(account.id, { transaction, lock: true });
                if (
                    !user ||
                    user.passwordHash !== account.passwordHash ||
                    (!email && user.username !== account.username)
                )
                    return null;
                return issueFor(user, transaction, locale);
            });
        },

        rotate(token) {
            return withRefresh(token, async (session, transaction) => {
                if (session.expiresAt <= new Date()) return null;
                if (session.revokedAt) {
                    await revoke({ userId: session.userId, familyId: session.familyId }, transaction);
                    return null;
                }
                await session.update({ revokedAt: new Date() }, { transaction });
                return issue(
                    session.userId,
                    session.familyId,
                    session.expiresAt,
                    transaction,
                    session.authenticatedAt
                );
            });
        },

        logout(token) {
            return withRefresh(token, (session, transaction) =>
                revoke({ userId: session.userId, familyId: session.familyId }, transaction)
            );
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
