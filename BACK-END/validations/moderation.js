const Joi = require('joi');
const textBetween = require('./text');

const reportBody = Joi.object({
    category: Joi.string().valid('harassment', 'threats', 'hate', 'sexual', 'spam', 'other').required(),
    description: textBetween(1, 500).optional().allow(null, '')
}).required();

const publicReportBody = reportBody.keys({
    category: reportBody.extract('category').valid('privacy', 'impersonation')
});

module.exports = { reportBody, publicReportBody };
