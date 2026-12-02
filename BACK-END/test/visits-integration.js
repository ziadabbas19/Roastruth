const assert = require('node:assert/strict');
const start = require('../server');
const { queries } = require('../services/product-db');
const { isBot, dailyVisitors } = require('../services/visits');
const { client, expectStatus, proxySecret } = require('./http-client');

const password = 'Visits fixture password 7!';
const phone =
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const rowFields = ['ending', 'id', 'kind', 'question', 'source', 'visitedAt'];

module.exports = async function visits(t, db, env, cli) {
    const server = await start({
        ...env,
        HOST: '127.0.0.1',
        PORT: '0',
        TRUSTED_PROXY_SECRET: proxySecret.toString('base64url')
    });
    const { one, rows } = queries(db);
    const stored = async () => (await one('SELECT count(*)::int AS n FROM link_visits')).n;
    try {
        const base = 'http://127.0.0.1:' + server.server.address().port;
        const visitor = () => client(base);
        const owner = client(base);
        const json = async response => (await response).json();
        const visit = (who, link, agent = phone) =>
            expectStatus(
                who.call('/api/visits', {
                    method: 'POST',
                    body: { source: 'direct', ...link },
                    headers: { 'User-Agent': agent }
                }),
                204
            );
        /** How many rows the given visits add. */
        const added = async run => {
            const before = await stored();
            await run();
            return (await stored()) - before;
        };
        const update = body => expectStatus(owner.call('/api/me/profile', { method: 'PATCH', body }), 200);
        const setEnding = ending =>
            expectStatus(
                owner.call('/api/me/profile/message-link', { method: 'PATCH', body: { ending } }),
                200
            );
        const list = async (query = '') => json(owner.call('/api/me/visits' + query));
        const count = async since =>
            (await json(owner.call('/api/me/visits/count?since=' + since.toISOString()))).count;

        await expectStatus(
            owner.call('/api/auth/register', {
                method: 'POST',
                body: {
                    username: 'VisitOwner',
                    email: 'visit-owner@example.test',
                    password,
                    confirmPassword: password
                }
            }),
            201
        );
        const { profile } = await json(update({ profilePublic: true }));
        const message = { handle: 'VisitOwner' };
        const profileLink = { profile: profile.publicLinkId };
        const question = await json(
            owner.call('/api/studio/links', {
                method: 'POST',
                body: { kind: 'custom', question: { en: 'Tea or coffee?' }, design: {} }
            })
        );

        await t.test('a visit counts once per visitor, link and day, with its link and source', async () => {
            const guest = visitor();
            const total = await added(async () => {
                await visit(guest, { ...message, source: 'whatsapp' });
                await visit(guest, { ...message, source: 'direct' });
                await visit(guest, { handle: 'visitowner' });
                await visit(guest, { ...profileLink, source: 'instagram' });
                await visit(guest, { ...message, prompt: question.path, source: 'x' });
                await visit(visitor(), message);
            });
            assert.equal(total, 4);
            await setEnding('friends');
            assert.equal(await added(() => visit(guest, message)), 0);
            assert.equal(
                await added(() => visit(guest, { handle: 'VisitOwner~friends', source: 'telegram' })),
                1
            );
            await setEnding(null);
            const { items, next } = await list();
            assert.equal(next, null);
            assert.deepEqual(
                items.map(item => [item.kind, item.ending, item.source, item.question]),
                [
                    ['message', 'friends', 'telegram', null],
                    ['message', null, 'direct', null],
                    ['question', null, 'x', { en: 'Tea or coffee?' }],
                    ['profile', null, 'instagram', null],
                    ['message', null, 'whatsapp', null]
                ]
            );
            assert.equal(await count(new Date(Date.now() - 60000)), 5);
            assert.equal(await count(new Date(Date.now() + 60000)), 0);
        });

        await t.test('the visitor hash changes every day and only the hash is held', t => {
            t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 0, 1, 23, 59) });
            const first = dailyVisitors(2);
            assert.deepEqual(
                [first('a', 'link'), first('a', 'link'), first('a', 'other')],
                [true, false, true]
            );
            t.mock.timers.setTime(Date.UTC(2026, 0, 2, 0, 1));
            assert.deepEqual([first('a', 'link'), first('a', 'link')], [true, false]);
        });

        await t.test('link previews, bots and other clients are not counted', async () => {
            const agents = [
                'WhatsApp/2.23.20.0 A',
                'facebookexternalhit/1.1',
                'TelegramBot (like TwitterBot)',
                'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
                'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/140.0.0.0 Safari/537.36',
                'curl/8.0',
                ''
            ];
            assert.equal(
                await added(async () => {
                    for (const agent of agents) await visit(visitor(), message, agent);
                }),
                0
            );
            assert.equal(isBot(phone), false);
            assert.equal(isBot(phone.replace('K)', 'CUBOT X50)')), false);
        });

        await t.test('the owner is never counted, even with an expired access token', async () => {
            assert.equal(await added(() => visit(owner, message)), 0);
            const returning = visitor();
            returning.jar.set('rt_refresh', owner.jar.get('rt_refresh'));
            assert.equal(await added(() => visit(returning, profileLink)), 0);
        });

        await t.test('a blocked sender is not counted on any link', async () => {
            const sender = visitor();
            await expectStatus(
                sender.call('/api/addresses/VisitOwner/messages', {
                    method: 'POST',
                    body: { content: 'A message to block' }
                }),
                201
            );
            const { messages } = await json(owner.call('/api/me/messages'));
            await expectStatus(
                owner.call('/api/me/messages/' + messages[0].id + '/block', { method: 'POST' }),
                204
            );
            const links = [message, profileLink, { ...message, prompt: question.path }];
            assert.equal(
                await added(async () => {
                    for (const link of links) await visit(sender, link);
                }),
                0
            );
            await expectStatus(owner.call('/api/me/blocks', { method: 'DELETE' }), 204);
            assert.equal(await added(() => visit(sender, message)), 1);
        });

        await t.test('paused, hidden, retired and unknown links are not counted', async () => {
            await update({ receiveMessages: false, profilePublic: false });
            const closed = [message, profileLink, { ...message, prompt: question.path }];
            const gone = [{ handle: 'VisitOwner~friends' }, { handle: 'NobodyHere' }];
            const none = async links =>
                assert.equal(
                    await added(async () => {
                        for (const link of links) await visit(visitor(), link);
                    }),
                    0
                );
            await none([...closed, ...gone]);
            await update({ receiveMessages: true, profilePublic: true });
            await none(gone);
            await expectStatus(owner.call('/api/studio/links/' + question.id, { method: 'DELETE' }), 204);
            await none([{ ...message, prompt: question.path }]);
        });

        await t.test('nothing stored or returned identifies a visitor or refers to a message', async () => {
            const guest = visitor();
            await visit(guest, message);
            await expectStatus(
                guest.call('/api/addresses/VisitOwner/messages', {
                    method: 'POST',
                    body: { content: 'A message after a visit' }
                }),
                201
            );
            const columns = await rows(
                `SELECT column_name AS name FROM information_schema.columns
                 WHERE table_name = 'link_visits' ORDER BY column_name`
            );
            assert.deepEqual(
                columns.map(column => column.name),
                ['ending', 'id', 'kind', 'owner_id', 'prompt_id', 'source', 'visited_at']
            );
            const references = await rows(
                `SELECT confrelid::regclass::text AS target FROM pg_constraint
                 WHERE conrelid = 'link_visits'::regclass AND contype = 'f' ORDER BY target`
            );
            assert.deepEqual(
                references.map(row => row.target),
                ['prompt_links', 'users']
            );
            const page = await list();
            for (const item of page.items) assert.deepEqual(Object.keys(item).sort(), rowFields);
            const { messages } = await json(owner.call('/api/me/messages'));
            const tables = await rows(
                `SELECT table_name AS name FROM information_schema.tables
                 WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
            );
            // The browser's visit token, and any hash made from it, is in no table.
            const token = guest.jar.get('rt_visit').split('=')[1];
            assert.match(token, /^[A-Za-z0-9_-]{43}$/);
            assert.notEqual(token, guest.jar.get('rt_sender').split('=')[1]);
            for (const { name } of tables) {
                const { n } = await one(
                    `SELECT count(*)::int AS n FROM "${name}" r WHERE position($1 IN r::text) > 0`,
                    [token]
                );
                assert.equal(n, 0, name);
            }
            const log = JSON.stringify([page, await rows('SELECT * FROM link_visits')]);
            for (const value of [token, phone, guest.jar.get('rt_sender').split('=')[1]])
                assert.equal(log.includes(value), false);
            for (const { id } of messages) assert.equal(log.includes(id), false);
        });

        await t.test('only the owner reads the list, in stable pages', async () => {
            await expectStatus(visitor().call('/api/me/visits'), 401);
            await expectStatus(visitor().call('/api/me/visits/count?since=' + new Date().toISOString()), 401);
            const other = visitor();
            await expectStatus(
                other.call('/api/auth/register', {
                    method: 'POST',
                    body: {
                        username: 'VisitOther',
                        email: 'visit-other@example.test',
                        password,
                        confirmPassword: password
                    }
                }),
                201
            );
            assert.deepEqual(await json(other.call('/api/me/visits')), { items: [], next: null });
            // Equal times still page without gaps or repeats.
            await db.query(
                `INSERT INTO link_visits (owner_id, kind, source, visited_at)
                 SELECT id, 'message', 'other', now() - interval '2 days' FROM users, generate_series(1, 65)
                 WHERE username = 'VisitOwner'`
            );
            const ids = [];
            let after = '';
            do {
                const page = await list(after);
                ids.push(...page.items.map(item => item.id));
                after = page.next && '?after=' + page.next;
            } while (after);
            const { n } = await one(
                "SELECT count(*)::int AS n FROM link_visits v JOIN users u ON u.id = v.owner_id WHERE username = 'VisitOwner'"
            );
            assert.equal(ids.length, n);
            assert.equal(new Set(ids).size, n);
            await expectStatus(owner.call('/api/me/visits?after=broken'), 400);
        });

        await t.test('invalid reports are refused and reports are rate limited', async () => {
            const post = (body, headers) => visitor().call('/api/visits', { method: 'POST', body, headers });
            for (const body of [
                { source: 'direct' },
                { ...message, ...profileLink, source: 'direct' },
                { ...profileLink, prompt: question.path, source: 'direct' },
                { ...message, source: 'https://example.com/page' },
                { ...message, source: 'direct', ip: '10.0.0.1' }
            ])
                await expectStatus(post(body), 400);
            await expectStatus(post({ ...message, source: 'direct' }, { 'X-Roastruth-Request': '0' }), 403);
            const burst = await Promise.all(
                Array.from({ length: 301 }, () => post({ handle: 'BurstTarget', source: 'direct' }))
            );
            assert.equal(burst.filter(response => response.status === 429).length, 1);
        });

        await t.test('visits older than 30 days are hidden and deleted; rollback is clean', async () => {
            const age = days =>
                one(
                    `INSERT INTO link_visits (owner_id, kind, source, visited_at)
                     SELECT id, 'message', 'other', now() - make_interval(days => $1) FROM users
                     WHERE username = 'VisitOwner' RETURNING id`,
                    [days]
                );
            const [old, recent] = [await age(31), await age(29)];
            const before = await count(new Date(0));
            const sweeper = require('../services/visits')(db);
            assert.equal(await added(() => sweeper.sweep()), -1);
            assert.equal(await count(new Date(0)), before);
            const left = await rows('SELECT id FROM link_visits WHERE id = ANY($1::uuid[])', [
                [old.id, recent.id]
            ]);
            assert.deepEqual(left, [recent]);
            const migration = '20261202000200-link-visits.js';
            const messages = async () => (await one('SELECT count(*)::int AS n FROM messages')).n;
            const kept = await messages();
            await cli('db:migrate:undo', '--name', migration);
            assert.equal((await one("SELECT to_regclass('link_visits') AS name")).name, null);
            await cli('db:migrate');
            assert.equal(await stored(), 0);
            assert.equal(await messages(), kept);
        });
    } finally {
        await server.stop();
    }
};
