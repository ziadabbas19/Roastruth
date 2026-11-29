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
    locale: Joi.string().valid('en', 'ar').default('en'),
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
    locale: Joi.string().valid('en', 'ar').default('en'),
    password: password.required()
})
    .xor('email', 'username')
    .required();

const newPassword = password
    .custom((value, helpers) =>
        Array.from(value).length < 12 || !value.trim() ? helpers.error('string.min', { limit: 12 }) : value
    )
    .required();
const locale = Joi.string().valid('en', 'ar').default('en');
const code = Joi.string()
    .pattern(/^\d{8}$/)
    .required();
const requestCode = Joi.object({ locale, email: email.required() }).required();
const publicCompletion = Joi.object({ locale, email: email.required(), code }).required();
const ownerCompletion = Joi.object({ locale, code }).required();
const oauthStart = Joi.object({ locale, link: Joi.boolean().default(false) }).required();
const onboarding = username.keys({ locale, code: code.optional() }).required();
module.exports = {
    registration,
    login,
    emailAddress: email.required(),
    newPassword,
    locale,
    code,
    requestCode,
    publicCompletion,
    ownerCompletion,
    oauthStart,
    onboarding
};
