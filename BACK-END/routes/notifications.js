const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validator');
const limit = require('../middleware/rateLimiter');
const { locale } = require('../validations/auth');
const owner = (req, res) => res.locals.userId;
const id = Joi.object({ id: Joi.string().uuid({ version: 'uuidv4' }).required() }).required();
const item = Joi.object({
    inApp: Joi.boolean().required(),
    push: Joi.boolean().required(),
    email: Joi.string().valid('off', 'immediate', 'digest').required()
}).required();
const settings = Joi.object({
    locale,
    preferences: Joi.object({ message: item, response: item, duo: item, security: item }).required()
}).required();
const device = Joi.object({
    endpoint: Joi.string().max(2048).required(),
    label: Joi.string().trim().max(45).default('Browser'),
    keys: Joi.object({
        p256dh: Joi.string().max(90).required(),
        auth: Joi.string().max(24).required()
    }).required()
}).required();
const missing = res => res.status(404).json({ error: 'Not found.' });

module.exports = function notificationRoutes(notifications, security) {
    const router = express.Router();
    router.use(security.noStore, security.csrf, security.required);
    router.get('/', validate(Joi.object({ after: Joi.string().max(180) }), 'query'), async (req, res) => {
        const page = await notifications.list(owner(req, res), res.locals.input.after);
        return page ? res.json(page) : res.status(400).json({ error: 'Invalid cursor.' });
    });
    router.get('/unread', async (req, res) =>
        res.json({ count: await notifications.unread(owner(req, res)) })
    );
    router.get('/preferences', async (req, res) =>
        res.json({
            ...(await notifications.preferences(owner(req, res))),
            pushKey: notifications.pushKey || null
        })
    );
    router.patch('/preferences', limit(20, owner), validate(settings), async (req, res) => {
        await notifications.savePreferences(owner(req, res), req.body.preferences, req.body.locale);
        res.sendStatus(204);
    });
    router.post('/read-all', limit(20, owner), async (req, res) => {
        await notifications.readAll(owner(req, res));
        res.sendStatus(204);
    });
    router.get('/devices', async (req, res) =>
        res.json({ devices: await notifications.devices(owner(req, res)) })
    );
    router.post('/devices', limit(10, owner), validate(device), async (req, res) => {
        const actor = await security.active(req);
        if (!actor || !(await notifications.addDevice(actor, req.body)))
            return res.status(400).json({ error: 'Push subscription is unavailable or invalid.' });
        res.sendStatus(201);
    });
    router.delete('/devices/:id', limit(20, owner), validate(id, 'params'), async (req, res) =>
        (await notifications.removeDevice(owner(req, res), req.params.id))
            ? res.sendStatus(204)
            : missing(res)
    );
    for (const [method, remove] of [
        ['patch', false],
        ['delete', true]
    ]) {
        router[method]('/:id', limit(45, owner), validate(id, 'params'), async (req, res) =>
            (await notifications.change(owner(req, res), req.params.id, remove))
                ? res.sendStatus(204)
                : missing(res)
        );
    }
    return router;
};
