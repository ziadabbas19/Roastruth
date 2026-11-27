const Joi = require('joi');
const textBetween = require('./text');
const { visibility } = require('./profile');

const replyId = Joi.string().guid({ version: 'uuidv4' }).required();
const replyParams = Joi.object({ id: replyId }).required();
const feed = Joi.object({
    limit: Joi.number().integer().min(1).max(50).default(15),
    cursor: Joi.string()
        .max(240)
        .pattern(/^[A-Za-z0-9_-]+$/)
}).required();

function replySchemas(limit) {
    const content = textBetween(1, limit);
    return {
        create: Joi.object({ content, visibility }).required(),
        edit: Joi.object({ content: content.optional(), visibility }).min(1).required()
    };
}

module.exports = { replyId, replyParams, feed, replySchemas };
