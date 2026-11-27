module.exports =
    (schema, source = 'body') =>
    (req, res, next) => {
        if (source === 'body' && !req.is('application/json')) {
            return res.status(415).json({ error: 'Expected an application/json request body.' });
        }
        const { error, value } = schema.validate(req[source]);
        if (error) {
            return res.status(400).json({
                error:
                    error.details[0].type === 'object.unknown'
                        ? 'Unexpected request field.'
                        : error.details[0].message
            });
        }
        if (source === 'query') res.locals.input = value;
        else req[source] = value;
        next();
    };
