const {
    createCipheriv,
    createECDH,
    createPrivateKey,
    hkdfSync,
    randomBytes,
    timingSafeEqual
} = require('node:crypto');
const dns = require('node:dns/promises');
const https = require('node:https');
const { BlockList } = require('node:net');
const jwt = require('jsonwebtoken');

const providers = [
    'fcm.googleapis.com',
    'updates.push.services.mozilla.com',
    'push.services.mozilla.com',
    'push.apple.com',
    'notify.windows.com'
];
function endpointUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
        const url = new URL(value);
        const host = url.hostname;
        const approved =
            providers.includes(host) ||
            host.endsWith('.push.apple.com') ||
            host.endsWith('.notify.windows.com');
        return approved &&
            url.protocol === 'https:' &&
            !url.port &&
            !url.username &&
            !url.password &&
            !url.hash &&
            url.pathname !== '/'
            ? url
            : null;
    } catch {
        return null;
    }
}
const excluded = new BlockList();
for (const [ip, bits] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 3]
])
    excluded.addSubnet(ip, bits, 'ipv4');
for (const [ip, bits] of [
    ['2001::', 23],
    ['2001:db8::', 32],
    ['2002::', 16],
    ['3fff::', 20]
])
    excluded.addSubnet(ip, bits, 'ipv6');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');

function globalAddress({ address, family }) {
    return family === 4
        ? !excluded.check(address, 'ipv4')
        : family === 6 && globalV6.check(address, 'ipv6') && !excluded.check(address, 'ipv6');
}

function key(value, length) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
    const bytes = Buffer.from(value, 'base64url');
    return bytes.length === length && bytes.toString('base64url') === value ? bytes : null;
}

function validateSubscription(input) {
    const endpoint = endpointUrl(input.endpoint);
    const client = key(input.keys.p256dh, 65);
    if (!endpoint || !client || client[0] !== 4 || !key(input.keys.auth, 16)) return null;
    try {
        const check = createECDH('prime256v1');
        check.generateKeys();
        check.computeSecret(client);
    } catch {
        return null;
    }
    return { endpoint: endpoint.href, ...input.keys };
}

function encryptPush(payload, subscriber, salt = randomBytes(16), server = createECDH('prime256v1')) {
    let ephemeral;
    try {
        ephemeral = server.getPublicKey();
    } catch {
        ephemeral = server.generateKeys();
    }
    const client = key(subscriber.p256dh, 65);
    const secret = server.computeSecret(client);
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), client, ephemeral]);
    const hkdf = (material, seed, label, length) =>
        Buffer.from(hkdfSync('sha256', material, seed, label, length));
    const material = hkdf(secret, key(subscriber.auth, 16), info, 32);
    const cek = hkdf(material, salt, 'Content-Encoding: aes128gcm\0', 16);
    const nonce = hkdf(material, salt, 'Content-Encoding: nonce\0', 12);
    const cipher = createCipheriv('aes-128-gcm', cek, nonce);
    const recordSize = Buffer.alloc(5);
    recordSize.writeUInt32BE(4096);
    recordSize[4] = ephemeral.length;
    return Buffer.concat([
        salt,
        recordSize,
        ephemeral,
        cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])),
        cipher.final(),
        cipher.getAuthTag()
    ]);
}

function requestPush(url, headers, body, address) {
    return new Promise((resolve, reject) => {
        const request = https.request(
            url,
            {
                method: 'POST',
                headers,
                agent: false,
                servername: url.hostname,
                signal: AbortSignal.timeout(8000),
                lookup(_host, options, callback) {
                    if (options.all) callback(null, [address]);
                    else callback(null, address.address, address.family);
                }
            },
            response => {
                response.resume();
                resolve(response.statusCode);
            }
        );
        request.on('error', reject);
        request.end(body);
    });
}

function createWebPush(config, { lookup = dns.lookup, post = requestPush } = {}) {
    if (!config) return null;
    const publicKey = key(config.publicKey, 65);
    const privateKey = key(config.privateKey, 32);
    const contact = config.subject || '';
    if (
        !publicKey ||
        !privateKey ||
        publicKey[0] !== 4 ||
        !/^(?:mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(contact)
    )
        throw new Error('Web Push requires valid P-256 VAPID keys and VAPID_SUBJECT.');
    const pair = createECDH('prime256v1');
    pair.setPrivateKey(privateKey);
    if (!timingSafeEqual(pair.getPublicKey(), publicKey))
        throw new Error('VAPID keys must be a matching pair.');
    const signer = createPrivateKey({
        format: 'jwk',
        key: {
            kty: 'EC',
            crv: 'P-256',
            x: publicKey.subarray(1, 33).toString('base64url'),
            y: publicKey.subarray(33).toString('base64url'),
            d: privateKey.toString('base64url')
        }
    });
    return {
        publicKey: config.publicKey,
        async send(subscription, locale) {
            const url = endpointUrl(subscription.endpoint);
            if (!url) return 'gone';
            const addresses = await lookup(url.hostname, { all: true, verbatim: true });
            if (!addresses.length || addresses.some(address => !globalAddress(address))) return 'gone';
            const message = JSON.stringify({ locale });
            const body = encryptPush(message, subscription);
            const signature = jwt.sign(
                { aud: url.origin, sub: contact, exp: Math.floor(Date.now() / 1000) + 3600 },
                signer,
                { algorithm: 'ES256', noTimestamp: true }
            );
            const status = await post(
                url,
                {
                    Authorization: 'vapid t=' + signature + ', k=' + config.publicKey,
                    'Content-Encoding': 'aes128gcm',
                    'Content-Type': 'application/octet-stream',
                    'Content-Length': body.length,
                    TTL: 300,
                    Urgency: 'normal',
                    Topic: 'roastruth'
                },
                body,
                addresses[0]
            );
            if (status === 404 || status === 410) return 'gone';
            if (status >= 200 && status < 300) return 'done';
            const error = new Error('Web push delivery failed.');
            error.permanent = status < 500 && status !== 429;
            throw error;
        }
    };
}
module.exports = { endpointUrl, validateSubscription, encryptPush, globalAddress, createWebPush };
