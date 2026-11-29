const { QueryTypes, Transaction } = require('sequelize');

const { accessible, fromPublic } = require('./replies');

const transactionOptions = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

module.exports = function moderationService(sequelize) {
    const select = (sql, bind, transaction) =>
        sequelize.query(sql, {
            bind,
            type: QueryTypes.SELECT,
            transaction
        });
    return {
        async allowed(actor) {
            const [role] = await select('SELECT 1 FROM admin_roles WHERE user_id = $1', [actor]);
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
        }
    };
};
