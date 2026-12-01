const { randomUUID, createHash } = require('node:crypto');
const { Op, QueryTypes, Transaction, literal } = require('sequelize');
const { replyView, accessible, fromPublic, publicKey } = require('./replies');
const { queries } = require('./product-db');
const { linkFields } = require('../validations/profile');
const { listed, reachable, available, activeAddress, openLink } = require('./account-state');

const readCommitted = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };
const cursorTime = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const messageFields =
    'id, content, created_at AS "createdAt", read_at AS "readAt", archived_at AS "archivedAt"';
const profileFields = [
    'username',
    'publicHandle',
    'displayName',
    'bio',
    'receiveMessages',
    'avatarKey',
    'coverKey',
    'coverPreset',
    ...linkFields
];
const privateProfileFields = [
    ...profileFields,
    'profilePublic',
    'publicLinkId',
    'defaultReplyVisibility',
    'shareDesign',
    'blockedWords',
    'usernameChangedAt',
    'emailVerifiedAt',
    'messagingLocked'
];

function searchHash(search) {
    return search ? createHash('sha256').update(search).digest('base64url') : '';
}

function queryHash(query) {
    return query.type || query.prompt || query.target
        ? 'v2' +
              searchHash(
                  JSON.stringify([
                      query.search || '',
                      query.type || '',
                      query.prompt || '',
                      query.target || ''
                  ])
              )
        : searchHash(query.search);
}

function cursorFor(row, query) {
    return Buffer.from(
        JSON.stringify([
            row.cursorTime,
            row.id,
            query.folder,
            query.status,
            query.sort,
            query.reply,
            queryHash(query)
        ])
    ).toString('base64url');
}

function readCursor(value, query) {
    try {
        const [time, id, folder, status, sort, reply = 'all', search = ''] = JSON.parse(
            Buffer.from(value, 'base64url').toString()
        );
        if (
            typeof time !== 'string' ||
            !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) ||
            typeof id !== 'string' ||
            !uuid.test(id) ||
            folder !== query.folder ||
            status !== query.status ||
            sort !== query.sort ||
            reply !== query.reply ||
            search !== queryHash(query)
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

module.exports = function messagingService(
    sequelize,
    { User, Message },
    limits,
    events,
    notifications,
    safety
) {
    const select = (sql, bind, plain = false) =>
        sequelize.query(sql, { bind, type: QueryTypes.SELECT, plain });
    const privateProfileColumns = privateProfileFields.map(field => User.getAttributes()[field].field);
    const profileResponse = user => {
        const { emailVerifiedAt, usernameChangedAt, ...fields } = user.get({ plain: true });
        return {
            ...fields,
            emailVerified: Boolean(emailVerifiedAt),
            limits,
            usernameChangeAvailableAt: usernameChangedAt
                ? new Date(+usernameChangedAt + limits.usernameCooldownDays * 86400000)
                : null
        };
    };
    async function deliver(resolve, content, { token, badge = true }) {
        const result = await sequelize.transaction(readCommitted, async transaction => {
            const { one } = queries(sequelize, transaction);
            const recipient = await resolve(one);
            if (!recipient?.id) return recipient || { status: 'missing' };
            const senderKey = safety.senderKey(recipient.id, token);
            if (await safety.dropped(one, recipient, senderKey, content)) return { status: 'sent' };
            const id = randomUUID();
            const { thread } = recipient;
            await one(
                `INSERT INTO messages(id, recipient_id, content, thread_id, asker_key, original_asker, sender_key)
                 VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
                [
                    id,
                    recipient.id,
                    content,
                    thread?.id ?? null,
                    !thread && badge ? safety.askerKey(id, token) : null,
                    Boolean(thread && badge && safety.sameAsker(thread.askerKey, thread.id, token)),
                    senderKey
                ]
            );
            await notifications?.recordSafely(recipient.id, 'message', {
                transaction,
                target: id,
                dedupe: 'message:' + id
            });
            return { status: 'sent', recipient: recipient.id };
        });
        if (result.recipient) events?.emit('inbox', result.recipient, 'message');
        return result.status;
    }

    return {
        deliverMessage(linkId, content, sender = {}) {
            return deliver(
                one =>
                    one(
                        `SELECT id, blocked_words AS "blockedWords" FROM users u
                         WHERE public_link_id=$1 AND ${reachable('u')} AND ${openLink('u')} FOR SHARE`,
                        [linkId]
                    ),
                content,
                sender
            );
        },

        /** Messages sent through a message link reach the owner only while that link is active. */
        deliverToAddress(handle, content, sender = {}) {
            return deliver(
                one =>
                    one(
                        `SELECT u.id, u.blocked_words AS "blockedWords" FROM ${activeAddress}
                         WHERE a.key = address_key($1) AND ${reachable('u')} FOR SHARE OF u`,
                        [handle]
                    ),
                content,
                sender
            );
        },

        /** Follow-ups always join the thread of the root question, even when asked from a follow-up page. */
        deliverFollowUp(key, content, sender = {}) {
            return deliver(
                async one => {
                    const row = await one(
                        `SELECT u.id, u.blocked_words AS "blockedWords", ${reachable('u')} AND ${openLink('u')} AS open,
                            t.id AS "threadId", t.asker_key AS "askerKey"
                         ${fromPublic} JOIN messages t ON t.id = COALESCE(m.thread_id, m.id)
                         WHERE ${publicKey(key)} AND ${accessible} FOR SHARE OF u`,
                        [key]
                    );
                    if (!row || !row.open) return row && { status: 'paused' };
                    return { ...row, thread: { id: row.threadId, askerKey: row.askerKey } };
                },
                content,
                sender
            );
        },

        async inbox(userId, query) {
            const bind = [userId, query.limit + 1];
            const conditions = ['m.recipient_id = $1'];
            if (query.target) conditions.push('m.id=$' + bind.push(query.target));
            const replyFilters = {
                unreplied: 'r.id IS NULL',
                replied: 'r.id IS NOT NULL',
                published: "r.visibility = 'public'",
                private: "r.visibility = 'private'"
            };
            if (replyFilters[query.reply]) conditions.push(replyFilters[query.reply]);
            if (query.folder === 'inbox') conditions.push('m.archived_at IS NULL');
            if (query.folder === 'archive') conditions.push('m.archived_at IS NOT NULL');
            if (query.status === 'read') conditions.push('m.read_at IS NOT NULL');
            if (query.status === 'unread') conditions.push('m.read_at IS NULL');
            const descending = query.sort === 'newest';
            if (query.cursor) {
                const cursor = readCursor(query.cursor, query);
                if (!cursor) return null;
                bind.push(...cursor);
                conditions.push(`(m.created_at, m.id) ${descending ? '<' : '>'} ($3::timestamptz, $4::uuid)`);
            }
            if (query.search) {
                bind.push(query.search);
                const term = '$' + bind.length;
                conditions.push(`(strpos(lower(m.content), lower(${term})) > 0 OR
                    strpos(lower(COALESCE(r.content, '')), lower(${term})) > 0)`);
            }
            if (query.type === 'message') conditions.push('qr.message_id IS NULL');
            if (query.type === 'response') conditions.push('qr.message_id IS NOT NULL');
            if (query.prompt) {
                bind.push(query.prompt);
                conditions.push('qr.prompt_id=$' + bind.length);
            }
            const order = descending ? 'DESC' : 'ASC';
            const rows = await select(
                `
                SELECT m.id, m.content, m.created_at AS "createdAt", m.read_at AS "readAt", m.archived_at AS "archivedAt",
                    CASE WHEN qr.message_id IS NOT NULL THEN jsonb_build_object('prompt',p.id,'question',p.snapshot->'question','category',p.snapshot->'category',
                    'optionId',qr.option_id,'options',p.snapshot->'options','freeText',qr.free_text) END AS response,
                    m.public_restricted_at IS NOT NULL AS "publicationRestricted",
                    m.original_asker AND m.thread_id IS NOT NULL AS "originalAsker", m.sender_key IS NOT NULL AS "canBlock",
                    CASE WHEN m.thread_id IS NOT NULL THEN jsonb_build_object('question', tm.content,
                        'slug', CASE WHEN tr.visibility = 'public' THEN tr.slug END) END AS thread,
                    CASE WHEN r.id IS NOT NULL THEN ${replyView('r')} END AS reply,
                    to_char(m.created_at AT TIME ZONE 'UTC', '${cursorTime}') AS "cursorTime"
                FROM messages m LEFT JOIN replies r ON r.message_id = m.id LEFT JOIN question_responses qr ON qr.message_id=m.id LEFT JOIN prompt_links p ON p.id=qr.prompt_id
                LEFT JOIN messages tm ON tm.id = m.thread_id LEFT JOIN replies tr ON tr.message_id = tm.id
                WHERE ${conditions.join(' AND ')}
                ORDER BY m.created_at ${order}, m.id ${order} LIMIT $2
            `,
                bind
            );
            const page = rows.slice(0, query.limit);
            return {
                messages: page.map(
                    ({
                        id,
                        content,
                        createdAt,
                        readAt,
                        archivedAt,
                        reply,
                        response,
                        publicationRestricted,
                        originalAsker,
                        canBlock,
                        thread
                    }) => ({
                        id,
                        content,
                        createdAt,
                        readAt,
                        archivedAt,
                        reply,
                        ...(response ? { response } : {}),
                        ...(thread ? { thread, originalAsker } : {}),
                        publicationRestricted,
                        canBlock
                    })
                ),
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

        // Follow-ups lose their thread with the root, so they leave public view but stay in the inbox.
        deleteMessage(recipientId, id) {
            return sequelize.transaction(readCommitted, async transaction => {
                await sequelize.query(
                    `UPDATE replies SET visibility = 'private', published_at = NULL,
                        updated_at = GREATEST(updated_at, clock_timestamp())
                     WHERE visibility = 'public' AND message_id IN
                        (SELECT id FROM messages WHERE thread_id = $1 AND recipient_id = $2)`,
                    { bind: [id, recipientId], transaction }
                );
                return Message.destroy({ where: { recipientId, id }, transaction });
            });
        },

        /** Blocks the sender of one message. Messages sent before sender keys existed cannot be blocked. */
        blockSender(owner, id) {
            return select(
                `WITH source AS (SELECT sender_key FROM messages WHERE id = $1 AND recipient_id = $2),
                added AS (
                    INSERT INTO sender_blocks (owner_id, sender_key) SELECT $2, sender_key FROM source
                    WHERE sender_key IS NOT NULL ON CONFLICT DO NOTHING RETURNING owner_id
                )
                SELECT EXISTS (SELECT FROM source) AS found,
                    EXISTS (SELECT FROM source WHERE sender_key IS NOT NULL) AS blockable`,
                [id, owner],
                true
            );
        },

        async blockedSenders(owner) {
            const row = await select(
                'SELECT count(*)::integer AS count FROM sender_blocks WHERE owner_id = $1',
                [owner],
                true
            );
            return row.count;
        },

        async unblockAll(owner) {
            await select('DELETE FROM sender_blocks WHERE owner_id = $1 RETURNING owner_id', [owner]);
        },

        /** The active message link: who it reaches, with the display name and avatar of a public profile. */
        resolveAddress(handle) {
            return select(
                `SELECT u.public_handle AS "publicHandle",u.public_link_id AS "publicLinkId",
                ${listed('u')} AS "profilePublic", ${reachable('u')} AS "receiveMessages",
                u.share_design AS "shareDesign", u.username,
                CASE WHEN ${listed('u')} THEN u.display_name END AS "displayName",
                CASE WHEN ${listed('u')} THEN u.avatar_key END AS "avatarKey"
                FROM ${activeAddress} WHERE a.key = address_key($1) AND (${listed('u')} OR ${reachable('u')})`,
                [handle],
                true
            );
        },

        /**
         * A public profile by username for /u/{username}: the current name, or an earlier one the account
         * still holds. Only the profile id and current name come back, never the message link.
         */
        profileByName(name) {
            return select(
                `SELECT u.public_link_id AS "publicLinkId", u.username FROM users u
                 WHERE ${listed('u')} AND (casefold(u.username COLLATE pg_catalog.pg_unicode_fast) =
                        casefold($1::text COLLATE pg_catalog.pg_unicode_fast)
                    OR u.id = (SELECT owner_id FROM public_addresses
                        WHERE key = address_key($1) AND position('~' IN key) = 0))
                 ORDER BY casefold(u.username COLLATE pg_catalog.pg_unicode_fast) =
                    casefold($1::text COLLATE pg_catalog.pg_unicode_fast) DESC
                 LIMIT 1`,
                [name],
                true
            );
        },

        /** The message link behind an older /send/{id} link, while that link is still public. */
        linkAddress(linkId) {
            return select(
                `SELECT public_handle AS "publicHandle" FROM users u
                 WHERE public_link_id = $1 AND ${openLink('u')} AND (${listed('u')} OR ${reachable('u')})`,
                [linkId],
                true
            );
        },

        /** A custom message link stays off the profile, so changing the link cuts off everyone else. */
        publicProfile(publicLinkId) {
            const shown = {
                publicHandle: `CASE WHEN ${openLink('"User"')} THEN "User".public_handle END`,
                receiveMessages: `${reachable('"User"')} AND ${openLink('"User"')}`
            };
            return User.findOne({
                attributes: profileFields.map(field =>
                    shown[field] ? [literal(shown[field]), field] : field
                ),
                where: { publicLinkId, profilePublic: true, [Op.and]: literal(available('"User"')) }
            });
        },

        /** Owner-only totals for the profile page. */
        ownerStats(id) {
            return select(
                `SELECT count(*)::integer AS received, count(r.id)::integer AS answered,
                    count(*) FILTER (WHERE r.visibility = 'public')::integer AS published
                 FROM messages m LEFT JOIN replies r ON r.message_id = m.id WHERE m.recipient_id = $1`,
                [id],
                true
            );
        },

        async profile(id) {
            return profileResponse(await User.findByPk(id, { attributes: privateProfileFields }));
        },

        async updateProfile(id, changes) {
            for (const field of ['displayName', 'bio', ...linkFields]) {
                if (changes[field] === '') changes[field] = null;
            }
            const [, [updated]] = await User.update(changes, {
                where: { id },
                returning: privateProfileColumns
            });
            return profileResponse(updated);
        }
    };
};
