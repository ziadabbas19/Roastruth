const moderator = ['overview', 'users.read', 'users.content', 'reports.read', 'reports.manage'];
const admin = [
    ...moderator,
    'users.email',
    'users.manage',
    'library.manage',
    'team.read',
    'team.manage',
    'audit.read',
    'system.read'
];
// Full email addresses are shown to admins and owners; only owners export the account list.
const roles = Object.freeze({ owner: [...admin, 'users.export'], admin, moderator });
const rank = Object.freeze({ owner: 3, admin: 2, moderator: 1 });

// Staff need a verified address so an account can't be claimed through an unconfirmed email.
const accessSql = `
    SELECT u.id, u.username, u.email_verified_at, u.password_hash, r.role
    FROM users u JOIN admin_roles r ON r.user_id = u.id
    WHERE u.id = $1 AND u.email_verified_at IS NOT NULL
        AND (u.admin_status = 'active' OR u.suspended_until <= now())
`;
const roleLock = 'SELECT pg_advisory_xact_lock(705411, 1)';

function audit(query, { actor, action, target, reason, before, after, outcome = 'success' }) {
    const json = value => (value === undefined || value === null ? null : JSON.stringify(value));
    return query.one(
        `INSERT INTO admin_audit (actor_id, action, target, reason, before_state, after_state, outcome)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7) RETURNING id`,
        [actor || null, action, target || null, reason || null, json(before), json(after), outcome]
    );
}

module.exports = { roles, rank, accessSql, roleLock, audit };
