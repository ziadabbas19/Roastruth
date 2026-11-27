const Joi = require('joi');

// Keep the original Joi minimum in UTF-16 units. Cap storage by Unicode code points.
function textBetween(min, max) {
    return Joi.string()
        .trim()
        .custom((value, helpers) => {
            const length = Array.from(value).length;
            if (
                value.length < min ||
                length > max ||
                value.includes('\0') ||
                /[\uD800-\uDFFF]/u.test(value)
            ) {
                return helpers.error('string.invalidText');
            }
            return value;
        })
        .messages({ 'string.invalidText': `{{#label}} must contain ${min} to ${max} valid characters.` })
        .required();
}

module.exports = textBetween;
