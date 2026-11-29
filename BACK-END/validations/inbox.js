const Joi = require('joi');
const textBetween = require('./text');

const messageId = Joi.object({ id: Joi.string().guid({ version: 'uuidv4' }).required() }).required();
const inbox = Joi.object({
    target: Joi.string().guid({ version: 'uuidv4' }),
    type: Joi.string().valid('message', 'response'),
    prompt: Joi.string().hex().length(12),
    status: Joi.string().valid('all', 'read', 'unread').default('all'),
    folder: Joi.string().valid('all', 'inbox', 'archive').default('inbox'),
    reply: Joi.string().valid('all', 'unreplied', 'replied', 'published', 'private').default('all'),
    search: textBetween(1, 100).optional().allow(''),
    sort: Joi.string().valid('newest', 'oldest').default('newest'),
    limit: Joi.number().integer().min(1).max(100).default(25),
    cursor: Joi.string()
        .max(256)
        .pattern(/^[A-Za-z0-9_-]+$/)
}).required();
const messageStates = Joi.object({ read: Joi.boolean(), archived: Joi.boolean() }).min(1).required();
module.exports = { messageId, inbox, messageStates };
