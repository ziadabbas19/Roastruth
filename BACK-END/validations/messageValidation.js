const Joi = require('joi');
const textBetween = require('./text');

const linkParams = Joi.object({
    linkId: Joi.string()
        .pattern(/^(?:[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/)
        .messages({ 'string.pattern.base': 'Invalid public link.' })
        .required()
}).required();

const messageSchema = Joi.object({ content: textBetween(2, 2000) }).required();

module.exports = { linkParams, messageSchema };
