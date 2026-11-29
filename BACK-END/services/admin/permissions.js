const roles = Object.freeze({
    super_admin: [
        'overview', 'analytics', 'live', 'users.read', 'users.email', 'users.manage', 'users.delete',
        'users.export', 'moderation.read', 'moderation.manage', 'library.read', 'library.manage',
        'duo', 'announcements.read', 'announcements.manage', 'announcements.send', 'email', 'storage.read',
        'storage.scan', 'system', 'flags.read', 'flags.manage', 'audit.read', 'audit.export', 'roles.manage'
    ],
    admin: [
        'overview', 'analytics', 'live', 'users.read', 'users.email', 'users.manage', 'users.export',
        'moderation.read', 'moderation.manage', 'library.read', 'library.manage', 'duo', 'announcements.read',
        'announcements.manage', 'announcements.send', 'email', 'storage.read', 'storage.scan', 'system',
        'flags.read', 'flags.manage', 'audit.read'
    ],
    moderator: ['overview', 'users.read', 'moderation.read', 'moderation.manage'],
    analyst: ['overview', 'analytics', 'duo']
});

const accessSql = `
    SELECT u.id,u.email_verified_at,u.password_hash,
        COALESCE(r.role,CASE WHEN m.user_id IS NOT NULL THEN 'moderator' END) AS role
    FROM users u LEFT JOIN admin_roles r ON r.user_id=u.id LEFT JOIN moderators m ON m.user_id=u.id
    WHERE u.id=$1 AND account_available(u.admin_status,u.suspended_until)
`;
const roleLock = 'SELECT pg_advisory_xact_lock(705411,1)';

function audit(query, { actor, action, target, reason, before, after, outcome = 'success' }) {
    return query.one(
        `INSERT INTO admin_audit(actor_id,action,target,reason,before_state,after_state,outcome)
         VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) RETURNING id`,
        [actor || null, action, target || null, reason || null, before || null, after || null, outcome]
    );
}

module.exports = { roles, accessSql, roleLock, audit };
