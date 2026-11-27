module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                ALTER TABLE messages ADD COLUMN public_restricted_at timestamptz;
                ALTER TABLE message_reports ALTER COLUMN source_message_id DROP NOT NULL,
                    DROP CONSTRAINT message_reports_category_check,
                    ADD COLUMN source_reply_id uuid,
                    ADD COLUMN public_source_message_id uuid,
                    ADD COLUMN reply_snapshot text CHECK (char_length(reply_snapshot) BETWEEN 1 AND 2500),
                    ADD CONSTRAINT message_reports_target_check CHECK (
                        (source_message_id IS NOT NULL AND num_nonnulls(source_reply_id, public_source_message_id, reply_snapshot) = 0)
                        OR (source_message_id IS NULL AND num_nonnulls(source_reply_id, public_source_message_id, reply_snapshot) = 3)
                    ),
                    ADD CONSTRAINT message_reports_category_check CHECK (
                        category IN ('harassment','threats','hate','sexual','spam','other')
                        OR (source_reply_id IS NOT NULL AND category IN ('privacy','impersonation'))
                    ),
                    ADD CONSTRAINT message_reports_public_duplicate UNIQUE (source_reply_id, reporter_id);
                ALTER TABLE moderation_events DROP CONSTRAINT moderation_events_decision_check,
                    ADD CONSTRAINT moderation_events_decision_check
                        CHECK (decision IN ('reviewed', 'dismissed', 'restricted'));
                `,
                { transaction }
            );
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE messages, message_reports, moderation_events IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM message_reports WHERE source_reply_id IS NOT NULL)
                        OR EXISTS (SELECT FROM messages WHERE public_restricted_at IS NOT NULL)
                    THEN
                        RAISE EXCEPTION 'Public moderation rollback requires empty public report state.';
                    END IF;
                END $$;
                ALTER TABLE moderation_events DROP CONSTRAINT moderation_events_decision_check,
                    ADD CONSTRAINT moderation_events_decision_check CHECK (decision IN ('reviewed', 'dismissed'));
                ALTER TABLE message_reports DROP CONSTRAINT message_reports_target_check,
                    DROP CONSTRAINT message_reports_category_check,
                    DROP COLUMN source_reply_id, DROP COLUMN public_source_message_id, DROP COLUMN reply_snapshot,
                    ALTER COLUMN source_message_id SET NOT NULL,
                    ADD CONSTRAINT message_reports_category_check CHECK (
                        category IN ('harassment','threats','hate','sexual','spam','other')
                    );
                ALTER TABLE messages DROP COLUMN public_restricted_at;
                `,
                { transaction }
            );
        });
    }
};
