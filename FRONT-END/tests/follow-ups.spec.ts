import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const headers = { 'X-Roastruth-Request': '1' };

async function signIn(page: Page, username: string) {
    const password = 'Local thread fixture password 7!';
    const data = {
        username,
        email: username.toLowerCase() + '@example.test',
        password,
        confirmPassword: password
    };
    expect((await page.request.post('/api/auth/register', { headers, data })).status()).toBe(201);
    expect((await page.request.post('/api/auth/login', { headers, data: { username, password } })).ok()).toBe(
        true
    );
}

async function publish(request: APIRequestContext, content: string) {
    const { messages } = await (await request.get('/api/me/messages?limit=50')).json();
    const message = messages.find((item: { content: string }) => item.content === content);
    const created = await request.post('/api/me/messages/' + message.id + '/reply', {
        headers,
        data: { content: 'Answer: ' + content, visibility: 'public' }
    });
    expect(created.status()).toBe(201);
    return (await created.json()).reply as { slug: string; publicReplyId: string };
}

test('follow-ups form a collapsible thread with a verified original asker and owner safety tools', async ({
    page,
    browser
}) => {
    test.setTimeout(120000);
    await signIn(page, 'ThreadHost');
    const profile = (
        await (
            await page.request.patch('/api/me/profile', {
                headers,
                data: { profilePublic: true, displayName: 'Thread Host' }
            })
        ).json()
    ).profile;

    const askerContext = await browser.newContext();
    const strangerContext = await browser.newContext();
    const noScript = await browser.newContext({ javaScriptEnabled: false });
    try {
        const asker = await askerContext.newPage();
        await asker.goto('/en/send/' + profile.publicLinkId);
        await expect(asker.getByLabel('Show me as the original asker if I follow up')).toBeChecked();
        await asker.getByLabel('Your message').fill('Original question for the thread');
        await asker.getByRole('button', { name: 'Send message' }).click();
        await expect(asker.getByText('Message sent.')).toBeVisible();
        const root = await publish(page.request, 'Original question for the thread');
        expect(root.slug).toMatch(/^[0-9a-f]{12}$/);

        const legacy = await asker.request.get('/en/reply/' + root.publicReplyId, { maxRedirects: 0 });
        expect(legacy.status()).toBe(308);
        expect(legacy.headers()['location']).toBe('/en/r/' + root.slug);

        await asker.goto('/en/r/' + root.slug);
        const form = asker.locator('#follow-up');
        await expect(form.getByText('It appears here only if they answer and publish it.')).toBeVisible();
        await expect(form.getByLabel('Show me as the original asker')).toBeChecked();
        await form.getByLabel('Your follow-up').fill('Asker follow-up');
        await form.getByRole('button', { name: 'Send follow-up' }).click();
        await expect(form.getByText('Follow-up sent.')).toBeVisible();

        const followUps = ['Stranger one', 'Stranger two', 'Stranger three', 'Stranger four'];
        for (const content of followUps) {
            const sent = await strangerContext.request.post('/api/replies/' + root.slug + '/follow-ups', {
                headers,
                data: { content }
            });
            expect(sent.status()).toBe(201);
        }
        await page.goto('/en/app/inbox');
        const askerCard = page.getByRole('article').filter({ hasText: 'Asker follow-up' });
        await expect(askerCard.getByText('Original asker')).toBeVisible();
        await expect(
            askerCard.getByRole('link', { name: 'Original question for the thread' })
        ).toHaveAttribute('href', '/en/r/' + root.slug);
        const strangerCard = page.getByRole('article').filter({ hasText: 'Stranger four' });
        await expect(strangerCard.getByText('Original asker')).toHaveCount(0);
        for (const content of ['Asker follow-up', ...followUps]) await publish(page.request, content);

        const reader = await noScript.newPage();
        await reader.goto('/en/r/' + root.slug);
        const thread = reader.getByRole('region', { name: /Follow-ups/ });
        await expect(thread.locator('.qa-card')).toHaveCount(5);
        await expect(thread.locator('.asker-badge')).toHaveCount(1);
        await expect(thread.locator('.asker-badge')).toHaveText('Original asker');
        await expect(thread.locator('details.thread-more > summary')).toHaveText('Show 2 more');
        const hidden = thread.getByText('Stranger four', { exact: true });
        await expect(hidden).toBeHidden();
        await thread.locator('details.thread-more > summary').click();
        await expect(hidden).toBeVisible();

        await strangerCard.getByLabel('Message actions').click();
        await strangerCard.getByRole('button', { name: 'Block sender' }).click();
        await page
            .getByRole('dialog', { name: 'Block this sender?' })
            .getByRole('button', { name: 'Block sender' })
            .click();
        await expect(page.getByText('Sender blocked.')).toBeVisible();
        const dropped = await strangerContext.request.post('/api/messages/' + profile.publicLinkId, {
            headers,
            data: { content: 'Message after the block' }
        });
        expect(dropped.status()).toBe(201);
        const inbox = await (await page.request.get('/api/me/messages?limit=50')).json();
        expect(JSON.stringify(inbox)).not.toContain('Message after the block');
        expect(JSON.stringify(inbox)).not.toMatch(/sender_?key|asker_?key/i);

        await page.goto('/en/app/settings#safety');
        const safety = page.locator('#safety');
        await expect(safety.getByText('1 blocked sender.')).toBeVisible();
        await safety.getByLabel('Blocked words and phrases').fill('spam\nكلب');
        await safety.getByRole('button', { name: 'Save filters' }).click();
        await expect(page.getByText('Saved.')).toBeVisible();
        expect((await (await page.request.get('/api/me/profile')).json()).profile.blockedWords).toEqual([
            'spam',
            'كلب'
        ]);
        await safety.getByRole('button', { name: 'Unblock all senders' }).click();
        await expect(safety.getByText('No blocked senders.')).toBeVisible();

        await reader.goto('/en/privacy');
        await expect(reader.getByText('one tied to that question')).toBeVisible();

        const mobile = await askerContext.newPage();
        await mobile.setViewportSize({ width: 390, height: 844 });
        await mobile.goto('/ar/r/' + root.slug);
        await expect(mobile.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(mobile.getByRole('heading', { name: 'اسأل سؤال متابعة' }).first()).toBeVisible();
        expect(await mobile.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await mobile.screenshot({ path: test.info().outputPath('thread-mobile-rtl.png'), fullPage: true });
    } finally {
        await Promise.all([askerContext.close(), strangerContext.close(), noScript.close()]);
    }
});
