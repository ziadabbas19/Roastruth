module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                CREATE TABLE moderators (
                    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
                    granted_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE TABLE message_reports (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    queue_position bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
                    source_message_id uuid NOT NULL UNIQUE,
                    reporter_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    content_snapshot text NOT NULL CHECK (char_length(content_snapshot) BETWEEN 1 AND 2000),
                    category text NOT NULL CHECK (category IN ('harassment', 'threats', 'hate', 'sexual', 'spam', 'other')),
                    description text CHECK (char_length(description) BETWEEN 1 AND 500),
                    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'dismissed')),
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX message_reports_status_idx ON message_reports (status, queue_position DESC);
                CREATE INDEX message_reports_reporter_idx ON message_reports (reporter_id);
                CREATE TABLE moderation_events (
                    report_id uuid PRIMARY KEY REFERENCES message_reports(id) ON DELETE RESTRICT,
                    moderator_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
                    decision text NOT NULL CHECK (decision IN ('reviewed', 'dismissed')),
                    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
                );
                CREATE INDEX moderation_events_moderator_idx ON moderation_events (moderator_id);
            `,
                { transaction }
            );
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE moderators, message_reports, moderation_events IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM moderators) OR EXISTS (SELECT FROM message_reports)
                        OR EXISTS (SELECT FROM moderation_events)
                    THEN
                        RAISE EXCEPTION 'Moderation rollback requires empty tables.';
                    END IF;
                END $$;
                DROP TABLE moderation_events, message_reports, moderators;
            `,
                { transaction }
            );
        });
    }
};
