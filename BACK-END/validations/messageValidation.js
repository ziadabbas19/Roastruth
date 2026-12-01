const Joi = require('joi');
const textBetween = require('./text');

const linkParams = Joi.object({
    linkId: Joi.string()
        .pattern(/^(?:[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/)
        .messages({ 'string.pattern.base': 'Invalid public link.' })
        .required()
}).required();

// A message link: the plain username link or name~ending. Addresses are compared casefolded in the database.
const addressParams = Joi.object({ handle: Joi.string().min(1).max(128).required() }).required();

// badge: whether a later follow-up from this browser may show the "Original asker" badge.
const messageSchema = Joi.object({
    content: textBetween(2, 2000),
    badge: Joi.boolean().default(true)
}).required();

module.exports = { linkParams, addressParams, messageSchema };
