const { randomBytes, createHash, randomUUID } = require('node:crypto');
const { queries, requireValue } = require('./product-db');
const { validateAnswer } = require('./studio');
const token = () => randomBytes(32).toString('base64url');
const digest = s => createHash('sha256').update(s).digest();
const tokenOK = s => typeof s === 'string' && /^[\w-]{43}$/.test(s);
module.exports = function duoService(db, events, notifications) {
    const { rows, one } = queries(db);
    const membership = (q, id, actor) =>
        q.one(
            `SELECT id,seat FROM duo_players WHERE session_id=$1 AND (user_id=$2 OR id=$3 AND guest_hash IS NOT NULL)`,
            [id, actor.user || null, actor.guest || null]
        );
    async function notice(query, transaction, id, seat, change) {
        if (!notifications) return;
        const other = await query.one(
            'SELECT user_id FROM duo_players WHERE session_id=$1 AND seat<>$2 AND user_id IS NOT NULL',
            [id, seat]
        );
        if (other)
            await notifications.recordSafely(other.user_id, 'duo', {
                transaction,
                target: id,
                dedupe: 'duo:' + id + ':' + change
            });
    }
    async function create(user, input) {
        const invite = token();
        const id = await db.transaction(async t => {
            const q = queries(db, t);
            await q.one('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]);
            const { count } = await q.one(
                "SELECT count(*) FROM duo_sessions WHERE host_id=$1 AND status IN ('active','waiting') AND expires_at>now()",
                [user]
            );
            requireValue(+count < 12, 409, 'Active session limit reached.');
            const selected = await q.rows(
                `WITH pool AS (SELECT q.* FROM library_questions q WHERE
            ($1::text[] IS NULL OR "categoryId"=ANY($1)) AND ($2::uuid IS NULL OR EXISTS(SELECT FROM saved_questions sq JOIN saved_collections c ON c.id=sq.collection_id WHERE c.owner_id=$3 AND c.id=$2 AND sq.question_id=q.id))),
            candidates AS (SELECT DISTINCT ON ("scenarioId") * FROM pool ORDER BY "scenarioId",(id=ANY($4::text[])) DESC,random())
            SELECT * FROM candidates ORDER BY (id=ANY($4::text[])) DESC,random() LIMIT $5`,
                [
                    input.categories?.length ? input.categories : null,
                    input.collection || null,
                    user,
                    input.questions || [],
                    input.rounds
                ]
            );
            requireValue(
                selected.length === input.rounds &&
                    (input.questions || []).every(id => selected.some(q => q.id === id)),
                400,
                'Choose enough distinct scenarios for these rounds.'
            );
            const s = await q.one(
                'INSERT INTO duo_sessions(host_id,rounds,invite_hash) VALUES($1,$2,$3) RETURNING id',
                [user, input.rounds, digest(invite)]
            );
            await q.one('INSERT INTO duo_players(session_id,seat,user_id) VALUES($1,1,$2) RETURNING id', [
                s.id,
                user
            ]);
            await q.rows(
                `INSERT INTO duo_rounds(session_id,number,question_id,scenario_id,snapshot)
        SELECT $1,pos,v->>'id',v->>'scenarioId',v FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS picked(v,pos) RETURNING number`,
                [s.id, JSON.stringify(selected)]
            );
            return s.id;
        });
        return { id, invite };
    }
    async function join(invite, user) {
        requireValue(tokenOK(invite), 404, 'Invitation unavailable.');
        const guest = user ? null : token();
        const id = await db.transaction(async t => {
            const q = queries(db, t);
            const s = await q.one(
                "SELECT id,host_id FROM duo_sessions WHERE invite_hash=$1 AND status='waiting' AND expires_at>now() FOR UPDATE",
                [digest(invite)]
            );
            requireValue(s, 404, 'Invitation unavailable.');
            requireValue(user !== s.host_id, 409, 'Host already joined.');
            await q.one(
                'INSERT INTO duo_players(session_id,seat,user_id,guest_hash) VALUES($1,2,$2,$3) RETURNING id',
                [s.id, user || null, guest ? digest(guest) : null]
            );
            await q.one("UPDATE duo_sessions SET status='active',invite_hash=NULL WHERE id=$1 RETURNING id", [
                s.id
            ]);
            await notice(q, t, s.id, 2, 'joined');
            return s.id;
        });
        events.emit('duo', id);
        return { id, guest };
    }
    async function state(id, actor) {
        return db.transaction({ isolationLevel: 'REPEATABLE READ', readOnly: true }, async t => {
            const q = queries(db, t);
            const me = await membership(q, id, actor);
            requireValue(me, 404, 'Session unavailable.');
            const s = await q.one(
                'SELECT rounds,expires_at AS "expiresAt",current_round AS round,CASE WHEN expires_at<=now() THEN \'expired\' ELSE status END AS status FROM duo_sessions WHERE id=$1',
                [id]
            );
            const base = { ...s, id, seat: me.seat };
            if (s.status !== 'active') return base;
            const r = await q.one(
                'SELECT snapshot,discussion FROM duo_rounds WHERE session_id=$1 AND number=$2',
                [id, s.round]
            );
            const answers = await q.rows(
                `SELECT p.seat,CASE WHEN p.id=$3 OR count(*) OVER()=2 THEN a.answer END AS answer FROM duo_answers a JOIN duo_players p ON p.id=a.player_id WHERE a.session_id=$1 AND number=$2 ORDER BY p.seat`,
                [id, s.round, me.id]
            );
            return {
                ...base,
                question: r.snapshot,
                submitted: answers.map(a => a.seat),
                own: answers.find(a => a.seat === me.seat)?.answer || null,
                ...(answers.length === 2 ? { reveal: answers, discussion: r.discussion } : {})
            };
        });
    }
    async function act(id, actor, { action, round, answer, comment }) {
        let invite;
        await db.transaction(async t => {
            const q = queries(db, t);
            const s = await q.one('SELECT * FROM duo_sessions WHERE id=$1 AND expires_at>now() FOR UPDATE', [
                id
            ]);
            const me = s && (await membership(q, id, actor));
            requireValue(me, 404, 'Session unavailable.');
            requireValue(['waiting', 'active'].includes(s.status), 409, 'Session has ended.');
            if (action === 'invite') {
                requireValue(me.seat === 1 && s.status === 'waiting', 409, 'Invitation unavailable.');
                invite = token();
                await q.one('UPDATE duo_sessions SET invite_hash=$2 WHERE id=$1 RETURNING id', [
                    id,
                    digest(invite)
                ]);
                return;
            }
            if (action === 'end') {
                await q.one(
                    "UPDATE duo_sessions SET status='ended',invite_hash=NULL WHERE id=$1 RETURNING id",
                    [id]
                );
                await notice(q, t, id, me.seat, 'ended');
                return;
            }
            requireValue(s.status === 'active' && s.current_round === round, 409, 'Round changed.');
            const binds = [id, round];
            if (action === 'answer') {
                const { snapshot } = await q.one(
                    'SELECT snapshot FROM duo_rounds WHERE session_id=$1 AND number=$2',
                    binds
                );
                validateAnswer(snapshot, answer);
                const inserted = await q.one(
                    'INSERT INTO duo_answers VALUES($1,$2,$3,$4::jsonb) ON CONFLICT DO NOTHING RETURNING player_id',
                    [...binds, me.id, JSON.stringify(answer)]
                );
                requireValue(inserted, 409, 'Already answered.');
                const reveal = await q.one(
                    'SELECT count(*)::int AS n FROM duo_answers WHERE session_id=$1 AND number=$2',
                    binds
                );
                if (reveal.n === 2) await notice(q, t, id, me.seat, 'revealed:' + round);
                return;
            }
            if (action === 'skip') {
                await q.rows('DELETE FROM duo_answers WHERE session_id=$1 AND number=$2', binds);
                await q.one(
                    "UPDATE duo_rounds SET skipped=true,discussion='[]' WHERE session_id=$1 AND number=$2 RETURNING number",
                    binds
                );
            } else {
                const { count } = await q.one(
                    'SELECT count(*) FROM duo_answers WHERE session_id=$1 AND number=$2',
                    binds
                );
                requireValue(+count === 2, 409, 'Both answers are required.');
                if (action === 'discuss') {
                    const entry = await q.one(
                        'UPDATE duo_rounds SET discussion=discussion || jsonb_build_array($3::jsonb) WHERE session_id=$1 AND number=$2 AND jsonb_array_length(discussion)<20 RETURNING number',
                        [...binds, JSON.stringify({ seat: me.seat, text: comment })]
                    );
                    requireValue(entry, 409, 'Round discussion is full.');
                    await notice(q, t, id, me.seat, 'comment:' + randomUUID());
                    return;
                }
            }
            await q.one(
                "UPDATE duo_sessions SET status=CASE WHEN current_round=rounds THEN 'complete' ELSE status END,current_round=least(rounds,current_round+1) WHERE id=$1 RETURNING id",
                [id]
            );
            await notice(q, t, id, me.seat, 'round:' + round);
        });
        events.emit('duo', id);
        return invite ? { invite } : { ok: true };
    }
    return {
        create,
        join,
        state,
        act,
        member: (id, actor) =>
            one(
                `SELECT p.id,p.seat FROM duo_players p JOIN duo_sessions s ON s.id=p.session_id WHERE s.id=$1 AND s.expires_at>now() AND s.status IN ('waiting','active') AND (p.user_id=$2 OR p.id=$3 AND p.guest_hash IS NOT NULL)`,
                [id, actor.user || null, actor.guest || null]
            ),
        async guest(raw) {
            if (!tokenOK(raw)) return null;
            return (
                await one(
                    'SELECT p.id FROM duo_players p JOIN duo_sessions s ON p.session_id=s.id WHERE guest_hash=$1 AND expires_at>now()',
                    [digest(raw)]
                )
            )?.id;
        },
        list: user =>
            rows(
                `SELECT s.id,s.rounds,s.current_round AS round,s.status FROM duo_sessions s JOIN duo_players p ON p.session_id=s.id WHERE p.user_id=$1 AND expires_at>now() ORDER BY created_at DESC LIMIT 30`,
                [user]
            )
    };
};
