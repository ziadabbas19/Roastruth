const express = require('express');
const { linkParams } = require('../validations/messageValidation');
const validate = require('../middleware/validator');

const { publicAvatar } = require('./profile');

module.exports = function userRoutes(messaging, avatars, security) {
    const router = express.Router();
    router.post('/', (req, res) => res.status(410).json({ error: 'Use /api/auth/register.' }));
    publicAvatar(router, avatars, security);
    router.get('/:linkId', security.noStore, validate(linkParams, 'params'), async (req, res) => {
        const profile = await messaging.publicProfile(req.params.linkId);
        if (!profile) return res.status(404).json({ error: 'Profile not found.' });
        res.json({ profile });
    });
    return router;
};
