const express = require('express');
const Joi = require('joi');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');
const { profileSchema, username, messageLink, linkCheck } = require('../validations/profile');
const { linkParams } = require('../validations/messageValidation');
const { replyId, feed } = require('../validations/replies');
const { maxBytes, coverMaxBytes, formats } = require('../services/avatars');

const { coverChoice } = require('../validations/cover');

const imageParams = Joi.object({ id: replyId }).required();
const publicImageParams = linkParams.keys({ id: replyId });
const actor = (req, res) => res.locals.userId;

/**
 * An image never changes under its key, so the key is its ETag. The browser keeps it privately and
 * asks again every time; access was already checked, so a hidden or suspended profile gets 404.
 */
async function sendImage(req, res, service, key) {
    if (!key) return res.status(404).json({ error: 'Profile image not found.' });
    res.set({ 'Cache-Control': 'private, no-cache', ETag: '"' + key + '"' });
    if (req.fresh) return res.status(304).end();
    const data = await service.read(key);
    if (!data) return res.status(404).json({ error: 'Profile image not found.' });
    return res.type('image/webp').send(data);
}

function ownerProfile(router, messaging, { limits, usernames, avatars, covers, replies }) {
    router.get('/profile', async (req, res) => {
        res.json({ profile: await messaging.profile(res.locals.userId) });
    });
    router.get('/profile/stats', async (req, res) => {
        res.json({ stats: await messaging.ownerStats(res.locals.userId) });
    });
    router.get('/profile/feed', validate(feed, 'query'), async (req, res) => {
        const result = await replies.feed(res.locals.userId, res.locals.input, true);
        if (result.invalid) return res.status(400).json({ error: 'Invalid cursor.' });
        return res.json(result);
    });
    router.patch('/profile', validate(profileSchema(limits)), async (req, res) => {
        res.json({ profile: await messaging.updateProfile(res.locals.userId, req.body) });
    });
    // The message link: plain username or name~ending. Only the active one receives messages.
    router.get('/profile/message-link', async (req, res) => {
        res.json({ link: await usernames.messageLink(res.locals.userId) });
    });
    router.get(
        '/profile/message-link/check',
        createLimiter(40, actor),
        validate(linkCheck, 'query'),
        async (req, res) => {
            res.json(await usernames.checkLink(res.locals.userId, res.locals.input.ending));
        }
    );
    router.patch(
        '/profile/message-link',
        createLimiter(10, actor),
        validate(messageLink),
        async (req, res) => {
            const link = await usernames.setLink(res.locals.userId, req.body.ending);
            if (!link) return res.status(409).json({ error: 'That link is taken.', code: 'LINK_TAKEN' });
            return res.json({ link, profile: await messaging.profile(res.locals.userId) });
        }
    );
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
    const save = async (req, res) => res.json({ profile: await messaging.profile(res.locals.userId) });

    function ownerImage(kind, service, bytes) {
        const path = '/profile/' + kind;
        router.post(
            path,
            createLimiter(10),
            createLimiter(6, actor),
            express.raw({ type: Object.keys(formats), limit: bytes, inflate: false }),
            async (req, res) => {
                const contentType = req.is(Object.keys(formats));
                if (!contentType) return res.status(415).json({ error: 'Expected JPEG, PNG, or WebP.' });
                if (!(await service.upload(res.locals.userId, req.body, contentType))) {
                    return res.status(400).json({ error: 'Invalid or unsupported profile image.' });
                }
                return save(req, res);
            }
        );
        router.delete(path, createLimiter(6, actor), async (req, res) => {
            await service.remove(res.locals.userId);
            return save(req, res);
        });
        router.get(path + '/:id', validate(imageParams, 'params'), async (req, res) =>
            sendImage(req, res, service, await service.privateImage(res.locals.userId, req.params.id))
        );
    }

    ownerImage('avatar', avatars, maxBytes);
    ownerImage('cover', covers, coverMaxBytes);
    router.patch('/profile/cover', createLimiter(15, actor), validate(coverChoice), async (req, res) => {
        await covers.choose(res.locals.userId, req.body.preset);
        return save(req, res);
    });
}

function publicImage(router, service, security, kind) {
    router.get(
        '/:linkId/' + kind + '/:id',
        security.noStore,
        validate(publicImageParams, 'params'),
        async (req, res) =>
            sendImage(req, res, service, await service.publicImage(req.params.linkId, req.params.id))
    );
}

module.exports = { ownerProfile, publicImage, sendImage };
