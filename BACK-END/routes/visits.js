const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validator');
const limit = require('../middleware/rateLimiter');
const { linkParams, addressParams } = require('../validations/messageValidation');
const { sources } = require('../services/visits');

const visit = Joi.object({
    handle: addressParams.extract('handle').optional(),
    prompt: Joi.string().pattern(/^(?:[a-z0-9-]{1,32}|q\/[a-f0-9]{12})$/),
    profile: linkParams.extract('linkId').optional(),
    source: Joi.string()
        .valid(...sources)
        .required()
})
    .xor('handle', 'profile')
    .with('prompt', 'handle')
    .required();

/** A loaded page reports its own visit. The answer is the same whether or not the visit counts. */
function publicVisits(visits, security) {
    const router = express.Router();
    router.post(
        '/',
        security.noStore,
        security.csrf,
        limit(30),
        validate(visit),
        limit(300, req => (req.body.handle || req.body.profile).toLowerCase()),
        async (req, res) => {
            await visits.record(req.body, {
                agent: req.get('user-agent'),
                account: await security.account(req),
                sender: security.knownSender(req),
                visitor: security.visitor(req, res)
            });
            res.sendStatus(204);
        }
    );
    return router;
}

function ownerVisits(visits, security) {
    const router = express.Router();
    router.use(security.noStore, security.required);
    router.get('/', validate(Joi.object({ after: Joi.string().max(180) }), 'query'), async (req, res) => {
        const page = await visits.list(res.locals.userId, res.locals.input.after);
        return page ? res.json(page) : res.status(400).json({ error: 'Invalid cursor.' });
    });
    // The browser knows its time zone, so it says when its day or week started.
    router.get(
        '/count',
        validate(Joi.object({ since: Joi.date().iso().required() }), 'query'),
        async (req, res) => res.json({ count: await visits.count(res.locals.userId, res.locals.input.since) })
    );
    return router;
}

module.exports = { publicVisits, ownerVisits };
