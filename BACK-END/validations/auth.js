const Joi = require('joi');
const { username } = require('./profile');
const { userSchema } = require('./userValidation');

const email = Joi.string()
    .trim()
    .lowercase()
    .max(254)
    .email({ tlds: { allow: false }, allowUnicode: false });
const password = Joi.string()
    .custom((value, helpers) => {
        if (Buffer.byteLength(value) > 72 || /[\uD800-\uDFFF]/u.test(value)) {
            return helpers.error('password.invalid');
        }
        return value;
    })
    .messages({ 'password.invalid': 'Password must use at most 72 UTF-8 bytes and valid Unicode.' });

const registration = username.keys({
    email: email.required(),
    password: password
        .custom((value, helpers) =>
            Array.from(value).length < 12 || !value.trim() ? helpers.error('password.tooShort') : value
        )
        .messages({
            'password.tooShort': 'Password must contain at least 12 characters and a non-space character.'
        })
        .required()
});

const login = Joi.object({
    email,
    username: userSchema.extract('username').optional(),
    password: password.required()
})
    .xor('email', 'username')
    .required();

module.exports = { registration, login };
