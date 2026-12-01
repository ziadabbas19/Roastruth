const { randomInt } = require('node:crypto');
const { Transaction, QueryTypes } = require('sequelize');
const { isReservedUsername } = require('../validations/profile');

async function lookupUsername(sequelize, username) {
    const [result] = await sequelize.query(
        `SELECT id FROM users WHERE casefold(username COLLATE pg_catalog.pg_unicode_fast) =
            casefold($1::text COLLATE pg_catalog.pg_unicode_fast)`,
        { bind: [username], type: QueryTypes.SELECT }
    );
    return result?.id;
}

/**
 * The plain address: the username, or the fallback the address trigger gives a name it cannot use.
 * The trigger always records a valid username's own address, so its presence tells the two apart.
 */
const plainSql = `CASE WHEN EXISTS(SELECT FROM public_addresses WHERE key = address_key(u.username) AND owner_id = u.id)
    THEN u.username ELSE 'u-' || left(replace(u.id::text, '-', ''), 12) END`;
/** An address no longer in use keeps its owner, so it is never given to anyone else. */
const retired = 'retired';
const suggestedEndings = ['friends', 'close', 'family', 'work', 'team', 'school', 'circle', 'private'];
const readCommitted = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

/** plain: the username link; legacy: a random ending from before custom endings; custom: the owner's ending. */
const linkKind = (handle, plain) =>
    handle === plain ? 'plain' : /~[0-9a-f]{8}$/.test(handle) ? 'legacy' : 'custom';

module.exports = function usernameService(sequelize, { User }, limits) {
    const select = (sql, bind, options = {}) =>
        sequelize.query(sql, { bind, type: QueryTypes.SELECT, plain: true, ...options });
    const current = (id, transaction, lock = '') =>
        select(
            `SELECT public_handle AS handle, public_link_id AS generation, ${plainSql} AS plain
             FROM users u WHERE id = $1 ${lock}`,
            [id],
            { transaction }
        );

    async function messageLink(id) {
        const { handle, plain } = await current(id);
        // Endings nobody else holds, other than the one in use.
        const free = await sequelize.query(
            `SELECT ending FROM unnest($1::text[]) WITH ORDINALITY AS e(ending, n)
             WHERE NOT EXISTS(SELECT FROM public_addresses WHERE key = address_key($2 || '~' || ending)
                AND (owner_id IS DISTINCT FROM $3 OR key = address_key($4)))
             ORDER BY n LIMIT 4`,
            { bind: [suggestedEndings, plain, id, handle], type: QueryTypes.SELECT }
        );
        return { handle, plain, kind: linkKind(handle, plain), suggestions: free.map(row => row.ending) };
    }

    /** Whether name~ending is free for this account, and whether choosing it brings back an old link. */
    async function checkLink(id, ending) {
        const { plain } = await current(id);
        const handle = plain + '~' + ending;
        const row = await select(
            `SELECT a.owner_id = $2 AS mine, a.generation = u.public_link_id AS active
             FROM public_addresses a JOIN users u ON u.id = $2 WHERE a.key = address_key($1)`,
            [handle, id]
        );
        return { handle, available: !row || row.mine, restores: Boolean(row?.mine && !row.active) };
    }

    /**
     * Makes name~ending, or the plain link when no ending is given, the only link that receives messages.
     * The plain link brings back the account's earlier usernames as redirects; other links stop working.
     */
    async function setLink(id, ending) {
        const changed = await sequelize
            .transaction(readCommitted, async transaction => {
                const { generation, plain } = await current(id, transaction, 'FOR UPDATE');
                const handle = ending ? plain + '~' + ending : plain;
                const run = (sql, bind) =>
                    sequelize.query(sql, { bind, type: QueryTypes.SELECT, transaction });
                await run(
                    `UPDATE public_addresses SET generation = CASE WHEN $3 AND position('~' IN key) = 0
                    THEN $2 ELSE $4 END WHERE owner_id = $1 RETURNING key`,
                    [id, generation, !ending, retired]
                );
                const [owned] = await run(
                    `INSERT INTO public_addresses VALUES(address_key($1), $2, $3) ON CONFLICT (key)
                 DO UPDATE SET generation = EXCLUDED.generation WHERE public_addresses.owner_id = EXCLUDED.owner_id
                 RETURNING key`,
                    [handle, id, generation]
                );
                // Someone else's address: the transaction rolls back and nothing changes.
                if (!owned) throw Object.assign(new Error('taken'), { taken: true });
                await run('UPDATE users SET public_handle = $2 WHERE id = $1 RETURNING id', [id, handle]);
                return true;
            })
            .catch(error => {
                if (error.taken) return false;
                throw error;
            });
        return changed ? messageLink(id) : null;
    }

    async function available(id, username) {
        const match = await lookupUsername(sequelize, username);
        if (match && match !== id) return false;
        const reserved = await sequelize.query(
            'SELECT a.owner_id=u.id AND a.generation=u.public_link_id AS owned FROM public_addresses a LEFT JOIN users u ON u.id=$2 WHERE a.key=address_key($1)',
            { bind: [username, id], type: QueryTypes.SELECT, plain: true }
        );
        return !reserved || reserved.owned === true;
    }
    async function change(id, username) {
        if (isReservedUsername(username)) return { status: 'reserved' };
        try {
            return await sequelize.transaction(
                { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
                async transaction => {
                    const user = await User.findByPk(id, { transaction, lock: true });
                    if (username === user.username) return { status: 'ok' };
                    const next =
                        user.usernameChangedAt &&
                        new Date(+user.usernameChangedAt + limits.usernameCooldownDays * 86400000);
                    if (next && next > new Date()) return { status: 'cooldown', next };
                    const link = user.publicHandle;
                    await user.update({ username, usernameChangedAt: new Date() }, { transaction });
                    // A new username moves the plain link; a link with an ending stays the one that works.
                    if (link.includes('~')) {
                        await sequelize.query(
                            `UPDATE public_addresses SET generation = $2 WHERE owner_id = $1
                                AND position('~' IN key) = 0 RETURNING key`,
                            { bind: [id, retired], type: QueryTypes.SELECT, transaction }
                        );
                        await sequelize.query('UPDATE users SET public_handle = $2 WHERE id = $1', {
                            bind: [id, link],
                            transaction
                        });
                    }
                    return { status: 'ok' };
                }
            );
        } catch (error) {
            if (error.name === 'SequelizeUniqueConstraintError') return { status: 'taken' };
            throw error;
        }
    }
    async function suggestions(username) {
        const base = username.slice(0, 59);
        const candidates = Array.from({ length: 6 }, () => base + '_' + randomInt(1000, 10000));
        const results = await Promise.all(
            [...new Set(candidates)].map(async candidate =>
                (await available(null, candidate)) ? candidate : null
            )
        );
        return results.filter(Boolean).slice(0, 3);
    }
    return { available, change, suggestions, messageLink, checkLink, setLink };
};

module.exports.lookupUsername = lookupUsername;
