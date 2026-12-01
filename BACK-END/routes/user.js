const express = require('express');
const { linkParams } = require('../validations/messageValidation');
const validate = require('../middleware/validator');

const { publicImage } = require('./profile');

module.exports = function userRoutes(messaging, avatars, covers, security) {
    const router = express.Router();
    router.post('/', (req, res) => res.status(410).json({ error: 'Use /api/auth/register.' }));
    publicImage(router, avatars, security, 'avatar');
    publicImage(router, covers, security, 'cover');
    // /u/{username}: the public profile by name. Usernames are at least three characters, so "u" is free.
    router.get('/by-name/:name', security.noStore, async (req, res) => {
        const found = req.params.name.length <= 128 && (await messaging.profileByName(req.params.name));
        if (!found) return res.status(404).json({ error: 'Profile not found.' });
        res.json(found);
    });
    // An older /send/{id} link opens the account's message link while that link is public.
    router.get('/:linkId/address', security.noStore, validate(linkParams, 'params'), async (req, res) => {
        const address = await messaging.linkAddress(req.params.linkId);
        if (!address) return res.status(404).json({ error: 'Link unavailable.' });
        res.json(address);
    });
    router.get('/:linkId', security.noStore, validate(linkParams, 'params'), async (req, res) => {
        const profile = await messaging.publicProfile(req.params.linkId);
        if (!profile) return res.status(404).json({ error: 'Profile not found.' });
        res.json({ profile });
    });
    return router;
};
