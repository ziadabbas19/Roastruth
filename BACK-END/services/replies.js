const { QueryTypes, Transaction } = require('sequelize');

const transactionOptions = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const replyView = alias => `jsonb_build_object(
    'content', ${alias}.content, 'visibility', ${alias}.visibility,
    'publicReplyId', CASE WHEN ${alias}.visibility = 'public' THEN ${alias}.public_reply_id END,
    'createdAt', ${alias}.created_at, 'updatedAt', ${alias}.updated_at, 'publishedAt', ${alias}.published_at
)`;
const accessible = "u.profile_public AND r.visibility = 'public' AND m.public_restricted_at IS NULL";
const fromPublic = `
    FROM replies r JOIN messages m ON m.id = r.message_id JOIN users u ON u.id = r.owner_id
`;
const promptJoins = `
    LEFT JOIN question_responses qr ON qr.message_id = m.id
    LEFT JOIN prompt_links p ON p.id = qr.prompt_id
`;
const publicFields = `
    r.public_reply_id AS "publicReplyId", m.content AS question, r.content AS answer,
    p.snapshot->'question' AS "promptQuestion",
    r.published_at AS "publishedAt"
`;
const timeFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

function feedPosition(cursor, linkId) {
    try {
        const values = JSON.parse(Buffer.from(cursor, 'base64url').toString());
        if (!Array.isArray(values) || values.length !== 3) return null;
        const [time, id, profile] = values;
        if (
            typeof time !== 'string' ||
            typeof id !== 'string' ||
            !uuid.test(id) ||
            !/^[1-9]\d{3}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) ||
            profile !== linkId
        )
            return null;
        const date = new Date(time);
        return Number.isNaN(+date) || date.toISOString().slice(0, 23) !== time.slice(0, 23)
            ? null
            : [time, id];
    } catch {
        return null;
    }
}

function replyService(sequelize) {
    const select = (sql, bind, transaction) =>
        sequelize.query(sql, { bind, type: QueryTypes.SELECT, transaction });

    async function mutate(owner, id, action, changes = {}) {
        return sequelize.transaction(transactionOptions, async transaction => {
            // All writes to a reply, including moderation, serialize on its parent message.
            const [message] = await select(
                `SELECT m.public_restricted_at AS restricted, u.default_reply_visibility AS preference
                 FROM messages m JOIN users u ON u.id = m.recipient_id
                 WHERE m.id = $1 AND m.recipient_id = $2 FOR UPDATE OF m`,
                [id, owner],
                transaction
            );
            if (!message) return { status: 'missing' };
            if (action === 'delete') {
                const [result] = await select(
                    `WITH removed AS (DELETE FROM replies WHERE message_id = $1 RETURNING id)
                     SELECT EXISTS (SELECT FROM removed) AS removed`,
                    [id],
                    transaction
                );
                return { status: result.removed ? 'ok' : 'missing' };
            }
            const [current] = await select(
                'SELECT visibility FROM replies WHERE message_id = $1',
                [id],
                transaction
            );
            if (action === 'create' && current) return { status: 'duplicate' };
            if (action === 'edit' && !current) return { status: 'missing' };
            const visibility = changes.visibility ?? current?.visibility ?? message.preference;
            if (visibility === 'public' && message.restricted) return { status: 'restricted' };
            const [result] =
                action === 'create'
                    ? await select(
                          `WITH changed AS (
                        INSERT INTO replies (message_id, owner_id, content, visibility, published_at)
                        VALUES ($1, $2, $3, $4, CASE WHEN $4 = 'public' THEN CURRENT_TIMESTAMP END)
                        RETURNING *
                     ) SELECT ${replyView('r')} AS reply FROM changed r`,
                          [id, owner, changes.content, visibility],
                          transaction
                      )
                    : await select(
                          `WITH changed AS (
                        UPDATE replies SET content = COALESCE($2, content), visibility = $3,
                            updated_at = GREATEST(updated_at, clock_timestamp()),
                            published_at = CASE WHEN $3 = 'public'
                                THEN COALESCE(published_at, GREATEST(created_at, clock_timestamp())) END
                        WHERE message_id = $1 RETURNING *
                     ) SELECT ${replyView('r')} AS reply FROM changed r`,
                          [id, changes.content ?? null, visibility],
                          transaction
                      );
            return { status: 'ok', ...result };
        });
    }

    return {
        mutate,
        async get(owner, id) {
            const [row] = await select(
                `SELECT ${replyView('r')} AS reply FROM replies r WHERE r.message_id = $1 AND r.owner_id = $2`,
                [id, owner]
            );
            return row;
        },
        async feed(linkId, { limit, cursor }) {
            const position = cursor && feedPosition(cursor, linkId);
            if (cursor && !position) return { invalid: true };
            const [time, id] = position || [];
            const [profile] = await select(
                `SELECT COALESCE((
                    SELECT jsonb_agg(page ORDER BY page."cursorTime" DESC, page."publicReplyId" DESC)
                    FROM (
                        SELECT ${publicFields},
                            to_char(r.published_at AT TIME ZONE 'UTC', '${timeFormat}') AS "cursorTime"
                        FROM replies r JOIN messages m ON m.id = r.message_id ${promptJoins}
                        WHERE r.owner_id = u.id AND r.visibility = 'public' AND m.public_restricted_at IS NULL
                            AND ($3::timestamptz IS NULL OR (r.published_at, r.public_reply_id) < ($3, $4::uuid))
                        ORDER BY r.published_at DESC, r.public_reply_id DESC LIMIT $2
                    ) page
                ), '[]'::jsonb) AS replies
                FROM users u WHERE u.public_link_id = $1 AND u.profile_public`,
                [linkId, limit + 1, time ?? null, id ?? null]
            );
            if (!profile) return null;
            const page = profile.replies.slice(0, limit);
            const last = page.at(-1);
            return {
                replies: page.map(({ publicReplyId, question, answer, publishedAt, promptQuestion }) => ({
                    publicReplyId,
                    question,
                    answer,
                    ...(promptQuestion ? { promptQuestion } : {}),
                    publishedAt
                })),
                nextCursor:
                    profile.replies.length > limit
                        ? Buffer.from(JSON.stringify([last.cursorTime, last.publicReplyId, linkId])).toString(
                              'base64url'
                          )
                        : null
            };
        },
        async publicReply(id) {
            const [row] = await select(
                `SELECT ${publicFields}, jsonb_build_object(
                    'username', u.username, 'publicHandle',u.public_handle, 'displayName', u.display_name,
                    'publicLinkId', u.public_link_id, 'avatarKey', u.avatar_key, 'receiveMessages', u.receive_messages
                 ) AS profile
                 ${fromPublic} ${promptJoins} WHERE r.public_reply_id = $1 AND ${accessible}`,
                [id]
            );
            return row;
        }
    };
}

module.exports = { replyService, replyView, accessible, fromPublic };
