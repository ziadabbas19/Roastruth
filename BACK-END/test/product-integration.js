const assert = require('node:assert/strict');
const sharp = require('sharp');
const { queries } = require('../services/product-db');
const { importQuestions } = require('../services/question-import');
module.exports = async function verify(t, db, services, User) {
    const { duo, studio, messaging } = services,
        { one } = queries(db);
    const host = await User.create({ username: 'V2Host' }),
        player = await User.create({ username: 'V2Player' }),
        outsider = await User.create({ username: 'V2Outsider' });
    const actor = { user: host.id };
    const source = 'ethics-001-choice';
    await t.test(
        'import repeats without changing bilingual question and scoped option identities',
        async () => {
            for (let i = 0; i < 2; i++) await db.transaction(tx => importQuestions(db, tx));
            const result = await one(
                'SELECT count(*)::int AS total,count(distinct scenario_id)::int AS scenarios FROM questions'
            );
            assert.deepEqual(result, { total: 1000, scenarios: 200 });
            assert.equal((await one('SELECT count(*)::int AS n FROM question_options')).n, 3400);
        }
    );
    await t.test(
        'casefolded addresses follow their owner and only the active message link resolves',
        async () => {
            const { usernames } = services;
            const resolved = async handle => (await messaging.resolveAddress(handle))?.publicHandle ?? null;
            const u = await User.create({ username: 'PersonalName', receiveMessages: true });
            await usernames.change(u.id, 'AnotherName');
            assert.equal(await resolved('PERSONALNAME'), 'AnotherName');
            assert.equal(await usernames.available(player.id, 'PersonalName'), false);

            // A custom ending replaces the plain link and its older usernames; nothing random is added.
            const custom = await usernames.setLink(u.id, 'inner-circle');
            assert.deepEqual([custom.handle, custom.kind], ['AnotherName~inner-circle', 'custom']);
            assert.equal(await resolved('personalname'), null);
            assert.equal(await resolved('AnotherName'), null);
            assert.equal(await resolved('ANOTHERNAME~Inner-Circle'), 'AnotherName~inner-circle');
            assert.equal(await messaging.deliverToAddress('AnotherName', 'Old link'), 'missing');
            assert.equal(await messaging.deliverToAddress('anothername~inner-circle', 'New link'), 'sent');

            // Suggestions are readable endings that are free, never the one in use.
            const friends = await usernames.setLink(u.id, 'friends');
            assert.equal(friends.suggestions.length, 4);
            assert.ok(!friends.suggestions.includes('friends'));
            assert.ok(friends.suggestions.every(ending => /^[a-z]+$/.test(ending)));
            assert.equal(await resolved('AnotherName~inner-circle'), null);

            // Going back is one step and says when it reopens a link people may still have.
            assert.deepEqual(await usernames.checkLink(u.id, 'inner-circle'), {
                handle: 'AnotherName~inner-circle',
                available: true,
                restores: true
            });
            assert.deepEqual(await usernames.checkLink(u.id, 'brand-new'), {
                handle: 'AnotherName~brand-new',
                available: true,
                restores: false
            });
            const plain = await usernames.setLink(u.id, null);
            assert.deepEqual([plain.handle, plain.kind], ['AnotherName', 'plain']);
            assert.equal(await resolved('PersonalName'), 'AnotherName');
            assert.equal(await resolved('AnotherName~friends'), null);

            // A new username never reopens the plain link while an ending is in use.
            await usernames.setLink(u.id, 'inner-circle');
            await one('UPDATE users SET username_changed_at = NULL WHERE id = $1 RETURNING id', [u.id]);
            assert.equal((await usernames.change(u.id, 'ThirdName')).status, 'ok');
            assert.equal((await usernames.messageLink(u.id)).handle, 'AnotherName~inner-circle');
            assert.equal(await resolved('ThirdName'), null);
            assert.equal(await resolved('AnotherName~inner-circle'), 'AnotherName~inner-circle');
            assert.equal((await usernames.setLink(u.id, null)).handle, 'ThirdName');
            assert.equal(await resolved('PersonalName'), 'ThirdName');

            // Another account can never hold these addresses, even after this one is deleted.
            assert.equal((await usernames.checkLink(player.id, 'friends')).handle, 'V2Player~friends');
            await db.query('DELETE FROM messages WHERE recipient_id = $1', { bind: [u.id] });
            await u.destroy();
            await assert.rejects(User.create({ username: 'PersonalName' }), {
                name: 'SequelizeUniqueConstraintError'
            });
        }
    );
    await t.test('an older random link keeps working until its owner picks another link', async () => {
        const u = await User.create({ username: 'LegacyLink' });
        // How "Replace link" used to work: a new link id, and the address trigger added random characters.
        const { handle, linkId } = await one(
            `UPDATE users SET public_link_id = gen_random_uuid()::text WHERE id = $1
             RETURNING public_handle AS handle, public_link_id AS "linkId"`,
            [u.id]
        );
        assert.match(handle, /^LegacyLink~[0-9a-f]{8}$/);
        assert.equal((await services.usernames.messageLink(u.id)).kind, 'legacy');
        assert.equal(await messaging.deliverMessage(linkId, 'Through the id link'), 'sent');
        assert.equal(await messaging.deliverToAddress(handle, 'Through the address'), 'sent');
        assert.equal((await messaging.linkAddress(linkId)).publicHandle, handle);
        assert.equal(await messaging.resolveAddress('LegacyLink'), null);
        // One step back to the plain link; the random one stops.
        assert.equal((await services.usernames.setLink(u.id, null)).handle, 'LegacyLink');
        assert.equal(await messaging.resolveAddress(handle), null);
        assert.equal((await messaging.resolveAddress('legacylink')).publicHandle, 'LegacyLink');
        assert.equal(await messaging.deliverMessage(linkId, 'Through the id link again'), 'sent');
        await db.query('DELETE FROM messages WHERE recipient_id = $1', { bind: [u.id] });
        await u.destroy();
    });
    await t.test('structured answers, scoped media, immutable links and inbox localization', async () => {
        const pix = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#884455' } })
            .png()
            .toBuffer();
        const bg = await studio.upload(host.id, pix, 'image/png');
        assert.equal(await studio.privateBackground(player.id, bg), undefined);
        const input = { kind: 'library', source, design: { choices: true, avatar: false }, backgroundId: bg };
        await assert.rejects(studio.publish(player.id, input), { status: 404 });
        const p = await studio.publish(host.id, input);
        const target = a => studio.answer(host.username, p.path, a);
        assert.equal(
            (await studio.publicBackground(host.username, p.path)).subarray(0, 4).toString(),
            'RIFF'
        );
        for (const a of [{ optionId: 'z' }, { optionId: 'other' }, { optionId: 'a', text: 'unpermitted' }])
            await assert.rejects(target({ locale: 'en', ...a }), { status: 400 });
        await target({ locale: 'ar', optionId: 'other', text: 'إجابة شخصية' });
        await target({ locale: 'en', optionId: 'a' });
        const filtered = await messaging.inbox(host.id, {
            limit: 10,
            sort: 'newest',
            folder: 'all',
            status: 'all',
            type: 'response',
            prompt: p.id
        });
        assert.equal(filtered.messages.length, 2);
        assert.equal(filtered.messages[0].response.optionId, 'a');
        assert.equal(filtered.messages[1].response.freeText, 'إجابة شخصية');
        await assert.rejects(studio.disable(player.id, p.id), { status: 404 });
        await studio.disable(host.id, p.id);
        assert.equal(await studio.resolve(host.username, p.path), null);
        await assert.rejects(target({ optionId: 'a', locale: 'en' }), { status: 404 });
        const custom = {
            kind: 'custom',
            question: { ar: 'اختار لون المسا' },
            options: [{ ar: 'أزرق' }, { ar: 'رمادي' }],
            other: true,
            design: { avatar: false }
        };
        const [a, b] = await Promise.all([studio.publish(host.id, custom), studio.publish(host.id, custom)]);
        assert.equal(a.path, b.path);
        const data = await studio.resolve(host.username, a.path);
        assert.deepEqual(data.snapshot.question, custom.question);
        assert.equal(data.snapshot.options.at(-1).id, 'other');
    });
    await t.test(
        'Duo seats, one-time invites, simultaneous transitions, hidden answers and expiry',
        async () => {
            await assert.rejects(duo.create(host.id, { rounds: 50, categories: ['ethics'] }), {
                status: 400
            });
            const s = await duo.create(host.id, { rounds: 5, categories: ['ethics'], questions: [source] });
            const rotated = await duo.act(s.id, actor, { action: 'invite' });
            await assert.rejects(duo.join(s.invite, player.id), { status: 404 });
            const joins = await Promise.allSettled([
                duo.join(rotated.invite, null),
                duo.join(rotated.invite, null)
            ]);
            assert.equal(joins.filter(v => v.status === 'fulfilled').length, 1);
            const guest = { guest: await duo.guest(joins.find(v => v.status === 'fulfilled').value.guest) };
            await assert.rejects(duo.state(s.id, { user: outsider.id }), { status: 404 });
            const state = await duo.state(s.id, actor);
            assert.equal(state.question.id, source);
            const first = {
                action: 'answer',
                round: 1,
                answer: { optionId: 'other', text: 'Kept private until reveal', locale: 'en' }
            };
            await duo.act(s.id, actor, first);
            await assert.rejects(duo.act(s.id, actor, first), { status: 409 });
            assert.ok(!JSON.stringify(await duo.state(s.id, guest)).includes(first.answer.text));
            await assert.rejects(duo.act(s.id, guest, { action: 'next', round: 1 }), { status: 409 });
            await duo.act(s.id, guest, { action: 'skip', round: 1 });
            assert.equal(
                (await one('SELECT count(*)::int AS n FROM duo_answers WHERE session_id=$1', [s.id])).n,
                0
            );
            for (let round = 2; round <= 5; round++) {
                await Promise.all(
                    [actor, guest].map((who, i) =>
                        duo.act(s.id, who, {
                            action: 'answer',
                            round,
                            answer: { optionId: i ? 'b' : 'a', locale: i ? 'ar' : 'en' }
                        })
                    )
                );
                const views = await Promise.all([duo.state(s.id, actor), duo.state(s.id, guest)]);
                assert.equal(views[0].reveal.length, 2);
                assert.deepEqual(views[0].reveal, views[1].reveal);
                if (round === 2) {
                    await duo.act(s.id, guest, { action: 'discuss', round, comment: 'Private discussion' });
                    assert.equal((await duo.state(s.id, actor)).discussion[0].text, 'Private discussion');
                }
                const advances = await Promise.allSettled(
                    [actor, guest].map(who => duo.act(s.id, who, { action: 'next', round }))
                );
                assert.equal(advances.filter(r => r.status === 'fulfilled').length, 1);
            }
            assert.equal((await duo.state(s.id, actor)).status, 'complete');
            const exp = await duo.create(host.id, { rounds: 5 });
            await db.query("UPDATE duo_sessions SET expires_at=now()-interval '1 second' WHERE id=$1", {
                bind: [exp.id]
            });
            await assert.rejects(duo.join(exp.invite, player.id), { status: 404 });
            assert.equal((await duo.state(exp.id, actor)).status, 'expired');
        }
    );
};
