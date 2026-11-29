const { randomBytes, randomUUID } = require('node:crypto');
const { listed, reachable } = require('./account-state');
const { queries, requireValue } = require('./product-db');
const { optimize, coverMaxBytes } = require('./avatars');
const presets = require('../data/presets.json').map(([id, en, ar, qEn, qAr], i) => ({
    id,
    category: { en, ar },
    question: { en: qEn, ar: qAr },
    options: [],
    palette: ['wine', 'sand', 'forest', 'ink'][i % 4]
}));
function validateAnswer(snapshot, { optionId, text, locale }) {
    if (!snapshot.options.length) {
        requireValue(!optionId && text, 400, 'Write an answer.');
        return text;
    }
    const option = snapshot.options.find(o => o.id === optionId);
    requireValue(option && (option.allowsFreeText ? !!text : !text), 400, 'Invalid choice or answer text.');
    return text || option.label[locale] || option.label.en || option.label.ar;
}
module.exports = function studio(db, storage, events, notifications, safety) {
    const { rows, one } = queries(db);
    const designDefaults = {
        palette: 'wine',
        color: '#512326',
        gradient: true,
        font: 'sans',
        align: 'start',
        size: 'medium',
        layout: 'classic',
        avatar: false,
        username: true,
        choices: true
    };
    const list = owner =>
        rows(
            `SELECT p.id,path,kind,snapshot,design,background_id AS "backgroundId",disabled OR generation<>u.public_link_id AS disabled
 FROM prompt_links p JOIN users u ON u.id=p.owner_id WHERE owner_id=$1 ORDER BY p.disabled,p.created_at DESC LIMIT 200`,
            [owner]
        );
    async function publish(owner, input) {
        return db.transaction({ isolationLevel: 'READ COMMITTED' }, async t => {
            const { one } = queries(db, t);
            const user = await one('SELECT public_link_id,public_handle FROM users WHERE id=$1 FOR UPDATE', [
                owner
            ]);
            let snapshot;
            if (input.kind === 'library')
                snapshot = await one('SELECT * FROM library_questions WHERE id=$1', [input.source]);
            if (input.kind === 'preset') snapshot = presets.find(p => p.id === input.source);
            if (input.kind === 'custom') {
                const opts = input.options || [];
                for (const o of opts)
                    requireValue(
                        Object.keys(input.question).every(k => o[k]),
                        400,
                        'Each choice needs a matching language.'
                    );
                snapshot = {
                    question: input.question,
                    category: { en: 'Custom prompt', ar: 'سؤال من عندك' },
                    options: opts.map((label, i) => ({
                        id: 'choice-' + (i + 1),
                        label,
                        allowsFreeText: false
                    }))
                };
                if (opts.length && input.other)
                    snapshot.options.push({
                        id: 'other',
                        label: { en: 'Other', ar: 'إجابة تانية' },
                        allowsFreeText: true
                    });
            }
            requireValue(snapshot, 400, 'Question unavailable.');
            if (input.backgroundId)
                requireValue(
                    await one('SELECT id FROM studio_backgrounds WHERE owner_id=$1 AND id=$2 FOR SHARE', [
                        owner,
                        input.backgroundId
                    ]),
                    404,
                    'Background unavailable.'
                );
            const snapshotJson = JSON.stringify(snapshot);
            const designJson = JSON.stringify({ ...designDefaults, ...input.design });
            const duplicate = await one(
                `SELECT id,path FROM prompt_links
                 WHERE owner_id=$1 AND generation=$2 AND NOT disabled AND kind=$3
                 AND snapshot=$4::jsonb AND design=$5::jsonb AND background_id IS NOT DISTINCT FROM $6::uuid
                 ORDER BY created_at DESC LIMIT 1`,
                [owner, user.public_link_id, input.kind, snapshotJson, designJson, input.backgroundId || null]
            );
            if (duplicate) return duplicate;
            const count = await one(
                'SELECT count(*) FROM prompt_links WHERE owner_id=$1 AND NOT disabled AND generation=$2',
                [owner, user.public_link_id]
            );
            requireValue(+count.count < 100, 409, 'Active link limit reached.');
            const id = randomBytes(6).toString('hex');
            let path = 'q/' + id;
            if (
                input.kind === 'preset' &&
                !(await one('SELECT id FROM prompt_links WHERE owner_id=$1 AND path=$2', [
                    owner,
                    input.source
                ]))
            )
                path = input.source;
            await one(
                `INSERT INTO prompt_links(id,path,owner_id,generation,kind,question_id,snapshot,design,background_id)
        VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) RETURNING id`,
                [
                    id,
                    path,
                    owner,
                    user.public_link_id,
                    input.kind,
                    input.kind === 'library' ? input.source : null,
                    snapshotJson,
                    designJson,
                    input.backgroundId || null
                ]
            );
            return { id, path };
        });
    }
    const resolveSQL = `SELECT p.id,p.path,p.kind,p.snapshot,p.design,p.background_id AS "backgroundId",u.public_handle AS handle,
    CASE WHEN ${listed('u')} AND (p.design->>'avatar')::boolean THEN u.avatar_key END AS "avatarKey",
    CASE WHEN ${listed('u')} AND (p.design->>'avatar')::boolean THEN u.public_link_id END AS "avatarLink",
    p.owner_id AS owner,p.question_id AS "questionId" FROM public_addresses a JOIN users u ON u.id=a.owner_id AND u.public_link_id=a.generation
    JOIN prompt_links p ON p.owner_id=u.id AND p.generation=u.public_link_id WHERE a.key=address_key($1) AND p.path=$2 AND NOT p.disabled AND ${reachable('u')}`;
    async function resolve(handle, path) {
        const p = await one(resolveSQL, [handle, path]);
        if (!p) return null;
        delete p.owner;
        return p;
    }
    // Prompt responses can be blocked like any anonymous message, but never carry an asker badge.
    async function answer(handle, path, input, token) {
        const owner = await db.transaction(async t => {
            const { one } = queries(db, t);
            const p = await one(
                resolveSQL.replace(
                    'p.owner_id AS owner',
                    'p.owner_id AS owner,u.blocked_words AS "blockedWords"'
                ) + ' FOR SHARE OF p,u',
                [handle, path]
            );
            requireValue(p, 404, 'Question unavailable.');
            const content = validateAnswer(p.snapshot, input);
            const senderKey = safety.senderKey(p.owner, token);
            if (await safety.dropped(one, { id: p.owner, blockedWords: p.blockedWords }, senderKey, content))
                return null;
            const { id } = await one(
                'INSERT INTO messages(recipient_id,content,sender_key) VALUES($1,$2,$3) RETURNING id',
                [
                    p.owner,
                    content.length === 1
                        ? (input.locale === 'ar' ? 'إجابة · ' : 'Answer · ') + content
                        : content,
                    senderKey
                ]
            );
            await one('INSERT INTO question_responses VALUES($1,$2,$3,$4,$5,$6) RETURNING message_id', [
                id,
                p.id,
                p.questionId,
                input.optionId || null,
                input.text || null,
                input.locale
            ]);
            await notifications?.recordSafely(p.owner, 'response', {
                transaction: t,
                target: id,
                dedupe: 'response:' + id
            });
            return p.owner;
        });
        if (owner) events.emit('inbox', owner, 'response');
    }
    async function upload(owner, body, type) {
        const bytes = await optimize(body, type, {
            width: 1200,
            height: 1200,
            bytes: coverMaxBytes,
            pixels: 32000000
        });
        requireValue(bytes, 400, 'Invalid background.');
        const id = randomUUID();
        await db.transaction(async t => {
            const { one } = queries(db, t);
            await one('SELECT id FROM users WHERE id=$1 FOR UPDATE', [owner]);
            const { count } = await one('SELECT count(*) FROM studio_backgrounds WHERE owner_id=$1', [owner]);
            requireValue(+count < 120, 409, 'Background limit reached.');
            await one('SELECT pg_advisory_xact_lock(hashtextextended($1,731))', [id]);
            await storage.put(id, bytes);
            await one('INSERT INTO studio_backgrounds(id,owner_id) VALUES($1,$2) RETURNING id', [id, owner]);
        });
        return id;
    }
    async function sweep() {
        for await (const id of storage.candidates(Date.now() - 86400000)) {
            await db.transaction(async t => {
                const { one } = queries(db, t);
                await one('SELECT pg_advisory_xact_lock(hashtextextended($1,731))', [id]);
                await one(
                    `UPDATE prompt_links p SET background_id=NULL,disabled=true FROM users u WHERE p.owner_id=u.id AND p.background_id=$1 AND (p.disabled OR p.generation<>u.public_link_id) RETURNING p.id`,
                    [id]
                );
                await one(
                    `DELETE FROM studio_backgrounds b WHERE id=$1 AND created_at < now()-interval '1 day' AND NOT EXISTS(SELECT FROM prompt_links WHERE background_id=b.id) RETURNING id`,
                    [id]
                );
                if (!(await one('SELECT id FROM studio_backgrounds WHERE id=$1', [id])))
                    await storage.remove(id);
            });
        }
    }
    return {
        presets,
        publish,
        list,
        resolve,
        answer,
        upload,
        sweep,
        async disable(owner, id) {
            const row = await one(
                'UPDATE prompt_links SET disabled=true,background_id=NULL WHERE owner_id=$1 AND id=$2 RETURNING id',
                [owner, id]
            );
            requireValue(row, 404, 'Link unavailable.');
        },
        async privateBackground(owner, id) {
            return (
                (await one('SELECT id FROM studio_backgrounds WHERE owner_id=$1 AND id=$2', [owner, id])) &&
                storage.get(id)
            );
        },
        async publicBackground(handle, path) {
            const p = await resolve(handle, path);
            return p?.backgroundId && storage.get(p.backgroundId);
        }
    };
};
module.exports.validateAnswer = validateAnswer;
