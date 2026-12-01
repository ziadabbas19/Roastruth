const assert = require('node:assert/strict');
const start = require('../server');
const { queries } = require('../services/product-db');
const { client, expectStatus, proxySecret } = require('./http-client');

const password = 'Thread fixture password 7!';

module.exports = async function threads(t, db, env) {
    const server = await start({
        ...env,
        HOST: '127.0.0.1',
        PORT: '0',
        TRUSTED_PROXY_SECRET: proxySecret.toString('base64url')
    });
    const { one } = queries(db);
    try {
        const base = 'http://127.0.0.1:' + server.server.address().port;
        const owner = client(base);
        const [asker, stranger, fresh] = [client(base), client(base), client(base)];
        const json = async response => (await response).json();
        const send = (who, path, content, badge) =>
            who.call(path, { method: 'POST', body: { content, ...(badge === undefined ? {} : { badge }) } });
        const inbox = async () => (await json(owner.call('/api/me/messages?limit=100'))).messages;
        const find = async content => (await inbox()).find(message => message.content === content);
        const publish = async content => {
            const message = await find(content);
            const created = await expectStatus(
                owner.call('/api/me/messages/' + message.id + '/reply', {
                    method: 'POST',
                    body: { content: 'Answer to: ' + content, visibility: 'public' }
                }),
                201
            );
            return { message, reply: (await created.json()).reply };
        };

        await expectStatus(
            owner.call('/api/auth/register', {
                method: 'POST',
                body: {
                    username: 'ThreadOwner',
                    email: 'thread-owner@example.test',
                    password,
                    confirmPassword: password
                }
            }),
            201
        );
        const { profile } = await json(
            owner.call('/api/me/profile', { method: 'PATCH', body: { profilePublic: true } })
        );
        const link = '/api/messages/' + profile.publicLinkId;

        await t.test(
            'the original question stores only keyed hashes and publishes under a short slug',
            async () => {
                const sent = await expectStatus(send(asker, link, 'What made you start writing?'), 201);
                const cookie = sent.headers.getSetCookie().find(value => value.startsWith('rt_sender='));
                assert.match(cookie, /HttpOnly/i);
                assert.match(cookie, /SameSite=Lax/i);
                assert.match(cookie, /Path=\//);
                const token = asker.jar.get('rt_sender').split('=')[1];
                const stored = await one(
                    `SELECT asker_key, sender_key, original_asker FROM messages WHERE content = $1`,
                    ['What made you start writing?']
                );
                assert.equal(stored.asker_key.length, 32);
                assert.equal(stored.sender_key.length, 32);
                assert.equal(
                    stored.asker_key.toString('hex').includes(Buffer.from(token).toString('hex')),
                    false
                );
                const raw = JSON.stringify(await inbox());
                for (const leak of ['askerKey', 'senderKey', 'asker_key', 'sender_key', token])
                    assert.equal(raw.includes(leak), false);
                const { reply } = await publish('What made you start writing?');
                assert.match(reply.slug, /^[0-9a-f]{12}$/);
                const bySlug = await json(owner.call('/api/replies/' + reply.slug));
                const byId = await json(owner.call('/api/replies/' + reply.publicReplyId));
                assert.deepEqual(bySlug, byId);
                assert.deepEqual(bySlug.reply.followUps, []);
                assert.equal(bySlug.reply.originalAsker, false);
                await expectStatus(owner.call('/api/replies/' + 'f'.repeat(12)), 404);
            }
        );

        let root;
        await t.test(
            'follow-ups reach the inbox and show the badge only for the verified asker',
            async () => {
                root = (await inbox()).find(message => message.reply?.slug);
                const path = '/api/replies/' + root.reply.slug + '/follow-ups';
                await expectStatus(send(asker, path, 'Asker follow-up with badge'), 201);
                await expectStatus(send(asker, path, 'Asker follow-up without badge', false), 201);
                await expectStatus(send(stranger, path, 'Stranger follow-up'), 201);
                await expectStatus(send(fresh, path, 'Cleared cookies follow-up'), 201);
                const forged = client(base);
                forged.jar.set('rt_sender', 'rt_sender=' + 'A'.repeat(43));
                await expectStatus(send(forged, path, 'Forged token follow-up'), 201);
                const messages = await inbox();
                const badge = content => messages.find(message => message.content === content).originalAsker;
                assert.equal(badge('Asker follow-up with badge'), true);
                for (const content of [
                    'Asker follow-up without badge',
                    'Stranger follow-up',
                    'Cleared cookies follow-up',
                    'Forged token follow-up'
                ])
                    assert.equal(badge(content), false);
                const followUp = messages.find(message => message.content === 'Stranger follow-up');
                assert.deepEqual(followUp.thread, { question: root.content, slug: root.reply.slug });
                assert.deepEqual(
                    (await json(owner.call('/api/replies/' + root.reply.slug))).reply.followUps,
                    []
                );
            }
        );

        await t.test(
            'answered follow-ups form a public thread that follows the root visibility',
            async () => {
                const first = await publish('Asker follow-up with badge');
                await publish('Stranger follow-up');
                const thread = (await json(owner.call('/api/replies/' + root.reply.slug))).reply;
                assert.deepEqual(
                    thread.followUps.map(item => [item.question, item.originalAsker]),
                    [
                        ['Asker follow-up with badge', true],
                        ['Stranger follow-up', false]
                    ]
                );
                const own = (await json(owner.call('/api/replies/' + first.reply.slug))).reply;
                assert.equal(own.originalAsker, true);
                assert.equal(own.parent.slug, root.reply.slug);
                const feed = await json(owner.call('/api/replies/profile/' + profile.publicLinkId));
                assert.deepEqual(
                    feed.replies.map(item => item.question),
                    [root.content]
                );
                // A follow-up asked from a follow-up page still joins the root thread.
                await expectStatus(
                    send(stranger, '/api/replies/' + first.reply.slug + '/follow-ups', 'Nested ask'),
                    201
                );
                assert.deepEqual((await find('Nested ask')).thread.slug, root.reply.slug);

                const visibility = value =>
                    owner.call('/api/me/messages/' + root.id + '/reply', {
                        method: 'PATCH',
                        body: { visibility: value }
                    });
                await expectStatus(visibility('private'), 200);
                await expectStatus(owner.call('/api/replies/' + first.reply.slug), 404);
                await expectStatus(
                    send(asker, '/api/replies/' + first.reply.slug + '/follow-ups', 'Hidden ask'),
                    404
                );
                await expectStatus(visibility('public'), 200);
                await expectStatus(owner.call('/api/replies/' + first.reply.slug), 200);
            }
        );

        await t.test('a paused inbox and a changed link keep threads safe and verifiable', async () => {
            const path = '/api/replies/' + root.reply.slug + '/follow-ups';
            const toggle = value =>
                owner.call('/api/me/profile', { method: 'PATCH', body: { receiveMessages: value } });
            await expectStatus(toggle(false), 200);
            const paused = await expectStatus(send(asker, path, 'While paused'), 409);
            assert.equal((await paused.json()).code, 'paused');
            await expectStatus(toggle(true), 200);
            const setLink = ending =>
                owner.call('/api/me/profile/message-link', { method: 'PATCH', body: { ending } });
            // A custom link closes public follow-ups too, so changing the link cuts everyone else off.
            await expectStatus(setLink('inner-circle'), 200);
            const closed = await expectStatus(send(asker, path, 'While on a custom link'), 409);
            assert.equal((await closed.json()).code, 'paused');
            await expectStatus(setLink(null), 200);
            await expectStatus(send(asker, path, 'After a new link'), 201);
            assert.equal(await find('While on a custom link'), undefined);
            assert.equal((await find('After a new link')).originalAsker, true);
        });

        await t.test(
            'blocking and blocked words drop messages silently without exposing the sender',
            async () => {
                const { profile: current } = await json(owner.call('/api/me/profile'));
                const link = '/api/messages/' + current.publicLinkId;
                const target = await find('Stranger follow-up');
                assert.equal(target.canBlock, true);
                await expectStatus(
                    owner.call('/api/me/messages/' + target.id + '/block', { method: 'POST' }),
                    204
                );
                await expectStatus(
                    owner.call('/api/me/messages/' + target.id + '/block', { method: 'POST' }),
                    204
                );
                assert.deepEqual(await json(owner.call('/api/me/blocks')), { count: 1 });
                await expectStatus(send(stranger, link, 'Blocked sender message'), 201);
                await expectStatus(
                    send(stranger, '/api/replies/' + root.reply.slug + '/follow-ups', 'Blocked follow-up'),
                    201
                );
                await expectStatus(send(asker, link, 'Unblocked sender message'), 201);
                assert.equal(await find('Blocked sender message'), undefined);
                assert.equal(await find('Blocked follow-up'), undefined);
                assert.ok(await find('Unblocked sender message'));
                // Blocks follow the account, not the link: a new link still drops a blocked sender,
                // and the old links stop working.
                const setLink = ending =>
                    owner.call('/api/me/profile/message-link', { method: 'PATCH', body: { ending } });
                await expectStatus(setLink('new-start'), 200);
                const address = handle => '/api/addresses/' + encodeURIComponent(handle) + '/messages';
                await expectStatus(
                    send(stranger, address('threadowner~NEW-start'), 'Blocked on a new link'),
                    201
                );
                await expectStatus(
                    send(asker, address('ThreadOwner~new-start'), 'Welcome on a new link'),
                    201
                );
                await expectStatus(send(asker, link, 'Old id link after the change'), 404);
                await expectStatus(send(asker, address('ThreadOwner'), 'Plain link after the change'), 404);
                assert.equal(await find('Blocked on a new link'), undefined);
                assert.ok(await find('Welcome on a new link'));
                await expectStatus(setLink(null), 200);
                await expectStatus(
                    send(asker, address('ThreadOwner~new-start'), 'Custom after restoring'),
                    404
                );
                await expectStatus(owner.call('/api/me/blocks', { method: 'DELETE' }), 204);
                await expectStatus(send(stranger, link, 'Sender after unblock'), 201);
                assert.ok(await find('Sender after unblock'));

                const legacy = await one(
                    `INSERT INTO messages (recipient_id, content) SELECT id, 'Legacy message' FROM users
                 WHERE username = 'ThreadOwner' RETURNING id`
                );
                assert.equal((await find('Legacy message')).canBlock, false);
                const refused = await expectStatus(
                    owner.call('/api/me/messages/' + legacy.id + '/block', { method: 'POST' }),
                    409
                );
                assert.equal((await refused.json()).code, 'unblockable');

                await expectStatus(
                    owner.call('/api/me/profile', {
                        method: 'PATCH',
                        body: { blockedWords: ['Spam', 'كلب'] }
                    }),
                    200
                );
                for (const content of ['this is SPAM!', 'يا كلب', 'إنت الكلب ده', 'كَلْب']) {
                    await expectStatus(send(fresh, link, content), 201);
                    assert.equal(await find(content), undefined, content);
                }
                for (const content of ['spammer is a word', 'كلبش عادي']) {
                    await expectStatus(send(fresh, link, content), 201);
                    assert.ok(await find(content), content);
                }
                await expectStatus(
                    owner.call('/api/me/profile', { method: 'PATCH', body: { blockedWords: ['a', 'A'] } }),
                    400
                );
            }
        );

        await t.test('the owner reads their feed and stats while hidden; visitors cannot', async () => {
            const { profile: current } = await json(owner.call('/api/me/profile'));
            await expectStatus(
                send(fresh, '/api/messages/' + current.publicLinkId, 'A second root question'),
                201
            );
            await publish('A second root question');
            const { stats } = await json(owner.call('/api/me/profile/stats'));
            const counts = await one(
                `SELECT count(*)::integer AS received, count(r.id)::integer AS answered,
                    count(*) FILTER (WHERE r.visibility = 'public')::integer AS published
                 FROM messages m JOIN users u ON u.id = m.recipient_id LEFT JOIN replies r ON r.message_id = m.id
                 WHERE u.username = 'ThreadOwner'`
            );
            assert.deepEqual(stats, counts);
            assert.ok(stats.published > 0 && stats.received > stats.published);
            const feedPath = '/api/replies/profile/' + current.publicLinkId;
            const visible = await json(stranger.call(feedPath));
            const own = await json(owner.call('/api/me/profile/feed'));
            assert.deepEqual(own, visible);
            const visitorCursor = (await json(stranger.call(feedPath + '?limit=1'))).nextCursor;
            const visitorProfile = await json(stranger.call('/api/users/' + current.publicLinkId));
            for (const leak of ['profilePublic', 'publicLinkId', 'blockedWords', 'email', 'received'])
                assert.equal(leak in visitorProfile.profile, false, leak);

            await expectStatus(
                owner.call('/api/me/profile', { method: 'PATCH', body: { profilePublic: false } }),
                200
            );
            await expectStatus(stranger.call(feedPath), 404);
            await expectStatus(stranger.call('/api/users/' + current.publicLinkId), 404);
            assert.deepEqual(await json(owner.call('/api/me/profile/feed')), own);
            const first = await json(owner.call('/api/me/profile/feed?limit=1'));
            const second = await json(owner.call('/api/me/profile/feed?limit=1&cursor=' + first.nextCursor));
            assert.deepEqual([...first.replies, ...second.replies], own.replies.slice(0, 2));
            await expectStatus(owner.call('/api/me/profile/feed?cursor=' + visitorCursor), 400);
            for (const path of ['/api/me/profile/stats', '/api/me/profile/feed'])
                await expectStatus(stranger.call(path), 401);
            await expectStatus(
                owner.call('/api/me/profile', { method: 'PATCH', body: { profilePublic: true } }),
                200
            );
        });

        await t.test('deleting the root unpublishes its follow-ups and closes the thread', async () => {
            const followUp = await find('Asker follow-up with badge');
            await expectStatus(owner.call('/api/me/messages/' + root.id, { method: 'DELETE' }), 204);
            const kept = await find('Asker follow-up with badge');
            assert.equal(kept.thread, undefined);
            assert.equal(kept.reply.visibility, 'private');
            await expectStatus(owner.call('/api/replies/' + followUp.reply.slug), 404);
            await expectStatus(
                send(asker, '/api/replies/' + root.reply.slug + '/follow-ups', 'After deletion'),
                404
            );
        });
    } finally {
        await server.stop();
    }
};
