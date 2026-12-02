const assert = require('node:assert/strict');
const { createHmac, randomBytes, randomInt } = require('node:crypto');
const { totp } = require('../services/admin/security');

const proxySecret = randomBytes(32);

// Every request arrives from a different network address through the trusted frontend,
// which keeps rate limits per request and shows that verification never relies on the IP.
function edge(method, path) {
    const ip = `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
    const stamp = String(Date.now());
    const proof = createHmac('sha256', proxySecret)
        .update([method, path.split('?')[0], ip, stamp].join('\n'))
        .digest('base64url');
    return { 'X-Roastruth-Edge-IP': ip, 'X-Roastruth-Edge-Time': stamp, 'X-Roastruth-Edge-Proof': proof };
}

function client(base) {
    const jar = new Map();
    return {
        jar,
        async call(path, { method = 'GET', body, headers } = {}) {
            const response = await fetch(base + path, {
                method,
                headers: {
                    cookie: [...jar.values()].join('; '),
                    'Content-Type': 'application/json',
                    'X-Roastruth-Request': '1',
                    ...edge(method, path),
                    ...headers
                },
                body: body === undefined ? undefined : JSON.stringify(body)
            });
            for (const raw of response.headers.getSetCookie()) {
                const [pair] = raw.split(';');
                jar.set(pair.split('=')[0], pair);
            }
            return response;
        }
    };
}

async function expectStatus(operation, code) {
    const response = await operation;
    assert.equal(response.status, code, await response.clone().text());
    return response;
}

const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const decodeBase32 = secret =>
    Buffer.from(
        [...secret]
            .map(char => alphabet.indexOf(char).toString(2).padStart(5, '0'))
            .join('')
            .match(/.{8}/g)
            .map(bits => parseInt(bits, 2))
    );
/** The authenticator code for the current step, or a later unused one. */
const authenticatorCode = (secret, after = -1) =>
    totp(decodeBase32(secret), Math.max(Math.floor(Date.now() / 30000), after + 1));

/** Enrolls two-step verification for a staff account and unlocks the console. */
async function enrollStaff(call, password) {
    const enrolled = await expectStatus(
        call('/api/admin/mfa/enroll', { method: 'POST', body: { password } }),
        200
    );
    const { secret, uri } = await enrolled.json();
    const confirmed = await expectStatus(
        call('/api/admin/mfa/confirm', {
            method: 'POST',
            body: { password, code: authenticatorCode(secret) }
        }),
        200
    );
    const cookie = confirmed.headers
        .getSetCookie()
        .map(item => item.split(';')[0])
        .find(item => /^(__Host-)?rt_admin=/.test(item));
    return {
        secret,
        uri,
        cookie,
        recoveryCodes: (await confirmed.json()).recoveryCodes,
        response: confirmed
    };
}

module.exports = { client, expectStatus, proxySecret, authenticatorCode, enrollStaff };
