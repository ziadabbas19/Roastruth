const Joi = require('joi');
const textBetween = require('./text');

const uuid = Joi.string().guid().required();
const reason = textBetween(3, 500);
const localized = Joi.object({ en: textBetween(1, 1000), ar: textBetween(1, 1000) }).required();
const questionId = Joi.string().pattern(/^[a-z0-9-]{1,80}$/);
const cursor = Joi.string().pattern(/^[1-9]\d{0,18}$/);
// An IANA zone name the runtime knows, so daily totals follow the viewer's calendar day.
const timeZone = Joi.string()
    .max(64)
    .pattern(/^[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z0-9_+-]+){0,2}$/)
    .custom((value, helpers) => {
        try {
            new Intl.DateTimeFormat('en', { timeZone: value });
            return value;
        } catch {
            return helpers.error('any.invalid');
        }
    });

// A real calendar date written as YYYY-MM-DD.
const day = Joi.string()
    .pattern(/^\d{4}-\d\d-\d\d$/)
    .custom((value, helpers) =>
        new Date(value + 'T00:00:00Z').toISOString().startsWith(value) ? value : helpers.error('any.invalid')
    );
const userFilters = {
    q: Joi.string().trim().max(254).allow(''),
    status: Joi.string().valid('all', 'active', 'suspended').default('all'),
    role: Joi.string().valid('all', 'staff').default('all'),
    email: Joi.string().valid('all', 'verified', 'pending', 'none').default('all'),
    method: Joi.string().valid('all', 'password', 'google', 'x').default('all'),
    profile: Joi.string().valid('all', 'public', 'hidden').default('all'),
    sort: Joi.string().valid('newest', 'oldest', 'username').default('newest')
};

module.exports = {
    params: Joi.object({ id: uuid }).required(),
    image: Joi.object({ id: uuid, key: uuid }).required(),
    questionParams: Joi.object({ id: questionId.required() }).required(),
    password: Joi.object({ password: Joi.string().min(1).max(200).required() }).required(),
    confirm: Joi.object({
        password: Joi.string().min(1).max(200).required(),
        code: Joi.string()
            .pattern(/^\d{6}$/)
            .required()
    }).required(),
    unlock: Joi.object({
        code: Joi.string().pattern(/^\d{6}$/),
        recoveryCode: Joi.string()
            .trim()
            .pattern(/^[0-9A-Fa-f]{20}$/)
    })
        .xor('code', 'recoveryCode')
        .required(),
    // A preset number of days ending today, or explicit first and last days of up to a year.
    overview: Joi.object({
        days: Joi.number().integer().valid(7, 30, 90, 365).default(30),
        from: day,
        to: day,
        timeZone: timeZone.default('UTC')
    })
        .and('from', 'to')
        .custom((value, helpers) => {
            if (!value.from) return value;
            const span = (Date.parse(value.to) - Date.parse(value.from)) / 86400000;
            return span >= 0 && span < 366 ? value : helpers.error('any.invalid');
        })
        .required(),
    users: Joi.object({
        ...userFilters,
        page: Joi.number().integer().min(1).max(1000).default(1),
        limit: Joi.number().integer().min(1).max(50).default(25)
    }).required(),
    exportUsers: Joi.object({ ...userFilters, reason }).required(),
    activity: Joi.object({
        days: Joi.number().integer().valid(7, 30, 90).default(30),
        timeZone: timeZone.default('UTC')
    }).required(),
    published: Joi.object({ page: Joi.number().integer().min(1).max(1000).default(1) }).required(),
    reason: Joi.object({ reason }).required(),
    revoke: Joi.object({ reason, session: Joi.string().guid() }).required(),
    suspend: Joi.object({
        reason,
        days: Joi.number().integer().min(1).max(365).allow(null).default(null)
    }).required(),
    content: Joi.object({
        reason,
        field: Joi.string().valid('avatar', 'cover', 'bio').required()
    }).required(),
    messaging: Joi.object({ reason, locked: Joi.boolean().required() }).required(),
    reports: Joi.object({
        status: Joi.string().valid('all', 'pending', 'reviewed', 'dismissed').default('pending'),
        assigned: Joi.string().valid('all', 'me', 'unassigned').default('all'),
        cursor,
        limit: Joi.number().integer().min(1).max(50).default(20)
    }).required(),
    assign: Joi.object({
        assignee: Joi.alternatives(Joi.string().valid('me'), Joi.string().guid()).allow(null).required()
    }).required(),
    note: Joi.object({ note: textBetween(1, 1000) }).required(),
    decision: Joi.object({
        decision: Joi.string().valid('reviewed', 'dismissed', 'restricted').required(),
        reason: reason.optional()
    }).required(),
    questions: Joi.object({
        q: Joi.string().trim().max(120).allow(''),
        category: questionId,
        status: Joi.string().valid('all', 'active', 'disabled').default('all'),
        page: Joi.number().integer().min(1).max(1000).default(1)
    }).required(),
    createQuestion: Joi.object({
        categoryId: questionId.required(),
        question: localized,
        options: Joi.array().items(localized).min(2).max(3).required()
    }).required(),
    updateQuestion: Joi.object({
        categoryId: questionId,
        question: localized.optional(),
        options: Joi.array()
            .items(Joi.object({ id: Joi.string().valid('a', 'b', 'c').required(), label: localized }))
            .max(3)
            .unique('id'),
        disabled: Joi.boolean()
    })
        .min(1)
        .required(),
    grant: Joi.object({
        username: Joi.string().trim().min(1).max(64).required(),
        role: Joi.string().valid('owner', 'admin', 'moderator').required()
    }).required(),
    role: Joi.object({ role: Joi.string().valid('owner', 'admin', 'moderator').required() }).required(),
    audit: Joi.object({
        actor: Joi.string().trim().max(64).allow(''),
        action: Joi.string()
            .pattern(/^[a-z.]{1,40}$/)
            .allow(''),
        target: Joi.string()
            .pattern(/^[a-z]+:[\w-]{1,80}$/)
            .allow(''),
        outcome: Joi.string().valid('success', 'rejected', 'failed').allow(''),
        cursor,
        limit: Joi.number().integer().min(1).max(100).default(50)
    }).required()
};
