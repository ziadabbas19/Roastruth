// Ordered before the unreleased admin console migration so the two stay independent.
module.exports = {
    async up({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
                ALTER TABLE replies ADD COLUMN slug text;
                UPDATE replies SET slug = left(replace(gen_random_uuid()::text, '-', ''), 12);
                ALTER TABLE replies
                    ALTER COLUMN slug SET DEFAULT left(replace(gen_random_uuid()::text, '-', ''), 12),
                    ALTER COLUMN slug SET NOT NULL,
                    ADD CONSTRAINT replies_slug_unique UNIQUE (slug),
                    ADD CONSTRAINT replies_slug_format CHECK (slug ~ '^[0-9a-f]{12}$');

                -- asker_key and sender_key are keyed hashes of a browser token, scoped to one thread
                -- and one recipient respectively. The token itself is never stored.
                ALTER TABLE messages
                    ADD COLUMN thread_id uuid REFERENCES messages(id) ON DELETE SET NULL,
                    ADD COLUMN asker_key bytea CHECK (octet_length(asker_key) = 32),
                    ADD COLUMN original_asker boolean NOT NULL DEFAULT false,
                    ADD COLUMN sender_key bytea CHECK (octet_length(sender_key) = 32);
                CREATE INDEX messages_thread_idx ON messages (thread_id) WHERE thread_id IS NOT NULL;

                CREATE TABLE sender_blocks (
                    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    sender_key bytea NOT NULL CHECK (octet_length(sender_key) = 32),
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    PRIMARY KEY (owner_id, sender_key)
                );
                ALTER TABLE users ADD COLUMN blocked_words text[] NOT NULL DEFAULT '{}'
                    CHECK (cardinality(blocked_words) <= 50);
                `,
                { transaction }
            )
        );
    },
    async down({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
                LOCK TABLE users, messages, replies, sender_blocks IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM messages WHERE thread_id IS NOT NULL) OR EXISTS (SELECT FROM sender_blocks)
                        OR EXISTS (SELECT FROM users WHERE cardinality(blocked_words) > 0)
                    THEN
                        RAISE EXCEPTION 'Rollback would discard follow-ups, sender blocks or blocked words.';
                    END IF;
                END $$;
                DROP TABLE sender_blocks;
                ALTER TABLE users DROP COLUMN blocked_words;
                ALTER TABLE messages DROP COLUMN thread_id, DROP COLUMN asker_key,
                    DROP COLUMN original_asker, DROP COLUMN sender_key;
                ALTER TABLE replies DROP COLUMN slug;
                `,
                { transaction }
            )
        );
    }
};
