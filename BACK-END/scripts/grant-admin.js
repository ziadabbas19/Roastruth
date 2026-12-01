// Grants a staff role from the server shell. The admin console never grants the first owner.
//   node scripts/grant-admin.js <username> [owner|admin|moderator]
//   node scripts/grant-admin.js --reset-mfa <username>
const path = require('node:path');
const { Sequelize, Transaction } = require('sequelize');
const databaseConfig = require('../config/database');
const { queries } = require('../services/product-db');
const { audit, roleLock, limitStaffSessions } = require('../services/admin/permissions');

const usage = 'Usage: grant-admin.js <username> [owner|admin|moderator] | --reset-mfa <username>';

async function grantAdmin(env, args) {
    const reset = args[0] === '--reset-mfa';
    const [username, role = 'owner'] = reset ? args.slice(1) : args;
    if (!username || !['owner', 'admin', 'moderator'].includes(role)) throw new Error(usage);
    const db = new Sequelize(databaseConfig(env));
    try {
        const options = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
        return await db.transaction(options, async transaction => {
            const q = queries(db, transaction);
            await q.one(roleLock);
            const user = await q.one(
                `SELECT u.id, u.email_verified_at IS NOT NULL AS verified, u.password_hash IS NOT NULL AS password, r.role
                 FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                 WHERE lower(u.username) = lower($1) FOR UPDATE OF u`,
                [username]
            );
            if (!user) throw new Error('No account uses that username.');
            const log = {
                action: reset ? 'cli.mfa.reset' : 'cli.grant',
                target: 'user:' + user.id,
                reason: 'cli'
            };
            if (reset) {
                if (!user.role) throw new Error('That account has no staff role.');
                await q.rows('DELETE FROM admin_factors WHERE user_id = $1 RETURNING user_id', [user.id]);
                await q.rows('DELETE FROM admin_recovery_codes WHERE user_id = $1 RETURNING user_id', [
                    user.id
                ]);
                await q.rows('DELETE FROM admin_sessions WHERE user_id = $1 RETURNING user_id', [user.id]);
                await audit(q, log);
                return 'Two-step verification was reset. The account enrolls again on its next visit to the admin console.';
            }
            if (!user.verified) throw new Error('The account needs a verified email address first.');
            if (!user.password) throw new Error('The account needs a password for admin re-authentication.');
            await q.one(
                `INSERT INTO admin_roles (user_id, role) VALUES ($1, $2)
                 ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, granted_by = NULL, granted_at = now()
                 RETURNING user_id`,
                [user.id, role]
            );
            if (!user.role) await q.rows(limitStaffSessions, [user.id]);
            await audit(q, { ...log, before: { role: user.role }, after: { role } });
            return `Granted ${role}. Sign in and open /en/admin or /ar/admin to set up two-step verification.`;
        });
    } finally {
        await db.close();
    }
}

if (require.main === module) {
    if (process.env.NODE_ENV !== 'test')
        require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
    grantAdmin(process.env, process.argv.slice(2))
        .then(message => console.info(message))
        .catch(error => {
            console.error(error.original ? 'The database rejected the change.' : error.message);
            process.exitCode = 1;
        });
}

module.exports = grantAdmin;
