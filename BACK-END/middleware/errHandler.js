const { ProductError } = require('../services/product-db');
const parserErrors = new Map([
    ['entity.parse.failed', [400, 'Invalid JSON.']],
    ['request.aborted', [400, 'Request interrupted.']],
    ['request.size.invalid', [400, 'Invalid request size.']],
    ['entity.too.large', [413, 'Request body too large.']],
    ['charset.unsupported', [415, 'Unsupported character set.']],
    ['encoding.unsupported', [415, 'Unsupported content encoding.']]
]);

module.exports = (err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof ProductError)
        return res.status(err.status).json({ error: err.message, ...(err.code && { code: err.code }) });
    const parserError = parserErrors.get(err.type);
    if (parserError) return res.status(parserError[0]).json({ error: parserError[1] });
    if (err instanceof URIError) return res.status(400).json({ error: 'Invalid URL.' });
    if (err.name === 'SequelizeUniqueConstraintError') {
        return res.status(409).json({ error: 'The requested identifier is already in use.' });
    }
    console.error(
        JSON.stringify({ level: 'error', event: 'request_failed', code: err.original?.code || err.name })
    );
    return res.status(500).json({ error: 'Something went wrong.' });
};
