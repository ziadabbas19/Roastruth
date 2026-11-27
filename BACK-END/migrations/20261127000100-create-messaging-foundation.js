'use strict';

module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                CREATE TABLE users (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    username varchar(64) NOT NULL UNIQUE,
                    public_link_id varchar(36) NOT NULL UNIQUE DEFAULT gen_random_uuid()::text,
                    password_hash text,
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT users_username_check CHECK (
                        -- The legacy minimum counts a supplementary character as two UTF-16 units.
                        (char_length(username) >= 3 OR (char_length(username) = 2
                            AND greatest(ascii(username), ascii(right(username, 1))) > 65535))
                        AND username = btrim(username)
                        AND username ~ '[^[:space:]]'
                    ),
                    CONSTRAINT users_link_format CHECK (
                        public_link_id ~ '^([0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$'
                    )
                );

                CREATE TABLE messages (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    recipient_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    content text NOT NULL,
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    CONSTRAINT messages_content_check CHECK (
                        char_length(content) BETWEEN 1 AND 2000
                        AND (char_length(content) >= 2 OR ascii(content) > 65535)
                        AND content ~ '[^[:space:]]'
                    )
                );
                CREATE INDEX messages_inbox_idx ON messages (recipient_id, created_at DESC, id DESC);

                CREATE TABLE refresh_sessions (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    family_id uuid NOT NULL,
                    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    expires_at timestamptz NOT NULL CHECK (expires_at > created_at),
                    revoked_at timestamptz CHECK (revoked_at >= created_at)
                );
                CREATE UNIQUE INDEX sessions_active_family_idx ON refresh_sessions (family_id)
                    WHERE revoked_at IS NULL;
                CREATE INDEX sessions_user_idx ON refresh_sessions (user_id);
            `,
                { transaction }
            );
        });
    },

    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `LOCK TABLE users, messages, refresh_sessions IN ACCESS EXCLUSIVE MODE;
                 DO $$
                 BEGIN
                     IF EXISTS (SELECT FROM users) OR EXISTS (SELECT FROM messages)
                         OR EXISTS (SELECT FROM refresh_sessions) THEN
                         RAISE EXCEPTION 'Foundation rollback requires empty tables.';
                     END IF;
                 END $$;
                 DROP TABLE refresh_sessions; DROP TABLE messages; DROP TABLE users;`,
                { transaction }
            );
        });
    }
};
