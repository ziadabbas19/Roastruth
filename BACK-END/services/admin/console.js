const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { queries, requireValue } = require('../product-db');
const { rank } = require('./permissions');
const { suspendedNow } = require('../account-state');

const userStatus = alias => `CASE WHEN ${suspendedNow(alias)} THEN 'suspended' ELSE 'active' END`;
const migrationsDirectory = path.join(__dirname, '../../migrations');

/** Keeps the first character of the address and domain, enough to tell accounts apart. */
function maskEmail(email) {
    if (!email) return null;
    const [local, domain = ''] = email.split('@');
    const dot = domain.lastIndexOf('.');
    const host = dot > 0 ? domain.slice(0, dot) : domain;
    return local.slice(0, 1) + '***@' + host.slice(0, 1) + '***' + (dot > 0 ? domain.slice(dot) : '');
}

function page(rows, limit) {
    return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

async function lockUser(q, id) {
    const user = await q.one(
        `SELECT u.id, u.username, ${userStatus('u')} AS status, u.suspended_until AS "suspendedUntil",
            u.messaging_locked AS "messagingLocked", u.avatar_key IS NOT NULL AS avatar,
            u.cover_key IS NOT NULL AS cover, u.bio IS NOT NULL AS bio, r.role
         FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id WHERE u.id = $1 FOR UPDATE OF u`,
        [id]
    );
    requireValue(user, 404, 'User not found.');
    return user;
}

async function lockReport(q, id) {
    const report = await q.one(
        `SELECT id, status, public_source_message_id AS "messageId", assigned_to AS "assigneeId"
         FROM message_reports WHERE id = $1 FOR UPDATE`,
        [id]
    );
    requireValue(report, 404, 'Report not found.');
    return report;
}

module.exports = function adminConsole(db, { channels = {}, env = process.env } = {}) {
    const { one, rows } = queries(db);
    const startedAt = new Date();

    const reads = {
        async overview({ days, timeZone }) {
            const totals = await one(`SELECT
                (SELECT count(*) FROM users)::integer AS users,
                (SELECT count(*) FROM users u WHERE ${suspendedNow('u')})::integer AS suspended,
                (SELECT count(*) FROM messages WHERE thread_id IS NULL)::integer AS messages,
                (SELECT count(*) FROM messages WHERE thread_id IS NOT NULL)::integer AS "followUps",
                (SELECT count(*) FROM replies WHERE visibility = 'public')::integer AS published,
                (SELECT count(*) FROM message_reports WHERE status = 'pending')::integer AS "openReports"`);
            const daily = await rows(
                `WITH bounds AS (SELECT (now() AT TIME ZONE $2)::date - ($1::integer - 1) AS day),
                days AS (SELECT (bounds.day + n)::date AS day FROM bounds, generate_series(0, $1::integer - 1) n),
                since AS (SELECT bounds.day::timestamp AT TIME ZONE $2 AS at FROM bounds),
                signups AS (SELECT (created_at AT TIME ZONE $2)::date AS day, count(*) AS n FROM users, since
                    WHERE created_at >= since.at GROUP BY 1),
                inbound AS (SELECT (created_at AT TIME ZONE $2)::date AS day,
                    count(*) FILTER (WHERE thread_id IS NULL) AS messages,
                    count(*) FILTER (WHERE thread_id IS NOT NULL) AS follow_ups
                    FROM messages, since WHERE created_at >= since.at GROUP BY 1),
                published AS (SELECT (published_at AT TIME ZONE $2)::date AS day, count(*) AS n FROM replies, since
                    WHERE published_at >= since.at GROUP BY 1),
                reports AS (SELECT (created_at AT TIME ZONE $2)::date AS day, count(*) AS n
                    FROM message_reports, since WHERE created_at >= since.at GROUP BY 1)
                SELECT to_char(d.day, 'YYYY-MM-DD') AS day, coalesce(s.n, 0)::integer AS signups,
                    coalesce(i.messages, 0)::integer AS messages, coalesce(i.follow_ups, 0)::integer AS "followUps",
                    coalesce(p.n, 0)::integer AS published, coalesce(r.n, 0)::integer AS reports
                FROM days d LEFT JOIN signups s USING (day) LEFT JOIN inbound i USING (day)
                    LEFT JOIN published p USING (day) LEFT JOIN reports r USING (day)
                ORDER BY d.day`,
                [days, timeZone]
            );
            return { totals, daily, timeZone };
        },

        async users({ q, status, role, sort, page: number, limit }, canSearchEmail) {
            const bind = [limit + 1, (number - 1) * limit];
            const where = [];
            if (q && q.includes('@') && canSearchEmail)
                where.push('u.email = $' + bind.push(q.toLowerCase()));
            else if (q)
                where.push(
                    'lower(u.username) LIKE $' + bind.push(q.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%')
                );
            if (status === 'suspended') where.push(suspendedNow('u'));
            if (status === 'active') where.push(`NOT ${suspendedNow('u')}`);
            if (role === 'staff') where.push('r.role IS NOT NULL');
            const order = {
                newest: 'u.created_at DESC, u.id DESC',
                oldest: 'u.created_at ASC, u.id ASC',
                username: 'lower(u.username), u.id'
            }[sort];
            const result = await rows(
                `SELECT u.id, u.username, u.display_name AS "displayName", u.created_at AS "createdAt",
                    ${userStatus('u')} AS status, u.suspended_until AS "suspendedUntil", r.role,
                    coalesce(u.email, u.pending_email) AS email, u.email_verified_at IS NOT NULL AS "emailVerified"
                 FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                 ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
                 ORDER BY ${order} LIMIT $1 OFFSET $2`,
                bind
            );
            const { items, hasMore } = page(result, limit);
            return { users: items.map(user => ({ ...user, email: maskEmail(user.email) })), hasMore };
        },

        async user(id) {
            const user = await one(
                `SELECT u.id, u.username, u.display_name AS "displayName", u.public_handle AS "publicHandle",
                    u.created_at AS "createdAt", ${userStatus('u')} AS status, u.suspended_until AS "suspendedUntil",
                    r.role, coalesce(u.email, u.pending_email) AS email, u.email_verified_at IS NOT NULL AS "emailVerified",
                    u.profile_public AS "profilePublic", u.receive_messages AS "receiveMessages",
                    u.messaging_locked AS "messagingLocked", u.avatar_key IS NOT NULL AS "hasAvatar",
                    u.cover_key IS NOT NULL AS "hasCover", u.bio IS NOT NULL AS "hasBio",
                    CASE WHEN u.profile_public THEN u.bio END AS bio,
                    CASE WHEN u.profile_public THEN u.public_link_id END AS "publicLinkId",
                    CASE WHEN u.profile_public THEN u.avatar_key END AS "avatarKey",
                    CASE WHEN u.profile_public THEN u.cover_key END AS "coverKey",
                    jsonb_build_object(
                        'received', (SELECT count(*) FROM messages WHERE recipient_id = u.id AND thread_id IS NULL),
                        'followUps', (SELECT count(*) FROM messages WHERE recipient_id = u.id AND thread_id IS NOT NULL),
                        'replies', (SELECT count(*) FROM replies WHERE owner_id = u.id),
                        'published', (SELECT count(*) FROM replies WHERE owner_id = u.id AND visibility = 'public'),
                        'sessions', (SELECT count(DISTINCT family_id) FROM refresh_sessions
                            WHERE user_id = u.id AND revoked_at IS NULL AND expires_at > now()),
                        'reportsFiled', (SELECT count(*) FROM message_reports WHERE reporter_id = u.id)
                    ) AS counts
                 FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id WHERE u.id = $1`,
                [id]
            );
            if (!user) return null;
            // Only reports about the account's public content. Inbox senders stay anonymous.
            const reports = await rows(
                `SELECT mr.id, mr.category, mr.status, mr.created_at AS "createdAt"
                 FROM message_reports mr JOIN messages m ON m.id = mr.public_source_message_id
                 WHERE m.recipient_id = $1 ORDER BY mr.queue_position DESC LIMIT 20`,
                [id]
            );
            return { user: { ...user, email: maskEmail(user.email), reports } };
        },

        async reports({ status, assigned, cursor, limit }, actor) {
            const result = await rows(
                `SELECT mr.id, mr.queue_position::text AS position, mr.category, mr.status, mr.created_at AS "createdAt",
                    CASE WHEN mr.source_reply_id IS NULL THEN 'message' ELSE 'publicReply' END AS target,
                    a.username AS assignee,
                    (SELECT count(*) FROM admin_report_notes n WHERE n.report_id = mr.id)::integer AS notes
                 FROM message_reports mr LEFT JOIN users a ON a.id = mr.assigned_to
                 WHERE ($1::text IS NULL OR mr.status = $1)
                    AND ($2::text = 'all' OR ($2 = 'me' AND mr.assigned_to = $3)
                        OR ($2 = 'unassigned' AND mr.assigned_to IS NULL))
                    AND ($4::bigint IS NULL OR mr.queue_position < $4)
                 ORDER BY mr.queue_position DESC LIMIT $5`,
                [status === 'all' ? null : status, assigned, actor, cursor ?? null, limit + 1]
            );
            const { items, hasMore } = page(result, limit);
            const nextCursor = hasMore ? items.at(-1).position : null;
            for (const item of items) delete item.position;
            return { reports: items, nextCursor };
        },

        async report(id) {
            const report = await one(
                `SELECT mr.id, mr.category, mr.status, mr.created_at AS "createdAt", mr.description,
                    mr.content_snapshot AS content, mr.reply_snapshot AS "replySnapshot",
                    CASE WHEN mr.source_reply_id IS NULL THEN 'message' ELSE 'publicReply' END AS target,
                    mr.assigned_to AS "assigneeId", a.username AS assignee,
                    m.public_restricted_at IS NOT NULL AS restricted,
                    CASE WHEN r.visibility = 'public' AND m.public_restricted_at IS NULL THEN r.slug END AS slug,
                    o.id AS "ownerId", o.username AS owner
                 FROM message_reports mr LEFT JOIN users a ON a.id = mr.assigned_to
                    LEFT JOIN messages m ON m.id = mr.public_source_message_id
                    LEFT JOIN replies r ON r.message_id = m.id
                    LEFT JOIN users o ON o.id = m.recipient_id
                 WHERE mr.id = $1`,
                [id]
            );
            if (!report) return null;
            const [notes, history] = await Promise.all([
                rows(
                    `SELECT n.id::text, n.note, n.created_at AS "createdAt", u.username AS author
                     FROM admin_report_notes n LEFT JOIN users u ON u.id = n.author_id
                     WHERE n.report_id = $1 ORDER BY n.id`,
                    [id]
                ),
                rows(
                    `SELECT a.id::text, a.action, a.reason, a.created_at AS "createdAt", u.username AS actor
                     FROM admin_audit a LEFT JOIN users u ON u.id = a.actor_id
                     WHERE a.target = $1 AND a.outcome = 'success' ORDER BY a.id`,
                    ['report:' + id]
                )
            ]);
            return { report: { ...report, notes, history } };
        },

        async questions({ q, category, status, page: number }) {
            const limit = 20;
            const result = await rows(
                `SELECT q.id, q.category_id AS "categoryId", q.text AS question, q.disabled,
                    q.created_by IS NOT NULL AS custom, q.edited_at AS "editedAt",
                    (SELECT jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label, 'allowsFreeText', o.allows_free_text)
                        ORDER BY o.position) FROM question_options o WHERE o.question_id = q.id) AS options
                 FROM questions q
                 WHERE ($1::text IS NULL OR q.category_id = $1)
                    AND ($2::text IS NULL OR strpos(lower(q.text->>'en'), lower($2)) > 0 OR strpos(q.text->>'ar', $2) > 0)
                    AND ($3::text = 'all' OR q.disabled = ($3 = 'disabled'))
                 ORDER BY q.id LIMIT $4 OFFSET $5`,
                [category || null, q || null, status, limit + 1, (number - 1) * limit]
            );
            const categories =
                number === 1 ? await rows('SELECT id, name FROM question_categories ORDER BY id') : undefined;
            const { items, hasMore } = page(result, limit);
            return { questions: items, hasMore, ...(categories && { categories }) };
        },

        team() {
            return rows(
                `SELECT r.user_id AS "userId", u.username, r.role, r.granted_at AS "grantedAt", g.username AS "grantedBy",
                    f.enrolled_at IS NOT NULL AS "mfaEnrolled"
                 FROM admin_roles r JOIN users u ON u.id = r.user_id LEFT JOIN users g ON g.id = r.granted_by
                    LEFT JOIN admin_factors f ON f.user_id = r.user_id
                 ORDER BY array_position(ARRAY['owner', 'admin', 'moderator'], r.role), lower(u.username)`
            );
        },

        async audit({ actor, action, target, outcome, cursor, limit }) {
            const result = await rows(
                `SELECT a.id::text, a.action, a.target, a.reason, a.outcome, a.before_state AS before,
                    a.after_state AS after, a.created_at AS "createdAt", u.username AS actor
                 FROM admin_audit a LEFT JOIN users u ON u.id = a.actor_id
                 WHERE ($1::bigint IS NULL OR a.id < $1)
                    AND ($2::text IS NULL OR a.actor_id = (SELECT id FROM users WHERE lower(username) = lower($2)))
                    AND ($3::text IS NULL OR a.action LIKE $3 || '%')
                    AND ($4::text IS NULL OR a.target = $4)
                    AND ($5::text IS NULL OR a.outcome = $5)
                 ORDER BY a.id DESC LIMIT $6`,
                [
                    cursor ?? null,
                    actor || null,
                    action ? action.replace(/[\\%_]/g, '\\$&') : null,
                    target || null,
                    outcome || null,
                    limit + 1
                ]
            );
            const { items, hasMore } = page(result, limit);
            return { entries: items, nextCursor: hasMore ? items.at(-1).id : null };
        },

        async system() {
            const files = fs
                .readdirSync(migrationsDirectory)
                .filter(name => name.endsWith('.js'))
                .sort();
            const applied = new Set((await rows('SELECT name FROM "SequelizeMeta"')).map(row => row.name));
            const delivery = await rows(
                `SELECT channel,
                    count(*) FILTER (WHERE failed_at > now() - interval '24 hours')::integer AS "failed24h",
                    count(*) FILTER (WHERE failed_at > now() - interval '7 days')::integer AS "failed7d",
                    count(*) FILTER (WHERE finished_at IS NULL AND expires_at > now())::integer AS pending,
                    count(*) FILTER (WHERE finished_at IS NULL AND expires_at <= now())::integer AS expired,
                    min(created_at) FILTER (WHERE finished_at IS NULL AND expires_at > now()) AS "oldestPending"
                 FROM delivery_jobs GROUP BY channel ORDER BY channel`
            );
            return {
                version: require('../../package.json').version,
                commit: (env.RAILWAY_GIT_COMMIT_SHA || '').slice(0, 12) || null,
                node: process.version,
                startedAt,
                migrations: {
                    applied: files.filter(name => applied.has(name)).length,
                    latest: [...applied].sort().at(-1) || null,
                    pending: files.filter(name => !applied.has(name))
                },
                delivery: ['email', 'push'].map(channel => ({
                    channel,
                    configured: Boolean(channels[channel]),
                    ...(delivery.find(row => row.channel === channel) || {
                        failed24h: 0,
                        failed7d: 0,
                        pending: 0,
                        expired: 0,
                        oldestPending: null
                    })
                }))
            };
        }
    };

    /** Each write runs inside the audited transaction and returns { target, before, after, data }. */
    const writes = {
        async revealEmail(q, session, id) {
            const user = await q.one(
                'SELECT coalesce(email, pending_email) AS email, email IS NOT NULL AS verified FROM users WHERE id = $1',
                [id]
            );
            requireValue(user, 404, 'User not found.');
            return { target: 'user:' + id, data: user };
        },

        async suspend(q, session, id, { days }) {
            const user = await lockUser(q, id);
            requireValue(
                user.id !== session.userId && !user.role,
                409,
                'Remove staff roles before suspending.'
            );
            const after = await q.one(
                `UPDATE users SET admin_status = 'suspended',
                    suspended_until = CASE WHEN $2::integer IS NULL THEN NULL ELSE now() + make_interval(days => $2::integer) END
                 WHERE id = $1 RETURNING suspended_until AS "suspendedUntil"`,
                [id, days ?? null]
            );
            return {
                target: 'user:' + id,
                before: { status: user.status, suspendedUntil: user.suspendedUntil },
                after: { status: 'suspended', ...after },
                data: { status: 'suspended', ...after }
            };
        },

        async unsuspend(q, session, id) {
            const user = await lockUser(q, id);
            requireValue(user.status === 'suspended', 409, 'This account is not suspended.');
            await q.one(
                "UPDATE users SET admin_status = 'active', suspended_until = NULL WHERE id = $1 RETURNING id",
                [id]
            );
            return {
                target: 'user:' + id,
                before: { status: 'suspended', suspendedUntil: user.suspendedUntil },
                after: { status: 'active' },
                data: { status: 'active' }
            };
        },

        async revokeSessions(q, session, id) {
            const user = await lockUser(q, id);
            requireValue(user.id !== session.userId, 409, 'Use account settings to end your own sessions.');
            const revoked = await q.rows(
                `UPDATE refresh_sessions SET revoked_at = clock_timestamp()
                 WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING family_id`,
                [id]
            );
            await q.rows('DELETE FROM admin_sessions WHERE user_id = $1 RETURNING user_id', [id]);
            const families = new Set(revoked.map(row => row.family_id)).size;
            return { target: 'user:' + id, after: { sessions: families }, data: { revoked: families } };
        },

        async removeContent(q, session, id, { field }) {
            const user = await lockUser(q, id);
            requireValue(user[field], 409, 'Nothing to remove.');
            const change = {
                avatar: 'avatar_key = NULL',
                cover: 'cover_key = NULL, cover_preset = NULL',
                bio: 'bio = NULL'
            }[field];
            await q.one(`UPDATE users SET ${change} WHERE id = $1 RETURNING id`, [id]);
            return { target: 'user:' + id, before: { [field]: true }, after: { [field]: false } };
        },

        async messaging(q, session, id, { locked }) {
            const user = await lockUser(q, id);
            requireValue(user.messagingLocked !== locked, 409, 'No change.');
            await q.one('UPDATE users SET messaging_locked = $2 WHERE id = $1 RETURNING id', [id, locked]);
            return {
                target: 'user:' + id,
                before: { messagingLocked: !locked },
                after: { messagingLocked: locked },
                data: { messagingLocked: locked }
            };
        },

        async assign(q, session, id, { assignee }) {
            const report = await lockReport(q, id);
            const next = assignee === 'me' ? session.userId : assignee;
            if (next)
                requireValue(
                    await q.one('SELECT 1 FROM admin_roles WHERE user_id = $1', [next]),
                    400,
                    'Assign reports to a staff member.'
                );
            await q.one('UPDATE message_reports SET assigned_to = $2 WHERE id = $1 RETURNING id', [id, next]);
            return {
                target: 'report:' + id,
                before: { assignee: report.assigneeId },
                after: { assignee: next },
                data: { assigneeId: next }
            };
        },

        async note(q, session, id, { note }) {
            await lockReport(q, id);
            const created = await q.one(
                'INSERT INTO admin_report_notes (report_id, author_id, note) VALUES ($1, $2, $3) RETURNING id::text',
                [id, session.userId, note]
            );
            return { target: 'report:' + id, after: { note: created.id }, data: created };
        },

        async decide(q, session, id, { decision }) {
            const report = await lockReport(q, id);
            requireValue(report.status === 'pending', 409, 'Report already resolved.');
            const restricted = decision === 'restricted';
            requireValue(!restricted || report.messageId, 400, 'Only public content can be hidden.');
            if (restricted) {
                // Reply writes serialize on the parent message.
                await q.rows('SELECT id FROM messages WHERE id = $1 FOR UPDATE', [report.messageId]);
                await q.rows(
                    `UPDATE messages SET public_restricted_at = coalesce(public_restricted_at, clock_timestamp())
                     WHERE id = $1 RETURNING id`,
                    [report.messageId]
                );
                await q.rows(
                    `UPDATE replies SET visibility = 'private', published_at = NULL,
                        updated_at = greatest(updated_at, clock_timestamp())
                     WHERE message_id = $1 AND visibility = 'public' RETURNING id`,
                    [report.messageId]
                );
            }
            // Hiding content resolves every pending report about it.
            const resolved = await q.rows(
                `WITH changed AS (
                    UPDATE message_reports SET status = $2 WHERE status = 'pending'
                        AND (id = $1 OR ($3::boolean AND public_source_message_id = $4)) RETURNING id
                 ) INSERT INTO moderation_events (report_id, moderator_id, decision)
                    SELECT id, $5, $6 FROM changed RETURNING report_id`,
                [
                    id,
                    restricted ? 'reviewed' : decision,
                    restricted,
                    report.messageId,
                    session.userId,
                    decision
                ]
            );
            return {
                target: 'report:' + id,
                before: { status: 'pending' },
                after: { decision, resolved: resolved.length },
                data: { status: restricted ? 'reviewed' : decision }
            };
        },

        async restore(q, session, id) {
            const report = await lockReport(q, id);
            requireValue(report.messageId, 400, 'Only public content can be restored.');
            const message = await q.one(
                'SELECT public_restricted_at AS restricted FROM messages WHERE id = $1 FOR UPDATE',
                [report.messageId]
            );
            requireValue(message?.restricted, 409, 'This content is not hidden.');
            await q.one('UPDATE messages SET public_restricted_at = NULL WHERE id = $1 RETURNING id', [
                report.messageId
            ]);
            const republished = await q.rows(
                `UPDATE replies SET visibility = 'public', published_at = clock_timestamp(),
                    updated_at = greatest(updated_at, clock_timestamp())
                 WHERE message_id = $1 AND visibility = 'private' RETURNING id`,
                [report.messageId]
            );
            return {
                target: 'report:' + id,
                before: { hidden: true },
                after: { hidden: false, republished: republished.length > 0 }
            };
        },

        async createQuestion(q, session, input) {
            const category = await q.one('SELECT id FROM question_categories WHERE id = $1', [
                input.categoryId
            ]);
            requireValue(category, 400, 'Unknown category.');
            const scenario = input.categoryId + '-u' + randomBytes(4).toString('hex');
            const id = scenario + '-choice';
            const other = (await q.one("SELECT label FROM question_options WHERE id = 'other' LIMIT 1"))
                ?.label || {
                en: 'Something else',
                ar: 'حاجة تانية'
            };
            await q.one(
                `INSERT INTO questions (id, category_id, scenario_id, angle, answer_mode, text, created_by)
                 VALUES ($1, $2, $3, 'choice', 'single_choice_or_other', $4::jsonb, $5) RETURNING id`,
                [id, input.categoryId, scenario, JSON.stringify(input.question), session.userId]
            );
            const options = [
                ...input.options.map((label, index) => ['abc'[index], label, false]),
                ['other', other, true]
            ];
            await q.rows(
                `INSERT INTO question_options (question_id, id, position, label, allows_free_text)
                 SELECT $1, o->>0, position, o->1, (o->>2)::boolean
                 FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS options(o, position) RETURNING id`,
                [id, JSON.stringify(options)]
            );
            return { target: 'question:' + id, after: { categoryId: input.categoryId }, data: { id } };
        },

        async updateQuestion(q, session, id, input) {
            const current = await q.one(
                'SELECT disabled, category_id AS "categoryId" FROM questions WHERE id = $1 FOR UPDATE',
                [id]
            );
            requireValue(current, 404, 'Question not found.');
            if (input.categoryId)
                requireValue(
                    await q.one('SELECT id FROM question_categories WHERE id = $1', [input.categoryId]),
                    400,
                    'Unknown category.'
                );
            const edited = Boolean(input.question || input.options);
            await q.one(
                `UPDATE questions SET text = coalesce($2::jsonb, text), category_id = coalesce($3, category_id),
                    disabled = coalesce($4, disabled), edited_at = CASE WHEN $5 THEN now() ELSE edited_at END
                 WHERE id = $1 RETURNING id`,
                [
                    id,
                    input.question ? JSON.stringify(input.question) : null,
                    input.categoryId || null,
                    input.disabled ?? null,
                    edited
                ]
            );
            for (const option of input.options || []) {
                const changed = await q.one(
                    `UPDATE question_options SET label = $3::jsonb WHERE question_id = $1 AND id = $2 AND id <> 'other'
                     RETURNING id`,
                    [id, option.id, JSON.stringify(option.label)]
                );
                requireValue(changed, 400, 'Unknown option.');
            }
            return {
                target: 'question:' + id,
                before: { disabled: current.disabled, categoryId: current.categoryId },
                after: {
                    disabled: input.disabled ?? current.disabled,
                    categoryId: input.categoryId || current.categoryId,
                    edited
                }
            };
        },

        async setRole(q, session, { username, userId, role }) {
            const target = await q.one(
                `SELECT u.id, u.email_verified_at IS NOT NULL AS verified, r.role
                 FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                 WHERE ${userId ? 'u.id = $1' : 'lower(u.username) = lower($1)'} FOR UPDATE OF u`,
                [userId || username]
            );
            requireValue(target, 404, 'User not found.');
            requireValue(target.verified, 409, 'The account needs a verified email address.');
            requireValue(target.role !== role, 409, 'No change.');
            const own = rank[session.role];
            requireValue(rank[role] <= own, 403, 'You cannot grant a role above your own.');
            requireValue(!target.role || rank[target.role] <= own, 403, 'You cannot change a higher role.');
            requireValue(
                target.id !== session.userId || rank[role] < rank[target.role],
                403,
                'You cannot raise your own role.'
            );
            await q.one(
                `INSERT INTO admin_roles (user_id, role, granted_by) VALUES ($1, $2, $3)
                 ON CONFLICT (user_id) DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by,
                    granted_at = now() RETURNING user_id`,
                [target.id, role, session.userId]
            );
            await q.rows('DELETE FROM admin_sessions WHERE user_id = $1 AND $2 RETURNING user_id', [
                target.id,
                Boolean(target.role)
            ]);
            return {
                target: 'user:' + target.id,
                before: { role: target.role },
                after: { role },
                data: { userId: target.id, role }
            };
        },

        async removeRole(q, session, userId) {
            const target = await q.one('SELECT role FROM admin_roles WHERE user_id = $1 FOR UPDATE', [
                userId
            ]);
            requireValue(target, 404, 'Team member not found.');
            requireValue(rank[target.role] <= rank[session.role], 403, 'You cannot change a higher role.');
            await q.one('DELETE FROM admin_roles WHERE user_id = $1 RETURNING user_id', [userId]);
            await q.rows('DELETE FROM admin_sessions WHERE user_id = $1 RETURNING user_id', [userId]);
            return { target: 'user:' + userId, before: { role: target.role }, after: { role: null } };
        }
    };

    return { ...reads, writes };
};
module.exports.maskEmail = maskEmail;
