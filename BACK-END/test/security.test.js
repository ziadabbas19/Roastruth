const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createHmac, createECDH, createDecipheriv, randomBytes } = require('node:crypto');
const proxy = require('../middleware/proxy');
const { endpointUrl, encryptPush, globalAddress, createWebPush } = require('../services/web-push');
const { emailContent } = require('../services/email');

test('the reverse proxy proof is bound to client IP, route, method and age', () => {
    const secret = randomBytes(32);
    const trusted = proxy(secret);
    const ip = '198.51.100.72';
    const path = '/api/auth/login';
    const stamp = String(Date.now());
    const proof = createHmac('sha256', secret)
        .update(['POST', path, ip, stamp].join('\n'))
        .digest('base64url');
    function verdict({ url = path, client = ip, time = stamp, signature = proof } = {}) {
        const headers = {
            'x-roastruth-edge-ip': client,
            'x-roastruth-edge-time': time,
            'x-roastruth-edge-proof': signature,
            'x-forwarded-for': '10.1.2.3'
        };
        const req = { method: 'POST', originalUrl: url, get: key => headers[key] };
        let result;
        const res = {
            status: status => {
                result = status;
                return res;
            },
            json() {}
        };
        trusted(req, res, () => {
            result = req.roastruthIp;
        });
        return result;
    }
    assert.equal(verdict(), ip);
    assert.equal(verdict({ client: '10.1.2.3' }), 403);
    assert.equal(verdict({ url: '/api/auth/register' }), 403);
    assert.equal(verdict({ time: String(Date.now() - 60000) }), 403);
    assert.equal(verdict({ signature: 'x' }), 403);
});

test('push allowlist rejects arbitrary hosts and local or mapped DNS addresses', async () => {
    for (const url of [
        'http://fcm.googleapis.com/send/x',
        'https://fcm.googleapis.com.evil.test/x',
        'https://fcm.googleapis.com@127.0.0.1/x',
        'https://fcm.googleapis.com:4430/x',
        'https://169.254.169.254/latest/',
        'https://fcm.googleapis.com/x#x'
    ])
        assert.equal(endpointUrl(url), null);
    for (const [address, family] of [
        ['127.0.0.1', 4],
        ['10.1.3.1', 4],
        ['169.254.0.1', 4],
        ['::ffff:10.0.0.1', 6],
        ['fd00::1', 6],
        ['2001:db8::1', 6]
    ])
        assert.equal(globalAddress({ address, family }), false);
    const vapid = createECDH('prime256v1');
    vapid.generateKeys();
    const push = createWebPush(
        {
            publicKey: vapid.getPublicKey().toString('base64url'),
            privateKey: Buffer.from(vapid.getPrivateKey().toString('hex').padStart(64, '0'), 'hex').toString(
                'base64url'
            ),
            subject: 'mailto:fixture@example.test'
        },
        {
            lookup: async () => [
                { address: '8.8.8.8', family: 4 },
                { address: '127.0.0.1', family: 4 }
            ],
            post: () => assert.fail('Network blocked')
        }
    );
    assert.equal(await push.send({ endpoint: 'https://fcm.googleapis.com/fcm/send/fixture' }, 'en'), 'gone');
});

test('the browser can decrypt the Web Push aes128gcm record using its private key', () => {
    const client = createECDH('prime256v1');
    client.generateKeys();
    const auth = randomBytes(16);
    const encrypted = encryptPush('generic text', {
        p256dh: client.getPublicKey().toString('base64url'),
        auth: auth.toString('base64url')
    });
    const salt = encrypted.subarray(0, 16);
    const publicLength = encrypted[20];
    assert.equal(publicLength, 65);
    assert.equal(encrypted.readUInt32BE(16), 4096);
    const ephemeral = encrypted.subarray(21, 21 + publicLength);
    const hmac = (key, value) => createHmac('sha256', key).update(value).digest();
    const expand = (key, data) => hmac(key, Buffer.concat([Buffer.from(data), Buffer.from([1])]));
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), client.getPublicKey(), ephemeral]);
    const prk = hmac(salt, expand(hmac(auth, client.computeSecret(ephemeral)), info));
    const aesKey = expand(prk, 'Content-Encoding: aes128gcm\0').subarray(0, 16);
    const nonce = expand(prk, 'Content-Encoding: nonce\0').subarray(0, 12);
    const decipher = createDecipheriv('aes-128-gcm', aesKey, nonce);
    decipher.setAuthTag(encrypted.subarray(-16));
    assert.deepEqual(
        Buffer.concat([decipher.update(encrypted.subarray(86, -16)), decipher.final()]),
        Buffer.concat([Buffer.from('generic text'), Buffer.from([2])])
    );
});

test('email templates provide a branded HTML and plain-text body in both languages', () => {
    for (const locale of ['en', 'ar']) {
        const mail = emailContent({ kind: 'otp', locale, code: '01234567' }, 'https://roastruth.test');
        assert.ok(mail.html.includes('lang="' + locale + '"'));
        assert.ok(mail.html.includes('01234567'));
        assert.ok(mail.text.includes('01234567'));
        assert.ok(mail.text.includes('https://roastruth.test/' + locale + '/app'));
        assert.equal(mail.text.includes('<p>'), false);
    }
});

test('new password rules leave legacy sign-in and username validation compatible', () => {
    const { login, newPassword, registration } = require('../validations/auth');
    for (const value of [
        'A1!short',
        'LOWERCASE 123!',
        'no uppercase 12!',
        'No number here!',
        'No special 1234',
        'Aa1!' + 'x'.repeat(69)
    ]) {
        assert.ok(newPassword.validate(value).error);
        assert.equal(
            login.validate({ username: 'Legacy Café', password: value }).error?.details[0].type,
            value.length > 72 ? 'password.invalid' : undefined
        );
    }
    assert.equal(newPassword.validate('Éléphant bleu ٣!').error, undefined);
    assert.equal(
        registration.validate({
            username: 'Member_3',
            email: 'member@example.test',
            password: 'Éléphant bleu ٣!',
            confirmPassword: 'Éléphant bleu ٣!'
        }).error,
        undefined
    );
});
