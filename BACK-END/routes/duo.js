const express = require('express'),
    Joi = require('joi');
const validate = require('../middleware/validator'),
    limiter = require('../middleware/rateLimiter');
const { requireValue } = require('../services/product-db');
const { answerSchema } = require('./studio');
const idParams = Joi.object({ id: Joi.string().uuid().required() });
module.exports = function duoRoutes(duo, security) {
    const r = express.Router();
    r.use(security.noStore, security.csrf, limiter(180));
    r.get('/', security.required, async (req, res) => res.json(await duo.list(res.locals.userId)));
    r.post(
        '/',
        security.required,
        limiter(10),
        validate(
            Joi.object({
                rounds: Joi.number().valid(5, 10, 20, 50).required(),
                categories: Joi.array().items(Joi.string().max(40)).unique().max(10),
                collection: Joi.string().uuid(),
                questions: Joi.array().items(Joi.string().max(80)).unique().max(50)
            }).required()
        ),
        async (req, res) => res.status(201).json(await duo.create(res.locals.userId, req.body))
    );
    r.post(
        '/join',
        limiter(15),
        validate(
            Joi.object({
                invite: Joi.string()
                    .pattern(/^[\w-]{43}$/)
                    .required(),
                asGuest: Joi.boolean()
            }).required()
        ),
        async (req, res) => {
            const user = await security.user(req);
            requireValue(user || req.body.asGuest === true, 401, 'Sign in or choose guest access.');
            const result = await duo.join(req.body.invite, user);
            if (result.guest) security.setGuest(res, result.guest);
            res.json({ id: result.id, participantType: user ? 'account' : 'guest' });
        }
    );
    r.use('/:id', validate(idParams, 'params'), async (req, res, next) => {
        const user = await security.user(req);
        const guest = user ? null : await duo.guest(security.getGuest(req));
        if (!user && !guest)
            return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
        res.locals.actor = { user, guest };
        next();
    });
    r.get('/:id', async (req, res) => res.json(await duo.state(req.params.id, res.locals.actor)));
    r.post(
        '/:id',
        validate(
            Joi.object({
                action: Joi.string().valid('invite', 'end', 'skip', 'next', 'discuss', 'answer').required(),
                round: Joi.when('action', {
                    is: Joi.valid('answer', 'skip', 'next', 'discuss'),
                    then: Joi.number().integer().min(1).max(50).required()
                }),
                comment: Joi.when('action', {
                    is: 'discuss',
                    then: require('../validations/text')(1, 500),
                    otherwise: Joi.forbidden()
                }),
                answer: Joi.when('action', {
                    is: 'answer',
                    then: answerSchema.required(),
                    otherwise: Joi.forbidden()
                })
            }).required()
        ),
        async (req, res) => res.json(await duo.act(req.params.id, res.locals.actor, req.body))
    );
    return r;
};
