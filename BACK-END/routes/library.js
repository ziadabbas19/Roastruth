const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validator');
const limiter = require('../middleware/rateLimiter');
const { queries, requireValue } = require('../services/product-db');
const word = Joi.string().pattern(/^[a-z0-9-]{1,80}$/);
module.exports = function library(db, security) {
    const router = express.Router(),
        { one, rows } = queries(db);
    router.use(security.noStore, limiter(180));
    router.get('/categories', async (req, res) =>
        res.json({
            categories: await rows(
                `SELECT c.id,c.name,count(q.id)::int AS count FROM question_categories c LEFT JOIN questions q ON q.category_id=c.id AND NOT q.disabled GROUP BY c.id ORDER BY c.id`
            )
        })
    );
    router.get(
        '/questions',
        validate(
            Joi.object({
                category: word,
                angle: word,
                scenario: word,
                discover: Joi.boolean().default(false),
                seen: Joi.string()
                    .max(5000)
                    .pattern(/^[a-z0-9,-]+$/),
                search: Joi.string().trim().max(120),
                page: Joi.number().integer().min(1).max(1000).default(1),
                random: Joi.boolean().default(false)
            }),
            'query'
        ),
        async (req, res) => {
            const { category, angle, scenario, search, page, random, seen, discover } = res.locals.input;
            const entries = await rows(
                `SELECT *,count(*) OVER()::int AS total FROM library_questions WHERE
        NOT ("scenarioId"=ANY($5::text[])) AND ($1::text IS NULL OR "categoryId"=$1) AND ($2::text IS NULL OR angle=$2) AND ($3::text IS NULL OR
        strpos(lower(question->>'en'),lower($3))>0 OR strpos(question->>'ar',$3)>0)
        AND ($6::text IS NULL OR "scenarioId"=$6) AND (NOT $7::boolean OR angle='choice')
        ORDER BY ${random ? 'random()' : discover ? `split_part("scenarioId", '-', 2), "categoryId"` : 'id'} LIMIT ${random ? 1 : 12} OFFSET $4`,
                [
                    category || null,
                    angle || null,
                    search || null,
                    random ? 0 : (page - 1) * 12,
                    random && seen ? seen.split(',') : [],
                    scenario || null,
                    discover && !random && !angle && !scenario && !search
                ]
            );
            res.json({ questions: entries, total: entries[0]?.total || 0 });
        }
    );
    router.get('/questions/:id', async (req, res) => {
        const q = await one('SELECT * FROM library_questions WHERE id=$1', [req.params.id]);
        requireValue(q, 404, 'Question unavailable.');
        res.json(q);
    });
    router.use('/collections', security.csrf, security.required);
    router.get('/collections', async (req, res) =>
        res.json(
            await rows(
                `SELECT c.id,c.name,coalesce(array_agg(s.question_id ORDER BY s.question_id) FILTER(WHERE s.question_id IS NOT NULL),'{}') AS questions
        FROM saved_collections c LEFT JOIN saved_questions s ON c.id=s.collection_id WHERE c.owner_id=$1 GROUP BY c.id ORDER BY c.name`,
                [res.locals.userId]
            )
        )
    );
    router.get(
        '/collections/:id/questions',
        validate(Joi.object({ id: Joi.string().uuid().required() }), 'params'),
        validate(Joi.object({ page: Joi.number().integer().min(1).max(1000).default(1) }), 'query'),
        async (req, res) => {
            const questions = await rows(
                `SELECT q.*,count(*) OVER()::int AS total FROM library_questions q JOIN saved_questions s ON s.question_id=q.id
        JOIN saved_collections c ON c.id=s.collection_id WHERE c.id=$1 AND c.owner_id=$2 ORDER BY q.id LIMIT 12 OFFSET $3`,
                [req.params.id, res.locals.userId, (res.locals.input.page - 1) * 12]
            );
            res.json({ questions, total: questions[0]?.total || 0 });
        }
    );
    router.post(
        '/collections',
        limiter(30),
        validate(Joi.object({ name: Joi.string().trim().min(1).max(80).required() }).required()),
        async (req, res) => {
            const collection = await db.transaction(async t => {
                const { one } = queries(db, t);
                await one('SELECT id FROM users WHERE id=$1 FOR UPDATE', [res.locals.userId]);
                const old = await one('SELECT id,name FROM saved_collections WHERE owner_id=$1 AND name=$2', [
                    res.locals.userId,
                    req.body.name
                ]);
                if (old) return old;
                const { count } = await one('SELECT count(*) FROM saved_collections WHERE owner_id=$1', [
                    res.locals.userId
                ]);
                requireValue(Number(count) < 32, 409, 'Collection limit reached.');
                return one('INSERT INTO saved_collections(owner_id,name) VALUES($1,$2) RETURNING id,name', [
                    res.locals.userId,
                    req.body.name
                ]);
            });
            res.json(collection);
        }
    );
    router
        .route('/collections/:id/questions/:question')
        .all(
            validate(Joi.object({ id: Joi.string().uuid().required(), question: word.required() }), 'params')
        )
        .post(async (req, res) => {
            const row = await one(
                `INSERT INTO saved_questions SELECT c.id,q.id FROM saved_collections c,questions q
            WHERE c.owner_id=$1 AND c.id=$2 AND q.id=$3 ON CONFLICT(collection_id,question_id) DO UPDATE SET question_id=excluded.question_id RETURNING question_id`,
                [res.locals.userId, req.params.id, req.params.question]
            );
            requireValue(row, 404, 'Collection or question unavailable.');
            res.sendStatus(204);
        })
        .delete(async (req, res) => {
            await rows(
                'DELETE FROM saved_questions s USING saved_collections c WHERE s.collection_id=c.id AND c.owner_id=$1 AND c.id=$2 AND s.question_id=$3',
                [res.locals.userId, req.params.id, req.params.question]
            );
            res.sendStatus(204);
        });
    return router;
};
