const Joi = require('joi');

const coverPresets = [
    'mountains',
    'ocean',
    'stars',
    'gradient',
    'geometry',
    'forest',
    'twilight',
    'sunset',
    'clouds',
    'mono',
    'midnight',
    'solid'
];
const coverChoice = Joi.object({
    preset: Joi.string()
        .valid(...coverPresets)
        .required()
}).required();

module.exports = { coverChoice };
