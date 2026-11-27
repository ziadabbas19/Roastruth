const { randomUUID } = require('node:crypto');
const { QueryTypes } = require('sequelize');

const cursorTime = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const messageFields =
    'id, content, created_at AS "createdAt", read_at AS "readAt", archived_at AS "archivedAt"';
const profileFields = ['username', 'displayName', 'bio', 'receiveMessages'];
const privateProfileFields = [...profileFields, 'profilePublic', 'publicLinkId'];

function cursorFor(row, query) {
    return Buffer.from(
        JSON.stringify([row.cursorTime, row.id, query.folder, query.status, query.sort])
    ).toString('base64url');
}

function readCursor(value, query) {
    try {
        const [time, id, folder, status, sort] = JSON.parse(Buffer.from(value, 'base64url').toString());
        if (
            typeof time !== 'string' ||
            !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) ||
            typeof id !== 'string' ||
            !uuid.test(id) ||
            folder !== query.folder ||
            status !== query.status ||
            sort !== query.sort
        )
            return null;
        const date = new Date(time);
        if (
            Number.isNaN(date.valueOf()) ||
            date.toISOString().slice(0, 23) !== time.slice(0, 23) ||
            time.startsWith('0000')
        )
            return null;
        return [time, id];
    } catch {
        return null;
    }
}

module.exports = function messagingService(sequelize, { User, Message }) {
    const select = (sql, bind, plain = false) =>
        sequelize.query(sql, { bind, type: QueryTypes.SELECT, plain });
    const privateProfileColumns = privateProfileFields.map(field => User.getAttributes()[field].field);
    return {
        async deliverMessage(linkId, content) {
            const row = await select(
                `
                WITH recipient AS (
                    SELECT id FROM users WHERE public_link_id = $1 AND receive_messages FOR SHARE
                ), delivered AS (
                    INSERT INTO messages (recipient_id, content)
                    SELECT id, $2 FROM recipient
                    RETURNING id
                )
                SELECT EXISTS (SELECT 1 FROM delivered) AS delivered
            `,
                [linkId, content],
                true
            );
            return row.delivered;
        },

        async inbox(userId, query) {
            const bind = [userId, query.limit + 1];
            const conditions = ['recipient_id = $1'];
            if (query.folder === 'inbox') conditions.push('archived_at IS NULL');
            if (query.folder === 'archive') conditions.push('archived_at IS NOT NULL');
            if (query.status === 'read') conditions.push('read_at IS NOT NULL');
            if (query.status === 'unread') conditions.push('read_at IS NULL');
            const descending = query.sort === 'newest';
            if (query.cursor) {
                const cursor = readCursor(query.cursor, query);
                if (!cursor) return null;
                bind.push(...cursor);
                conditions.push(`(created_at, id) ${descending ? '<' : '>'} ($3::timestamptz, $4::uuid)`);
            }
            const order = descending ? 'DESC' : 'ASC';
            const rows = await select(
                `
                SELECT ${messageFields}, to_char(created_at AT TIME ZONE 'UTC', '${cursorTime}') AS "cursorTime"
                FROM messages WHERE ${conditions.join(' AND ')}
                ORDER BY created_at ${order}, id ${order} LIMIT $2
            `,
                bind
            );
            const page = rows.slice(0, query.limit);
            return {
                messages: page.map(({ id, content, createdAt, readAt, archivedAt }) => ({
                    id,
                    content,
                    createdAt,
                    readAt,
                    archivedAt
                })),
                nextCursor: rows.length > query.limit ? cursorFor(page.at(-1), query) : null
            };
        },

        unreadCount(recipientId) {
            return Message.count({ where: { recipientId, readAt: null, archivedAt: null } });
        },

        async readAll(userId) {
            const result = await select(
                `
                WITH changed AS (
                    UPDATE messages SET read_at = CURRENT_TIMESTAMP
                    WHERE recipient_id = $1 AND read_at IS NULL AND archived_at IS NULL
                    RETURNING id
                )
                SELECT count(*)::integer AS updated FROM changed
            `,
                [userId],
                true
            );
            return result.updated;
        },

        updateMessage(userId, messageId, { read, archived }) {
            return select(
                `
                WITH changed AS (
                    UPDATE messages SET
                        read_at = CASE WHEN $3::boolean IS NULL THEN read_at WHEN $3 THEN
                            COALESCE(read_at, CURRENT_TIMESTAMP) ELSE NULL END,
                        archived_at = CASE WHEN $4::boolean IS NULL THEN archived_at WHEN $4 THEN
                            COALESCE(archived_at, CURRENT_TIMESTAMP) ELSE NULL END
                    WHERE recipient_id = $1 AND id = $2
                    RETURNING ${messageFields}
                )
                SELECT * FROM changed
            `,
                [userId, messageId, read ?? null, archived ?? null],
                true
            );
        },

        deleteMessage(recipientId, id) {
            return Message.destroy({ where: { recipientId, id } });
        },

        publicProfile(publicLinkId) {
            return User.findOne({ attributes: profileFields, where: { publicLinkId, profilePublic: true } });
        },

        profile(id) {
            return User.findByPk(id, { attributes: privateProfileFields });
        },

        async updateProfile(id, { regenerate, ...changes }) {
            if (regenerate) changes.publicLinkId = randomUUID();
            const [, [updated]] = await User.update(changes, {
                where: { id },
                returning: privateProfileColumns
            });
            return updated;
        }
    };
};
