const { QueryTypes, Transaction } = require('sequelize');

const transactionOptions = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const summary = 'id, category, status, created_at AS "createdAt"';

module.exports = function moderationService(sequelize) {
    const select = (sql, bind, transaction) =>
        sequelize.query(sql, {
            bind,
            type: QueryTypes.SELECT,
            transaction
        });
    async function asModerator(actor, operation) {
        return sequelize.transaction(transactionOptions, async transaction => {
            const [role] = await select(
                'SELECT user_id FROM moderators WHERE user_id = $1 FOR SHARE',
                [actor],
                transaction
            );
            return role ? operation(transaction) : null;
        });
    }
    return {
        report(owner, messageId, { category, description }) {
            return sequelize.transaction(transactionOptions, async transaction => {
                const [result] = await select(
                    `
                WITH owned AS (
                    SELECT id, content FROM messages WHERE id = $1 AND recipient_id = $2 FOR KEY SHARE
                ), inserted AS (
                    INSERT INTO message_reports (source_message_id, reporter_id, content_snapshot, category, description)
                    SELECT id, $2, content, $3, $4 FROM owned
                    ON CONFLICT (source_message_id) DO NOTHING RETURNING id
                )
                SELECT EXISTS (SELECT 1 FROM owned) AS owned, (SELECT id FROM inserted) AS id
                `,
                    [messageId, owner, category, description || null],
                    transaction
                );
                return result;
            });
        },
        queue(actor, { status, cursor, limit }) {
            return asModerator(actor, async transaction => {
                const rows = await select(
                    `
                    SELECT ${summary} FROM message_reports
                    WHERE ($1::text IS NULL OR status = $1)
                        AND ($2::uuid IS NULL OR queue_position < (SELECT queue_position FROM message_reports WHERE id = $2))
                    ORDER BY queue_position DESC LIMIT $3
                `,
                    [status === 'all' ? null : status, cursor || null, limit + 1],
                    transaction
                );
                const reports = rows.slice(0, limit);
                return { reports, nextCursor: rows.length > limit ? reports.at(-1).id : null };
            });
        },
        detail(actor, id) {
            return asModerator(actor, async transaction => {
                const [report] = await select(
                    `
                    SELECT ${summary}, content_snapshot AS content, description
                    FROM message_reports WHERE id = $1
                `,
                    [id],
                    transaction
                );
                return { report: report || null };
            });
        },
        decide(actor, id, decision) {
            return asModerator(actor, async transaction => {
                const [result] = await select(
                    `
                    WITH changed AS (
                        UPDATE message_reports SET status = $2
                        WHERE id = $1 AND status = 'pending' RETURNING id
                    ), event AS (
                        INSERT INTO moderation_events (report_id, moderator_id, decision)
                        SELECT id, $3, $2 FROM changed RETURNING report_id
                    )
                    SELECT EXISTS (SELECT 1 FROM event) AS updated,
                        EXISTS (SELECT 1 FROM message_reports WHERE id = $1) AS found
                `,
                    [id, decision, actor],
                    transaction
                );
                return result;
            });
        }
    };
};
