module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        CREATE TABLE notification_preferences (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            preferences jsonb NOT NULL, locale text NOT NULL
        );
        CREATE TABLE notifications (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            category text NOT NULL CHECK (category IN ('message','response','duo','security')),
            dedupe text NOT NULL, target uuid, created_at timestamptz NOT NULL DEFAULT now(),
            read_at timestamptz, UNIQUE(user_id,dedupe)
        );
        CREATE INDEX notification_history ON notifications(user_id,created_at DESC,id DESC);
        CREATE INDEX notification_unread ON notifications(user_id) WHERE read_at IS NULL;
        CREATE INDEX notification_retention ON notifications(created_at);
        CREATE TABLE push_devices (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            family_id uuid NOT NULL, endpoint text NOT NULL UNIQUE, p256dh text NOT NULL, auth text NOT NULL,
            label text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX push_devices_owner ON push_devices(user_id);
    `,
                { transaction }
            )
        ),
    down: ({ sequelize }) => sequelize.query('DROP TABLE push_devices,notifications,notification_preferences')
};
