const { createCipheriv, createDecipheriv, createHmac, randomBytes } = require('node:crypto');
const { queries } = require('./product-db');

module.exports = function delivery(db, secret) {
    const key = createHmac('sha256', secret).update('roastruth delivery encryption v1').digest();
    function seal(payload, dedupe) {
        const iv = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', key, iv);
        cipher.setAAD(Buffer.from(dedupe));
        const data = Buffer.concat([cipher.update(JSON.stringify(payload)), cipher.final()]);
        return Buffer.concat([iv, cipher.getAuthTag(), data]);
    }
    function open(payload, dedupe) {
        const cipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12));
        cipher.setAAD(Buffer.from(dedupe));
        cipher.setAuthTag(payload.subarray(12, 28));
        return JSON.parse(Buffer.concat([cipher.update(payload.subarray(28)), cipher.final()]).toString());
    }
    return {
        async enqueue(channel, dedupe, payload, { owner = null, expires, delay = 0, transaction } = {}) {
            await queries(db, transaction).one(
                `INSERT INTO delivery_jobs(channel,dedupe,payload,user_id,expires_at,next_at)
                VALUES($1,$2,$3,$4,$5,now()+make_interval(secs=>$6)) ON CONFLICT(dedupe) DO NOTHING RETURNING id`,
                [
                    channel,
                    dedupe,
                    seal(payload, dedupe),
                    owner,
                    expires || new Date(Date.now() + 86400000),
                    delay
                ]
            );
        },
        async drain(senders) {
            const { one, rows } = queries(db);
            const jobs = await rows(
                `WITH candidates AS (SELECT id FROM delivery_jobs
                WHERE finished_at IS NULL AND expires_at>now() AND next_at<=now() AND attempts<5
                  AND channel=ANY($1::text[]) ORDER BY next_at LIMIT 20 FOR UPDATE SKIP LOCKED)
                UPDATE delivery_jobs j SET attempts=j.attempts+1,next_at=now()+interval '60 seconds'
                FROM candidates c WHERE j.id=c.id RETURNING j.*`,
                [Object.keys(senders)]
            );
            await Promise.all(
                jobs.map(async job => {
                    try {
                        await senders[job.channel](open(job.payload, job.dedupe), job.id, job.user_id);
                        await one(
                            "UPDATE delivery_jobs SET finished_at=now(),payload=''::bytea WHERE id=$1 RETURNING id",
                            [job.id]
                        );
                    } catch (error) {
                        await one(
                            `UPDATE delivery_jobs SET next_at=now()+make_interval(secs=>$2),
                        finished_at=CASE WHEN $3 OR attempts>=5 THEN now() END,
                        failed_at=CASE WHEN $3 OR attempts>=5 THEN now() END,
                        payload=CASE WHEN $3 OR attempts>=5 THEN ''::bytea ELSE payload END WHERE id=$1 RETURNING id`,
                            [job.id, 15 * 2 ** job.attempts, Boolean(error.permanent)]
                        );
                        if (error.permanent || job.attempts >= 5)
                            console.warn(JSON.stringify({ event: 'delivery_failed', channel: job.channel }));
                    }
                })
            );
        },
        async sweep() {
            await queries(db).rows(`DELETE FROM delivery_jobs WHERE expires_at<now() AND
                (finished_at IS NULL OR finished_at<now()-interval '7 days') RETURNING id`);
        }
    };
};
