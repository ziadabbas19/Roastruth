const { queries } = require('./product-db');
const { validateSubscription } = require('./web-push');

const categories = ['message', 'response', 'duo', 'security'];
const defaults = Object.fromEntries(
    categories.map(kind => [
        kind,
        { inApp: true, push: false, email: kind === 'security' ? 'immediate' : 'off' }
    ])
);
const uuid = /^[0-9a-f-]{36}$/;

function cursor(value) {
    if (!value) return [null, null];
    try {
        const [time, id] = JSON.parse(Buffer.from(value, 'base64url').toString());
        return typeof time === 'string' &&
            /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(time) &&
            Number.isFinite(Date.parse(time)) &&
            typeof id === 'string' &&
            uuid.test(id)
            ? [time, id]
            : null;
    } catch {
        return null;
    }
}

module.exports = function notifications(db, jobs, config, push, events) {
    const { one, rows } = queries(db);
    async function preferences(user, query = { one }) {
        const data = await query.one(
            'SELECT preferences,locale FROM notification_preferences WHERE user_id=$1',
            [user]
        );
        return data || { preferences: defaults, locale: 'en' };
    }
    async function record(owner, category, { dedupe, target = null, transaction, kind, locale, user } = {}) {
        const query = queries(db, transaction);
        const settings = await preferences(owner, query);
        const choice = settings.preferences[category];
        if (choice.inApp) {
            await query.one(
                `INSERT INTO notifications(user_id,category,dedupe,target) VALUES($1,$2,$3,$4)
                ON CONFLICT(user_id,dedupe) DO NOTHING RETURNING id`,
                [owner, category, dedupe, target]
            );
        }
        const bucket = Math.floor(Date.now() / 60000);
        const language = locale || settings.locale;
        if (push && choice.push) {
            await jobs.enqueue(
                'push',
                'push:' + owner + ':' + category + ':' + bucket,
                { category, locale: language },
                { owner, transaction, expires: new Date(Date.now() + 3600000) }
            );
        }
        if (config.mail && choice.email !== 'off') {
            const address = user
                ? user.emailVerifiedAt
                    ? user.email
                    : null
                : (
                      await query.one(
                          'SELECT email FROM users WHERE id=$1 AND email_verified_at IS NOT NULL',
                          [owner]
                      )
                  )?.email;
            if (!address) return;
            const digest = choice.email === 'digest';
            const partition = digest
                ? Math.floor(bucket / 1440)
                : category === 'security'
                  ? dedupe
                  : Math.floor(bucket / 15);
            const label = digest ? 'digest' : kind || 'activity';
            const dayEnd = (Math.floor(bucket / 1440) + 1) * 86400000;
            await jobs.enqueue(
                'email',
                'notice:' + owner + ':' + category + ':' + partition,
                { to: address, kind: label, locale: language, category, checkAddress: true },
                {
                    owner,
                    transaction,
                    delay: digest ? Math.ceil((dayEnd - Date.now()) / 1000) : 0,
                    expires: new Date(digest ? dayEnd + 86400000 : Date.now() + 3600000)
                }
            );
        }
    }
    return {
        async recordSafely(owner, category, options) {
            try {
                await db.transaction({ transaction: options.transaction }, transaction =>
                    record(owner, category, { ...options, transaction })
                );
                if (options.transaction)
                    options.transaction.afterCommit(() => events.emit('notification', owner));
                else events.emit('notification', owner);
            } catch {
                console.warn(JSON.stringify({ event: 'notification_persist_failed', category }));
            }
        },
        preferences,
        async savePreferences(owner, prefs, locale) {
            await one(
                `INSERT INTO notification_preferences(user_id,preferences,locale) VALUES($1,$2::jsonb,$3)
                ON CONFLICT(user_id) DO UPDATE SET preferences=EXCLUDED.preferences,locale=EXCLUDED.locale RETURNING user_id`,
                [owner, JSON.stringify(prefs), locale]
            );
        },
        async list(owner, after) {
            const position = cursor(after);
            if (!position) return null;
            const results = await rows(
                `SELECT id,category,target,read_at AS "readAt",created_at AS "createdAt",
                to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorTime"
                FROM notifications WHERE user_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid))
                ORDER BY created_at DESC,id DESC LIMIT 21`,
                [owner, ...position]
            );
            const items = results.slice(0, 20);
            const last = items.at(-1);
            return {
                items: items.map(({ id, category, target, readAt, createdAt }) => ({
                    id,
                    category,
                    target,
                    readAt,
                    createdAt
                })),
                next:
                    results.length > 20
                        ? Buffer.from(JSON.stringify([last.cursorTime, last.id])).toString('base64url')
                        : null
            };
        },
        async unread(owner) {
            return (
                await one(
                    'SELECT count(*)::int AS n FROM notifications WHERE user_id=$1 AND read_at IS NULL',
                    [owner]
                )
            ).n;
        },
        async change(owner, id, remove) {
            const sql = remove
                ? 'DELETE FROM notifications'
                : 'UPDATE notifications SET read_at=COALESCE(read_at,now())';
            const changed = await one(sql + ' WHERE user_id=$1 AND id=$2 RETURNING id', [owner, id]);
            if (changed) events.emit('notification', owner);
            return Boolean(changed);
        },
        async readAll(owner) {
            await rows(
                'UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL RETURNING id',
                [owner]
            );
            events.emit('notification', owner);
        },
        pushKey: push?.publicKey,
        devices(owner) {
            return rows(
                'SELECT id,label,created_at AS "createdAt" FROM push_devices WHERE user_id=$1 ORDER BY created_at DESC',
                [owner]
            );
        },
        async addDevice(actor, input) {
            const device = push && validateSubscription(input);
            if (!device) return false;
            return db.transaction({ isolationLevel: 'READ COMMITTED' }, async transaction => {
                const query = queries(db, transaction);
                await query.one('SELECT id FROM users WHERE id=$1 FOR UPDATE', [actor.userId]);
                const existing = await query.one('SELECT user_id FROM push_devices WHERE endpoint=$1', [
                    device.endpoint
                ]);
                if (
                    existing?.user_id !== actor.userId &&
                    (
                        await query.one('SELECT count(*)::int AS n FROM push_devices WHERE user_id=$1', [
                            actor.userId
                        ])
                    ).n >= 12
                )
                    return false;
                const record = await query.one(
                    `INSERT INTO push_devices(user_id,family_id,endpoint,p256dh,auth,label)
                    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(endpoint) DO UPDATE
                    SET user_id=EXCLUDED.user_id,family_id=EXCLUDED.family_id,p256dh=EXCLUDED.p256dh,
                    auth=EXCLUDED.auth,label=EXCLUDED.label
                    WHERE push_devices.user_id=EXCLUDED.user_id OR
                    (push_devices.auth=EXCLUDED.auth AND push_devices.p256dh=EXCLUDED.p256dh) RETURNING id`,
                    [actor.userId, actor.familyId, device.endpoint, device.p256dh, device.auth, input.label]
                );
                return Boolean(record);
            });
        },
        async removeDevice(owner, id) {
            return Boolean(
                await one('DELETE FROM push_devices WHERE id=$1 AND user_id=$2 RETURNING id', [id, owner])
            );
        },
        async emailAllowed(owner, job) {
            if (
                !(await one(
                    'SELECT id FROM users WHERE id=$1 AND email=$2 AND email_verified_at IS NOT NULL',
                    [owner, job.to]
                ))
            )
                return false;
            return (await preferences(owner)).preferences[job.category].email !== 'off';
        },
        async pushDelivery(job, deliveryId, owner) {
            if (!(await preferences(owner)).preferences[job.category].push) return;
            const devices = await rows(
                `SELECT p.* FROM push_devices p WHERE p.user_id=$1 AND EXISTS(
                SELECT 1 FROM refresh_sessions r WHERE r.user_id=p.user_id AND r.family_id=p.family_id
                AND r.revoked_at IS NULL AND r.expires_at>now())`,
                [owner]
            );
            // Individual device jobs prevent a retry for one device from duplicating deliveries to another.
            if (!job.device) {
                await Promise.all(
                    devices.map(device =>
                        jobs.enqueue(
                            'push',
                            'device:' + deliveryId + ':' + device.id,
                            { ...job, device: device.id },
                            { owner, expires: new Date(Date.now() + 300000) }
                        )
                    )
                );
                return;
            }
            const device = devices.find(item => item.id === job.device);
            if (device && (await push.send(device, job.locale)) === 'gone')
                await one(
                    'DELETE FROM push_devices WHERE id=$1 AND user_id=$2 AND family_id=$3 RETURNING id',
                    [device.id, owner, device.family_id]
                );
        },
        async sweep() {
            await rows("DELETE FROM notifications WHERE created_at<now()-interval '90 days' RETURNING id");
            await rows(`DELETE FROM push_devices p WHERE NOT EXISTS(SELECT 1 FROM refresh_sessions r
                WHERE r.user_id=p.user_id AND r.family_id=p.family_id AND r.revoked_at IS NULL AND r.expires_at>now()) RETURNING id`);
        }
    };
};
