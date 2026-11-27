const Joi = require('joi');
const textBetween = require('./text');

const decisions = ['reviewed', 'dismissed'];
const reportBody = Joi.object({
    category: Joi.string().valid('harassment', 'threats', 'hate', 'sexual', 'spam', 'other').required(),
    description: textBetween(1, 500).optional().allow(null, '')
}).required();

const reportQueue = Joi.object({
    status: Joi.string()
        .valid('all', 'pending', ...decisions)
        .default('pending'),
    cursor: Joi.string().guid({ version: 'uuidv4' }),
    limit: Joi.number().integer().min(1).max(50).default(20)
}).required();

const decisionBody = Joi.object({
    decision: Joi.string()
        .valid(...decisions)
        .required()
}).required();

module.exports = { reportBody, reportQueue, decisionBody };
