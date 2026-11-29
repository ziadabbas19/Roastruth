const assert = require('node:assert/strict');
const angles = ['choice', 'changed-context', 'values', 'perspective', 'reconsider'];
function validateDataset(data) {
    const localized = value =>
        assert.ok(
            value &&
                Object.keys(value).length === 2 &&
                ['ar', 'en'].every(
                    k => typeof value[k] === 'string' && value[k].trim() && value[k].length <= 1000
                )
        );
    assert.equal(data.schemaVersion, 1);
    assert.equal(data.questions.length, 1000);
    assert.equal(data.questionCount, 1000);
    assert.equal(data.scenarioCount, 200);
    assert.equal(data.categories.length, 10);
    const counts = new Map(),
        scenarios = new Map(),
        ids = new Set();
    for (const c of data.categories) {
        localized(c.name);
        assert.ok(!counts.has(c.id));
        counts.set(c.id, 0);
    }
    for (const q of data.questions) {
        assert.ok(counts.has(q.categoryId) && !ids.has(q.id) && angles.includes(q.angle));
        assert.equal(q.id, q.scenarioId + '-' + q.angle);
        assert.ok(q.scenarioId.startsWith(q.categoryId + '-'));
        localized(q.question);
        ids.add(q.id);
        counts.set(q.categoryId, counts.get(q.categoryId) + 1);
        scenarios.set(q.scenarioId, (scenarios.get(q.scenarioId) || 0) + 1);
        assert.equal(q.answerMode, 'single_choice_or_other');
        assert.ok(q.options.length >= 3 && q.options.length <= 4);
        assert.deepEqual(
            q.options.map(o => o.id),
            q.options.length === 3 ? ['a', 'b', 'other'] : ['a', 'b', 'c', 'other']
        );
        for (const o of q.options) {
            localized(o.label);
            assert.equal(o.allowsFreeText, o.id === 'other');
        }
    }
    assert.equal(scenarios.size, 200);
    for (const n of scenarios.values()) assert.equal(n, 5);
    for (const c of data.categories) {
        assert.equal(counts.get(c.id), 100);
        assert.equal(c.questionCount, 100);
    }
}
/** Re-imports keep library edits made in the admin console when `keepEdits` is set. */
async function importQuestions(db, transaction, keepEdits = false) {
    const unedited = keepEdits ? ' WHERE questions.edited_at IS NULL' : '';
    const data = require('../data/roastruth-questions-ar-eg-en.json');
    validateDataset(data);
    const insert = (sql, rows) => db.query(sql, { bind: [JSON.stringify(rows)], transaction });
    await insert(
        `INSERT INTO question_categories SELECT x->>'id',x->'name' FROM jsonb_array_elements($1::jsonb) x
        ON CONFLICT(id) DO UPDATE SET name=excluded.name`,
        data.categories
    );
    await insert(
        `INSERT INTO questions SELECT x->>'id',x->>'categoryId',x->>'scenarioId',x->>'angle',x->>'answerMode',x->'question'
        FROM jsonb_array_elements($1::jsonb) x ON CONFLICT(id) DO UPDATE SET text=excluded.text${unedited}`,
        data.questions
    );
    await insert(
        `INSERT INTO question_options SELECT x->>'id',o->>'id',pos,o->'label',(o->>'allowsFreeText')::boolean
        FROM jsonb_array_elements($1::jsonb) x CROSS JOIN LATERAL jsonb_array_elements(x->'options') WITH ORDINALITY AS options(o,pos)
        ON CONFLICT(question_id,id) DO UPDATE SET label=excluded.label,position=excluded.position${
            keepEdits
                ? ' WHERE NOT EXISTS (SELECT FROM questions q WHERE q.id = question_options.question_id AND q.edited_at IS NOT NULL)'
                : ''
        }`,
        data.questions
    );
}
module.exports = { validateDataset, importQuestions };
