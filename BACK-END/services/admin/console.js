const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { queries, requireValue } = require('../product-db');
const { rank, limitStaffSessions } = require('./permissions');
const { suspendedNow } = require('../account-state');

const userStatus = alias => `CASE WHEN ${suspendedNow(alias)} THEN 'suspended' ELSE 'active' END`;
const migrationsDirectory = path.join(__dirname, '../../migrations');

const emailView = 'user.email.view';
const exportLimit = 50000;
const emailStatus =
    alias => `CASE WHEN ${alias}.email IS NOT NULL AND ${alias}.email_verified_at IS NOT NULL THEN 'verified'
    WHEN ${alias}.email IS NOT NULL OR ${alias}.pending_email IS NOT NULL THEN 'pending' ELSE 'none' END`;
// Which sign-in methods exist, never the credentials themselves.
const signInMethods =
    alias => `array_remove(ARRAY[CASE WHEN ${alias}.password_hash IS NOT NULL THEN 'password' END], NULL)
    || ARRAY(SELECT provider FROM oauth_accounts WHERE user_id = ${alias}.id ORDER BY provider)`;
const lastActive = alias => `(SELECT max(last_active_at) FROM refresh_sessions WHERE user_id = ${alias}.id)`;
const userColumns = `u.id, u.username, u.display_name AS "displayName", u.created_at AS "createdAt",
    ${userStatus('u')} AS status, u.suspended_until AS "suspendedUntil", r.role,
    coalesce(u.email, u.pending_email) AS email, ${emailStatus('u')} AS "emailStatus",
    ${signInMethods('u')} AS "signIn", ${lastActive('u')} AS "lastActiveAt", u.profile_public AS "profilePublic"`;
const userOrder = {
    newest: 'u.created_at DESC, u.id DESC',
    oldest: 'u.created_at ASC, u.id ASC',
    username: 'lower(u.username), u.id'
};

/** Builds the WHERE clause shared by the user list and the export. Values go through bind. */
function userFilters({ q, status, role, email, method, profile }, emails, bind) {
    const where = [];
    const add = value => '$' + bind.push(value);
    if (q) {
        const prefix = add(q.toLowerCase().replace(/[\\%_]/g, '\\$&') + '%');
        const fields = ['lower(u.username)', 'lower(u.display_name)'];
        // Only staff who see full addresses can search by them.
        if (emails) fields.push('u.email', 'u.pending_email');
        where.push('(' + fields.map(field => `${field} LIKE ${prefix}`).join(' OR ') + ')');
    }
    if (status === 'suspended') where.push(suspendedNow('u'));
    if (status === 'active') where.push(`NOT ${suspendedNow('u')}`);
    if (role === 'staff') where.push('r.role IS NOT NULL');
    if (email && email !== 'all') where.push(`${emailStatus('u')} = ${add(email)}`);
    if (method === 'password') where.push('u.password_hash IS NOT NULL');
    else if (method && method !== 'all')
        where.push(
            `EXISTS (SELECT FROM oauth_accounts o WHERE o.user_id = u.id AND o.provider = ${add(method)})`
        );
    if (profile && profile !== 'all')
        where.push(profile === 'public' ? 'u.profile_public' : 'NOT u.profile_public');
    return where.length ? 'WHERE ' + where.join(' AND ') : '';
}

// Whole calendar days in the viewer's zone. $1 is the day count, $2 the zone and $3 the first day,
// or null for a range that ends today.
const span = `span AS (SELECT first_day, first_day::timestamp AT TIME ZONE $2 AS since,
        (first_day + $1::integer)::timestamp AT TIME ZONE $2 AS until
    FROM (SELECT coalesce($3::date, (now() AT TIME ZONE $2)::date - ($1::integer - 1)) AS first_day) s)`;
const inRange = column => `${column} >= span.since AND ${column} < span.until`;
const perDay = (table, column = 'created_at', where = 'true') =>
    `SELECT (${column} AT TIME ZONE $2)::date AS day, count(*) AS n FROM ${table}, span
     WHERE ${inRange(column)} AND ${where} GROUP BY 1`;
// Signed-in activity from existing session rows: each refresh adds a row and use updates last_active_at.
const activity = `activity AS (
    SELECT (created_at AT TIME ZONE $2)::date AS day, user_id FROM refresh_sessions, span WHERE ${inRange('created_at')}
    UNION ALL
    SELECT (last_active_at AT TIME ZONE $2)::date, user_id FROM refresh_sessions, span WHERE ${inRange('last_active_at')})`;
/** One row per day with a zero-filled column for each source query of (day, n). */
function dailySql(sources, ctes) {
    const names = Object.keys(sources);
    return `WITH ${span}${ctes ? ', ' + ctes : ''},
        days AS (SELECT (first_day + n)::date AS day FROM span, generate_series(0, $1::integer - 1) n)
        SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
            ${names.map((name, index) => `coalesce(s${index}.n, 0)::integer AS "${name}"`).join(', ')}
        FROM days d ${names.map((name, index) => `LEFT JOIN (${sources[name]}) s${index} USING (day)`).join(' ')}
        ORDER BY d.day`;
}

/** Keeps the first character of the address and domain, enough to tell accounts apart. */
function maskEmail(email) {
    if (!email) return null;
    const [local, domain = ''] = email.split('@');
    const dot = domain.lastIndexOf('.');
    const host = dot > 0 ? domain.slice(0, dot) : domain;
    return local.slice(0, 1) + '***@' + host.slice(0, 1) + '***' + (dot > 0 ? domain.slice(dot) : '');
}

const showEmail = (user, full) => (full ? user : { ...user, email: maskEmail(user.email) });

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
        async overview({ days, from, to, timeZone }) {
            const bind = [
                from ? Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1 : days,
                timeZone,
                from || null
            ];
            const [state, period, daily, delivery] = await Promise.all([
                one(`SELECT count(*)::integer AS users,
                        count(*) FILTER (WHERE ${suspendedNow('u')})::integer AS suspended,
                        (SELECT count(*) FROM message_reports WHERE status = 'pending')::integer AS "openReports",
                        jsonb_build_object(
                            'password', count(*) FILTER (WHERE u.password_hash IS NOT NULL),
                            'google', (SELECT count(*) FROM oauth_accounts WHERE provider = 'google'),
                            'x', (SELECT count(*) FROM oauth_accounts WHERE provider = 'x')
                        ) AS "signIn",
                        jsonb_build_object(
                            'verified', count(*) FILTER (WHERE ${emailStatus('u')} = 'verified'),
                            'pending', count(*) FILTER (WHERE ${emailStatus('u')} = 'pending'),
                            'none', count(*) FILTER (WHERE ${emailStatus('u')} = 'none')
                        ) AS emails
                    FROM users u`),
                one(
                    `WITH ${span}, ${activity},
                    inbound AS (SELECT m.thread_id IS NULL AS top, r.id IS NOT NULL AS answered
                        FROM messages m LEFT JOIN replies r ON r.message_id = m.id, span WHERE ${inRange('m.created_at')})
                    SELECT (SELECT count(*) FROM users, span WHERE ${inRange('created_at')})::integer AS signups,
                        (SELECT count(DISTINCT user_id) FROM activity)::integer AS "activeUsers",
                        (SELECT count(*) FILTER (WHERE top) FROM inbound)::integer AS messages,
                        (SELECT count(*) FILTER (WHERE NOT top) FROM inbound)::integer AS "followUps",
                        (SELECT count(*) FILTER (WHERE answered) FROM inbound)::integer AS answered,
                        (SELECT count(*) FROM replies, span WHERE ${inRange('created_at')})::integer AS answers,
                        (SELECT count(*) FROM replies, span WHERE ${inRange('published_at')})::integer AS published,
                        (SELECT count(*) FROM message_reports, span WHERE ${inRange('created_at')})::integer AS reports,
                        (SELECT count(*) FROM delivery_jobs, span WHERE ${inRange('failed_at')})::integer AS "deliveryFailures"`,
                    bind
                ),
                rows(
                    dailySql(
                        {
                            signups: perDay('users'),
                            activeUsers: `SELECT day, count(DISTINCT user_id) AS n FROM activity GROUP BY 1`,
                            messages: perDay('messages', 'created_at', 'thread_id IS NULL'),
                            followUps: perDay('messages', 'created_at', 'thread_id IS NOT NULL'),
                            answers: perDay('replies'),
                            published: perDay('replies', 'published_at'),
                            reports: perDay('message_reports'),
                            deliveryFailures: perDay('delivery_jobs', 'failed_at')
                        },
                        activity
                    ),
                    bind
                ),
                rows(
                    `WITH ${span} SELECT channel, count(*)::integer AS failed
                     FROM delivery_jobs, span WHERE ${inRange('failed_at')} GROUP BY channel ORDER BY channel`,
                    bind
                )
            ]);
            const inbound = period.messages + period.followUps;
            return {
                range: { from: daily[0].day, to: daily.at(-1).day, days: daily.length },
                totals: state,
                period: { ...period, answerRate: inbound ? period.answered / inbound : null, delivery },
                daily,
                timeZone
            };
        },

        async users(input, emails) {
            const bind = [input.limit + 1, (input.page - 1) * input.limit];
            const result = await rows(
                `SELECT ${userColumns} FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                 ${userFilters(input, emails, bind)} ORDER BY ${userOrder[input.sort]} LIMIT $1 OFFSET $2`,
                bind
            );
            const { items, hasMore } = page(result, input.limit);
            return { users: items.map(user => showEmail(user, emails)), hasMore };
        },

        /** Owner export with the list filters. Capped so one request can't hold the database. */
        async exportUsers(q, input) {
            const bind = [exportLimit + 1];
            const result = await q.rows(
                `SELECT ${userColumns} FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                 ${userFilters(input, true, bind)} ORDER BY ${userOrder[input.sort]} LIMIT $1`,
                bind
            );
            return { users: result.slice(0, exportLimit), truncated: result.length > exportLimit };
        },

        async user(id, { emails, audit }) {
            const user = await one(
                `SELECT u.id, u.username, u.display_name AS "displayName", u.public_handle AS "publicHandle",
                    u.public_link_id AS "publicLinkId", u.created_at AS "createdAt", ${userStatus('u')} AS status,
                    u.suspended_until AS "suspendedUntil", r.role, coalesce(u.email, u.pending_email) AS email,
                    ${emailStatus('u')} AS "emailStatus", u.email_verified_at AS "emailVerifiedAt",
                    u.profile_public AS "profilePublic", u.receive_messages AS "receiveMessages",
                    u.messaging_locked AS "messagingLocked", u.default_reply_visibility AS "defaultReplyVisibility",
                    u.avatar_key AS "avatarKey", u.cover_key AS "coverKey", u.cover_preset AS "coverPreset", u.bio,
                    u.username_changed_at AS "usernameChangedAt",
                    jsonb_strip_nulls(jsonb_build_object('facebook', u.facebook_url, 'x', u.x_url,
                        'instagram', u.instagram_url, 'snapchat', u.snapchat_url, 'website', u.website_url)) AS links,
                    np.locale AS language, np.preferences AS notifications, ${signInMethods('u')} AS "signIn",
                    (SELECT jsonb_object_agg(provider, connected_at) FROM oauth_accounts WHERE user_id = u.id) AS connected,
                    ${lastActive('u')} AS "lastActiveAt",
                    ARRAY(SELECT key FROM public_addresses WHERE owner_id = u.id AND key <> address_key(u.public_handle)
                        ORDER BY key) AS "previousAddresses",
                    jsonb_build_object(
                        'received', (SELECT count(*) FROM messages WHERE recipient_id = u.id AND thread_id IS NULL),
                        'followUps', (SELECT count(*) FROM messages WHERE recipient_id = u.id AND thread_id IS NOT NULL),
                        'answered', (SELECT count(*) FROM replies WHERE owner_id = u.id),
                        'published', (SELECT count(*) FROM replies WHERE owner_id = u.id AND visibility = 'public'),
                        'blockedSenders', (SELECT count(*) FROM sender_blocks WHERE owner_id = u.id),
                        'reportsAbout', (SELECT count(*) FROM message_reports mr
                            JOIN messages m ON m.id = mr.public_source_message_id WHERE m.recipient_id = u.id),
                        'reportsFiled', (SELECT count(*) FROM message_reports WHERE reporter_id = u.id),
                        'sessions', (SELECT count(DISTINCT family_id) FROM refresh_sessions
                            WHERE user_id = u.id AND revoked_at IS NULL AND expires_at > now())
                    ) AS counts
                 FROM users u LEFT JOIN admin_roles r ON r.user_id = u.id
                    LEFT JOIN notification_preferences np ON np.user_id = u.id
                 WHERE u.id = $1`,
                [id]
            );
            if (!user) return null;
            const report = `SELECT mr.id, mr.category, mr.status, mr.created_at AS "createdAt" FROM message_reports mr`;
            const [sessions, reports, reportsFiled, timeline] = await Promise.all([
                // Device labels only. Token digests and network data are never selected.
                rows(
                    `SELECT family_id AS id, device, started_at AS "createdAt", last_active_at AS "lastActiveAt",
                        expires_at AS "expiresAt"
                     FROM refresh_sessions WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
                     ORDER BY last_active_at DESC LIMIT 50`,
                    [id]
                ),
                // Reports about the account's public content. Inbox senders stay anonymous.
                rows(
                    `${report} JOIN messages m ON m.id = mr.public_source_message_id
                     WHERE m.recipient_id = $1 ORDER BY mr.queue_position DESC LIMIT 20`,
                    [id]
                ),
                rows(`${report} WHERE mr.reporter_id = $1 ORDER BY mr.queue_position DESC LIMIT 20`, [id]),
                audit
                    ? rows(
                          `SELECT a.id::text, a.action, a.reason, a.outcome, a.before_state AS before,
                            a.after_state AS after, a.created_at AS "createdAt", u.username AS actor
                         FROM admin_audit a LEFT JOIN users u ON u.id = a.actor_id
                         WHERE a.target = $1 AND a.action <> $2 ORDER BY a.id DESC LIMIT 50`,
                          ['user:' + id, emailView]
                      )
                    : undefined
            ]);
            return {
                user: {
                    ...showEmail(user, emails),
                    sessions,
                    reports,
                    reportsFiled,
                    ...(timeline && { timeline })
                }
            };
        },

        async userActivity(id, { days, timeZone }) {
            const exists = await one('SELECT 1 FROM users WHERE id = $1', [id]);
            if (!exists) return null;
            const owned = column => `${column} = $4`;
            const daily = await rows(
                dailySql({
                    received: perDay(
                        'messages',
                        'created_at',
                        owned('recipient_id') + ' AND thread_id IS NULL'
                    ),
                    followUps: perDay(
                        'messages',
                        'created_at',
                        owned('recipient_id') + ' AND thread_id IS NOT NULL'
                    ),
                    answered: perDay('replies', 'created_at', owned('owner_id')),
                    published: perDay('replies', 'published_at', owned('owner_id'))
                }),
                [days, timeZone, null, id]
            );
            return { daily, timeZone };
        },

        /** Published questions and answers that are live on the public profile. */
        async userPublished(id, { page: number }) {
            const limit = 10;
            const result = await rows(
                `SELECT r.slug, r.published_at AS "publishedAt", m.content AS question, r.content AS answer,
                    m.thread_id IS NOT NULL AS "followUp"
                 FROM replies r JOIN messages m ON m.id = r.message_id
                 WHERE r.owner_id = $1 AND r.visibility = 'public' AND m.public_restricted_at IS NULL
                 ORDER BY r.published_at DESC, r.public_reply_id DESC LIMIT $2 OFFSET $3`,
                [id, limit + 1, (number - 1) * limit]
            );
            const { items, hasMore } = page(result, limit);
            return { items, hasMore };
        },

        /**
         * Records that full email addresses were shown. A repeat of the same view by the same
         * staff member within the window adds nothing, so refreshes don't flood the log.
         */
        async emailViewed(actor, users, target = null) {
            const ids = users.filter(user => user.email).map(user => user.id);
            if (!ids.length) return;
            await one(
                `INSERT INTO admin_audit (actor_id, action, target, after_state)
                 SELECT $1, $2, $3::text, $4::jsonb WHERE NOT EXISTS (
                    SELECT FROM admin_audit WHERE actor_id = $1 AND action = $2 AND target IS NOT DISTINCT FROM $3::text
                        AND after_state = $4::jsonb AND outcome = 'success'
                        AND created_at > clock_timestamp() - interval '15 minutes')
                 RETURNING id`,
                [actor, emailView, target, JSON.stringify({ users: ids })]
            );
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

        /** Ends every session of the account, or only the one named by its session id. */
        async revokeSessions(q, session, id, { session: family = null } = {}) {
            const user = await lockUser(q, id);
            requireValue(user.id !== session.userId, 409, 'Use account settings to end your own sessions.');
            const revoked = await q.rows(
                `UPDATE refresh_sessions SET revoked_at = clock_timestamp()
                 WHERE user_id = $1 AND ($2::uuid IS NULL OR family_id = $2)
                    AND revoked_at IS NULL AND expires_at > now() RETURNING family_id`,
                [id, family]
            );
            requireValue(!family || revoked.length, 404, 'Session not found.');
            await q.rows(
                'DELETE FROM admin_sessions WHERE user_id = $1 AND ($2::uuid IS NULL OR family_id = $2) RETURNING user_id',
                [id, family]
            );
            const families = new Set(revoked.map(row => row.family_id)).size;
            return {
                target: 'user:' + id,
                after: { sessions: families, ...(family && { session: family }) },
                data: { revoked: families }
            };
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
            if (!target.role) await q.rows(limitStaffSessions, [target.id]);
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
