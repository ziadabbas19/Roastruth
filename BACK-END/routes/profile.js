const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');
const { profileSchema, username } = require('../validations/profile');
const { linkParams } = require('../validations/messageValidation');
const { replyId } = require('../validations/replies');
const { maxBytes, formats } = require('../services/avatars');

const avatarParams = Joi.object({ id: replyId }).required();
const publicAvatarParams = linkParams.keys({ id: replyId });
const actor = (req, res) => res.locals.userId;

function sendAvatar(res, data) {
    if (!data) return res.status(404).json({ error: 'Avatar not found.' });
    return res.type('image/webp').send(data);
}

function ownerProfile(router, messaging, { limits, usernames, avatars }) {
    router.get('/profile', async (req, res) => {
        res.json({ profile: await messaging.profile(res.locals.userId) });
    });
    router.patch('/profile', validate(profileSchema(limits)), async (req, res) => {
        res.json({ profile: await messaging.updateProfile(res.locals.userId, req.body) });
    });
    router.post('/profile/regenerate-link', createLimiter(5), async (req, res) => {
        res.json({ profile: await messaging.updateProfile(res.locals.userId, { regenerate: true }) });
    });
    router.get(
        '/profile/username',
        createLimiter(20, actor),
        validate(username, 'query'),
        async (req, res) => {
            res.json({ available: await usernames.available(res.locals.userId, res.locals.input.username) });
        }
    );
    router.patch('/profile/username', createLimiter(5, actor), validate(username), async (req, res) => {
        const result = await usernames.change(res.locals.userId, req.body.username);
        if (result.status === 'cooldown') {
            return res
                .status(409)
                .json({ error: 'Username change cooldown is active.', nextEligibleAt: result.next });
        }
        if (result.status === 'taken') return res.status(409).json({ error: 'Username is unavailable.' });
        if (result.status === 'reserved')
            return res.status(400).json({ error: 'That username is reserved.' });
        return res.json({ profile: await messaging.profile(res.locals.userId) });
    });
    router.post(
        '/profile/avatar',
        createLimiter(10),
        createLimiter(6, actor),
        express.raw({ type: Object.keys(formats), limit: maxBytes, inflate: false }),
        async (req, res) => {
            const contentType = req.is(Object.keys(formats));
            if (!contentType) return res.status(415).json({ error: 'Expected JPEG, PNG, or WebP.' });
            if (!(await avatars.upload(res.locals.userId, req.body, contentType))) {
                return res.status(400).json({ error: 'Invalid or unsupported avatar image.' });
            }
            return res.json({ profile: await messaging.profile(res.locals.userId) });
        }
    );
    router.delete('/profile/avatar', createLimiter(6, actor), async (req, res) => {
        await avatars.remove(res.locals.userId);
        res.json({ profile: await messaging.profile(res.locals.userId) });
    });
    router.get('/profile/avatar/:id', validate(avatarParams, 'params'), async (req, res) =>
        sendAvatar(res, await avatars.privateImage(res.locals.userId, req.params.id))
    );
}

function publicAvatar(router, avatars, security) {
    router.get(
        '/:linkId/avatar/:id',
        security.noStore,
        validate(publicAvatarParams, 'params'),
        async (req, res) => sendAvatar(res, await avatars.publicImage(req.params.linkId, req.params.id))
    );
}

module.exports = { ownerProfile, publicAvatar };
