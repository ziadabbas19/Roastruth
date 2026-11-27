const express = require('express');
const { linkParams } = require('../validations/messageValidation');
const validate = require('../middleware/validator');

module.exports = function userRoutes(messaging) {
    const router = express.Router();
    router.post('/', (req, res) => res.status(410).json({ error: 'Use /api/auth/register.' }));
    router.get('/:linkId', validate(linkParams, 'params'), async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const profile = await messaging.publicProfile(req.params.linkId);
        if (!profile) return res.status(404).json({ error: 'Profile not found.' });
        res.json({ profile });
    });
    return router;
};
