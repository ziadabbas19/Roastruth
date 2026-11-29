const express = require('express'),
    Joi = require('joi');
const validate = require('../middleware/validator'),
    limiter = require('../middleware/rateLimiter'),
    text = require('../validations/text');
const { formats, coverMaxBytes } = require('../services/avatars');
const { requireValue } = require('../services/product-db');
const localized = limit =>
    Joi.object({ en: text(1, limit).optional(), ar: text(1, limit).optional() }).min(1);
const answerSchema = Joi.object({
    locale: Joi.string().valid('en', 'ar').required(),
    optionId: Joi.string().max(40),
    text: text(1, 1500).optional()
}).required();
const design = Joi.object({
    palette: Joi.string().valid('wine', 'sand', 'forest', 'ink'),
    color: Joi.string().pattern(/^#[0-9a-f]{6}$/i),
    gradient: Joi.boolean(),
    font: Joi.string().valid('sans', 'serif', 'mono'),
    align: Joi.string().valid('start', 'center', 'end'),
    size: Joi.string().valid('small', 'medium', 'large'),
    layout: Joi.string().valid(
        'classic',
        'framed',
        'minimal',
        'signature',
        'editorial',
        'cinematic',
        'clean',
        'midnight',
        'vintage',
        'abstract',
        'glass',
        'bold',
        'mono',
        'photo',
        'duo'
    ),
    avatar: Joi.boolean(),
    username: Joi.boolean(),
    choices: Joi.boolean()
}).required();
const schema = Joi.object({
    kind: Joi.string().valid('preset', 'library', 'custom').required(),
    source: Joi.when('kind', {
        is: 'custom',
        then: Joi.forbidden(),
        otherwise: Joi.string().max(80).required()
    }),
    question: Joi.when('kind', { is: 'custom', then: localized(320).required(), otherwise: Joi.forbidden() }),
    options: Joi.array().items(localized(72)).min(2).max(5),
    other: Joi.boolean(),
    backgroundId: Joi.string().uuid(),
    design
}).required();
module.exports = function studioRoutes(studio, security, turnstile) {
    const r = express.Router();
    r.use(security.noStore);
    r.get('/presets', (req, res) => res.json(studio.presets));
    const path = req => (req.params.code ? 'q/' + req.params.code : req.params.preset);
    const publicPaths = ['/p/:handle/q/:code', '/p/:handle/:preset'];
    r.get(publicPaths, async (req, res) => {
        const p = await studio.resolve(req.params.handle, path(req));
        requireValue(p, 404, 'Question unavailable.');
        res.json(p);
    });
    r.post(
        publicPaths,
        security.csrf,
        limiter(8),
        validate(answerSchema),
        ...(turnstile ? [turnstile.guard('question')] : []),
        async (req, res) => {
            await studio.answer(req.params.handle, path(req), req.body, security.sender(req, res));
            res.sendStatus(201);
        }
    );
    r.get(
        publicPaths.map(p => p + '/background'),
        async (req, res) => {
            const b = await studio.publicBackground(req.params.handle, path(req));
            requireValue(b, 404, 'Background unavailable.');
            res.type('image/webp').send(b);
        }
    );
    r.use(security.csrf, security.required);
    r.get('/links', async (req, res) => res.json(await studio.list(res.locals.userId)));
    r.post('/links', limiter(25), validate(schema), async (req, res) =>
        res.status(201).json(await studio.publish(res.locals.userId, req.body))
    );
    r.delete('/links/:id', async (req, res) => {
        await studio.disable(res.locals.userId, req.params.id);
        res.sendStatus(204);
    });
    r.post(
        '/backgrounds',
        limiter(8),
        express.raw({ type: Object.keys(formats), limit: coverMaxBytes, inflate: false }),
        async (req, res) =>
            res
                .status(201)
                .json({ id: await studio.upload(res.locals.userId, req.body, req.is(Object.keys(formats))) })
    );
    r.get(
        '/backgrounds/:id',
        validate(Joi.object({ id: Joi.string().uuid().required() }), 'params'),
        async (req, res) => {
            const b = await studio.privateBackground(res.locals.userId, req.params.id);
            requireValue(b, 404, 'Background unavailable.');
            res.type('image/webp').send(b);
        }
    );
    return r;
};
module.exports.answerSchema = answerSchema;
