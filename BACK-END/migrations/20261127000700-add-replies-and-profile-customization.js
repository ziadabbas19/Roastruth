module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE users IN SHARE MODE;
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM users GROUP BY casefold(username COLLATE pg_catalog.pg_unicode_fast) HAVING count(*) > 1
                    ) THEN
                        RAISE EXCEPTION 'Case-insensitive username collision. Resolve affected usernames explicitly before migrating.';
                    END IF;
                END $$;
                CREATE UNIQUE INDEX users_username_casefold_unique ON users
                    (casefold(username COLLATE pg_catalog.pg_unicode_fast));
                ALTER TABLE users ADD COLUMN username_changed_at timestamptz,
                    ADD COLUMN default_reply_visibility text NOT NULL DEFAULT 'private'
                        CHECK (default_reply_visibility IN ('public', 'private')),
                    ADD COLUMN avatar_key uuid UNIQUE,
                    ADD COLUMN facebook_url text,
                    ADD COLUMN x_url text,
                    ADD COLUMN instagram_url text,
                    ADD COLUMN snapchat_url text,
                    ADD COLUMN website_url text;

                ALTER TABLE messages ADD CONSTRAINT messages_id_recipient_unique UNIQUE (id, recipient_id);
                CREATE TABLE replies (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    message_id uuid NOT NULL UNIQUE,
                    owner_id uuid NOT NULL,
                    content text NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2500 AND content ~ '[^[:space:]]'),
                    visibility text NOT NULL DEFAULT 'private' CHECK (visibility IN ('public', 'private')),
                    public_reply_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
                    published_at timestamptz,
                    CONSTRAINT replies_message_owner_fk FOREIGN KEY (message_id, owner_id)
                        REFERENCES messages (id, recipient_id) ON DELETE CASCADE,
                    CHECK ((visibility = 'public') = (published_at IS NOT NULL)),
                    CHECK (updated_at >= created_at AND (published_at IS NULL OR published_at >= created_at))
                );
                CREATE INDEX replies_public_feed_idx ON replies (owner_id, published_at DESC, public_reply_id DESC)
                    WHERE visibility = 'public';
                `,
                { transaction }
            );
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE users, messages, replies IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM replies) OR EXISTS (SELECT FROM users WHERE
                        username_changed_at IS NOT NULL OR default_reply_visibility <> 'private' OR
                        num_nonnulls(avatar_key, facebook_url, x_url, instagram_url, snapchat_url, website_url) > 0)
                    THEN
                        RAISE EXCEPTION 'Reply and profile rollback requires empty reply and customization state.';
                    END IF;
                END $$;
                DROP TABLE replies;
                ALTER TABLE messages DROP CONSTRAINT messages_id_recipient_unique;
                ALTER TABLE users DROP COLUMN username_changed_at, DROP COLUMN default_reply_visibility,
                    DROP COLUMN avatar_key, DROP COLUMN facebook_url, DROP COLUMN x_url,
                    DROP COLUMN instagram_url, DROP COLUMN snapchat_url, DROP COLUMN website_url;
                DROP INDEX users_username_casefold_unique;
                `,
                { transaction }
            );
        });
    }
};
