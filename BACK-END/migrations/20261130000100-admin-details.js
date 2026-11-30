// Additive indexes for admin search, user details and overview ranges. Rollback only drops them.
const indexes = [
    [
        'admin_users_display_name',
        'users (lower(display_name) text_pattern_ops) WHERE display_name IS NOT NULL'
    ],
    ['admin_users_email', 'users (email text_pattern_ops) WHERE email IS NOT NULL'],
    ['admin_users_pending_email', 'users (pending_email text_pattern_ops) WHERE pending_email IS NOT NULL'],
    ['admin_replies_owner', 'replies (owner_id, created_at)'],
    ['admin_refresh_user_activity', 'refresh_sessions (user_id, last_active_at DESC)'],
    ['admin_refresh_created', 'refresh_sessions (created_at)'],
    ['admin_refresh_activity', 'refresh_sessions (last_active_at)'],
    // Finds a staff member's recent email views so repeats aren't logged again.
    ['admin_audit_actor_action', 'admin_audit (actor_id, action, created_at DESC)']
];

module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(indexes.map(([name, on]) => `CREATE INDEX ${name} ON ${on};`).join('\n'), {
                transaction
            })
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(`DROP INDEX ${indexes.map(([name]) => name).join(', ')};`, { transaction })
        )
};
