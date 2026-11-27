module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                ALTER TABLE users
                    ADD COLUMN email varchar(254) UNIQUE,
                    ADD COLUMN email_verified_at timestamptz,
                    ADD COLUMN receive_messages boolean NOT NULL DEFAULT true,
                    ADD COLUMN profile_public boolean NOT NULL DEFAULT false,
                    ADD COLUMN display_name varchar(80),
                    ADD COLUMN bio varchar(500),
                    ADD CONSTRAINT users_account_credentials_check CHECK (
                        email IS NULL OR password_hash IS NOT NULL
                    ),
                    ADD CONSTRAINT users_email_format_check CHECK (
                        email IS NULL OR (email = lower(email) AND email = btrim(email)
                            AND position('@' IN email) > 1)
                    ),
                    ADD CONSTRAINT users_verified_email_check CHECK (
                        email_verified_at IS NULL OR email IS NOT NULL
                    );
                ALTER TABLE messages
                    ADD COLUMN read_at timestamptz,
                    ADD COLUMN archived_at timestamptz;
                CREATE INDEX messages_unread_idx ON messages (recipient_id)
                    WHERE read_at IS NULL AND archived_at IS NULL;
                CREATE INDEX refresh_sessions_active_user_idx ON refresh_sessions (user_id)
                    WHERE revoked_at IS NULL;
            `,
                { transaction }
            );
        });
    },

    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE users, messages, refresh_sessions IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM users WHERE email IS NOT NULL OR NOT receive_messages
                        OR profile_public OR display_name IS NOT NULL OR bio IS NOT NULL)
                        OR EXISTS (SELECT FROM messages WHERE read_at IS NOT NULL OR archived_at IS NOT NULL)
                        OR EXISTS (SELECT FROM refresh_sessions)
                    THEN
                        RAISE EXCEPTION 'Account and inbox rollback requires default account and message state.';
                    END IF;
                END $$;
                DROP INDEX messages_unread_idx, refresh_sessions_active_user_idx;
                ALTER TABLE messages DROP COLUMN read_at, DROP COLUMN archived_at;
                ALTER TABLE users DROP COLUMN email, DROP COLUMN email_verified_at,
                    DROP COLUMN receive_messages, DROP COLUMN profile_public,
                    DROP COLUMN display_name, DROP COLUMN bio;
            `,
                { transaction }
            );
        });
    }
};
