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

module.exports = function usernameService(sequelize, { User }, limits) {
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
                    await user.update({ username, usernameChangedAt: new Date() }, { transaction });
                    return { status: 'ok' };
                }
            );
        } catch (error) {
            if (error.name === 'SequelizeUniqueConstraintError') return { status: 'taken' };
            throw error;
        }
    }
    return { available, change };
};

module.exports.lookupUsername = lookupUsername;
