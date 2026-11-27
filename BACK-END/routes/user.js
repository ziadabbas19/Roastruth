const express = require('express');
const { createUser } = require('../controllers/userController');
const { userSchema } = require('../validations/userValidation');
const validate = require('../middleware/validator');
const createLimiter = require('../middleware/rateLimiter');

module.exports = function userRoutes() {
    const router = express.Router();
    router.post('/', createLimiter(5), validate(userSchema), createUser);
    return router;
};
