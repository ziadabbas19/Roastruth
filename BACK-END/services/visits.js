const { createHmac, randomBytes } = require('node:crypto');
const { listed, reachable, activeAddress } = require('./account-state');
const { cursorTime, readCursor, pageOf } = require('./cursor');
const { queries } = require('./product-db');

const sources = ['direct', 'whatsapp', 'instagram', 'facebook', 'x', 'telegram', 'other'];
const pageSize = 30;
const dayMs = 86400000;
const keptDays = 30;
const kept = `visited_at > now() - interval '${keptDays} days'`;
// Every browser starts with "Mozilla/". CUBOT is a phone brand.
const bots =
    /(?<!cu)bot|crawl|spider|slurp|preview|headless|lighthouse|facebookexternal|facebookcatalog|meta-external/i;
const isBot = agent => !/^Mozilla\//.test(agent || '') || bots.test(agent);

/**
 * Counts each visitor once a day for each link. Only keyed hashes are held, in memory, and the
 * random key is dropped with them when the day (UTC) changes or the process restarts.
 */
function dailyVisitors(limit = 500000) {
    let day, key, seen;
    return (token, link) => {
        const now = Math.floor(Date.now() / dayMs);
        if (now !== day) {
            day = now;
            key = randomBytes(32);
            seen = new Set();
        }
        const hash = createHmac('sha256', key)
            .update(token + '\n' + link)
            .digest('base64url');
        if (seen.has(hash)) return false;
        // Bounds memory: the oldest entries go first.
        if (seen.size >= limit) seen.delete(seen.values().next().value);
        seen.add(hash);
        return true;
    };
}

// Only links that work now: the active message link, its open questions, and a public profile.
const addressSql = `SELECT u.id AS owner, NULLIF(split_part(u.public_handle, '~', 2), '') AS ending, p.id AS prompt
    FROM ${activeAddress} LEFT JOIN prompt_links p
        ON p.owner_id = u.id AND p.generation = u.public_link_id AND p.path = $2 AND NOT p.disabled
    WHERE a.key = address_key($1) AND ${reachable('u')} AND ($2::text IS NULL OR p.id IS NOT NULL)`;
const profileSql = `SELECT u.id AS owner, NULL AS ending, NULL AS prompt FROM users u
    WHERE u.public_link_id = $1 AND ${listed('u')}`;

module.exports = function visitService(db, safety) {
    const { one, rows } = queries(db);
    const firstToday = dailyVisitors();
    return {
        /** visitor: a token for today only. sender: the token of a browser that has sent a message. */
        async record({ handle, prompt, profile, source }, { agent, account, visitor, sender }) {
            if (isBot(agent)) return;
            const link = profile
                ? await one(profileSql, [profile])
                : await one(addressSql, [handle, prompt ?? null]);
            if (!link || link.owner === account || (await safety.blocked(one, link.owner, sender))) return;
            const kind = profile ? 'profile' : prompt ? 'question' : 'message';
            if (!firstToday(visitor, [link.owner, kind, link.ending, link.prompt].join('\n'))) return;
            await one(
                `INSERT INTO link_visits (owner_id, kind, ending, prompt_id, source)
                 VALUES ($1, $2, $3, $4, $5) RETURNING id`,
                [link.owner, kind, link.ending, link.prompt, source]
            );
        },
        async list(owner, after) {
            const position = readCursor(after);
            if (!position) return null;
            const found = await rows(
                `SELECT v.id, v.kind, v.ending, v.source, v.visited_at AS "visitedAt",
                    p.snapshot->'question' AS question, ${cursorTime('v.visited_at')}
                 FROM link_visits v LEFT JOIN prompt_links p ON p.id = v.prompt_id
                 WHERE v.owner_id = $1 AND ${kept}
                    AND ($2::timestamptz IS NULL OR (v.visited_at, v.id) < ($2, $3::uuid))
                 ORDER BY v.visited_at DESC, v.id DESC LIMIT ${pageSize + 1}`,
                [owner, ...position]
            );
            return pageOf(found, pageSize);
        },
        async count(owner, since) {
            const row = await one(
                `SELECT count(*)::integer AS count FROM link_visits
                 WHERE owner_id = $1 AND visited_at >= $2 AND ${kept}`,
                [owner, since]
            );
            return row.count;
        },
        async sweep() {
            await rows(`DELETE FROM link_visits WHERE NOT (${kept}) RETURNING id`);
        }
    };
};
Object.assign(module.exports, { sources, isBot, dailyVisitors });
