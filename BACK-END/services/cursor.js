const uuid = /^[0-9a-f-]{36}$/;
const time = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;

/** Newest-first pages keyed by time and id. Select cursorTime(column) and one row more than a page. */
module.exports = {
    cursorTime: column =>
        `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorTime"`,
    /** The [time, id] a page starts after, [null, null] for the first page, or null when invalid. */
    readCursor(value) {
        if (!value) return [null, null];
        try {
            const [at, id] = JSON.parse(Buffer.from(value, 'base64url').toString());
            return typeof at === 'string' &&
                time.test(at) &&
                Number.isFinite(Date.parse(at)) &&
                typeof id === 'string' &&
                uuid.test(id)
                ? [at, id]
                : null;
        } catch {
            return null;
        }
    },
    pageOf(rows, size) {
        const items = rows.slice(0, size);
        const last = items.at(-1);
        const next =
            rows.length > size
                ? Buffer.from(JSON.stringify([last.cursorTime, last.id])).toString('base64url')
                : null;
        for (const item of items) delete item.cursorTime;
        return { items, next };
    }
};
