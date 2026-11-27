const { QueryTypes, Transaction } = require('sequelize');

const { accessible, fromPublic } = require('./replies');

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
        async allowed(actor) {
            const [role] = await select('SELECT 1 FROM moderators WHERE user_id = $1', [actor]);
            return Boolean(role);
        },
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
        reportPublic(actor, publicId, { category, description }) {
            return sequelize.transaction(transactionOptions, async transaction => {
                const [message] = await select(
                    `SELECT m.id ${fromPublic}
                     WHERE r.public_reply_id = $1 AND ${accessible} FOR UPDATE OF m`,
                    [publicId],
                    transaction
                );
                if (!message) return { accessible: false };
                const [snapshot] = await select(
                    `SELECT r.id, m.content AS question, r.content AS answer ${fromPublic}
                     WHERE r.public_reply_id = $1 AND ${accessible} FOR SHARE OF u`,
                    [publicId],
                    transaction
                );
                if (!snapshot) return { accessible: false };
                const [report] = await select(
                    `WITH inserted AS (
                        INSERT INTO message_reports (source_reply_id, public_source_message_id, reporter_id,
                            content_snapshot, reply_snapshot, category, description)
                        VALUES ($1, $2, $3, $4, $5, $6, $7)
                        ON CONFLICT (source_reply_id, reporter_id) DO NOTHING RETURNING id
                     ) SELECT id FROM inserted`,
                    [
                        snapshot.id,
                        message.id,
                        actor,
                        snapshot.question,
                        snapshot.answer,
                        category,
                        description || null
                    ],
                    transaction
                );
                return { accessible: true, id: report?.id };
            });
        },
        queue(actor, { status, cursor, limit }) {
            return asModerator(actor, async transaction => {
                const rows = await select(
                    `
                    SELECT ${summary}, source_reply_id IS NOT NULL AS public FROM message_reports
                    WHERE ($1::text IS NULL OR status = $1)
                        AND ($2::uuid IS NULL OR queue_position < (SELECT queue_position FROM message_reports WHERE id = $2))
                    ORDER BY queue_position DESC LIMIT $3
                `,
                    [status === 'all' ? null : status, cursor || null, limit + 1],
                    transaction
                );
                const reports = rows
                    .slice(0, limit)
                    .map(({ public: isPublic, ...row }) =>
                        isPublic ? { ...row, target: 'publicReply' } : row
                    );
                return { reports, nextCursor: rows.length > limit ? reports.at(-1).id : null };
            });
        },
        detail(actor, id) {
            return asModerator(actor, async transaction => {
                const [report] = await select(
                    `
                    SELECT ${summary}, content_snapshot AS content, description, reply_snapshot AS "replySnapshot"
                    FROM message_reports WHERE id = $1
                `,
                    [id],
                    transaction
                );
                if (!report) return { report: null };
                const { replySnapshot, ...row } = report;
                return {
                    report: replySnapshot === null ? row : { ...row, target: 'publicReply', replySnapshot }
                };
            });
        },
        decide(actor, id, decision) {
            return asModerator(actor, async transaction => {
                const [report] = await select(
                    `SELECT status, public_source_message_id AS "messageId"
                     FROM message_reports WHERE id = $1 FOR UPDATE`,
                    [id],
                    transaction
                );
                if (!report) return { found: false };
                if (report.status !== 'pending') return { found: true, updated: false };
                if (decision === 'restricted') {
                    if (!report.messageId) return { invalid: true };
                    await sequelize.query(
                        `UPDATE messages SET public_restricted_at = COALESCE(public_restricted_at, clock_timestamp())
                         WHERE id = $1`,
                        { bind: [report.messageId], transaction }
                    );
                    await sequelize.query(
                        `UPDATE replies SET visibility = 'private', published_at = NULL,
                            updated_at = GREATEST(updated_at, clock_timestamp())
                         WHERE message_id = $1 AND visibility = 'public'`,
                        { bind: [report.messageId], transaction }
                    );
                }
                await sequelize.query(
                    `WITH changed AS (
                        UPDATE message_reports SET status = $2 WHERE id = $1 RETURNING id
                     ) INSERT INTO moderation_events (report_id, moderator_id, decision)
                        SELECT id, $3, $4 FROM changed`,
                    {
                        bind: [id, decision === 'restricted' ? 'reviewed' : decision, actor, decision],
                        transaction
                    }
                );
                return { found: true, updated: true };
            });
        }
    };
};
