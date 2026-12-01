import { expect, test, type Page } from '@playwright/test';

const headers = { 'X-Roastruth-Request': '1' };

async function signIn(page: Page, username: string) {
    const password = 'Message link fixture password 7!';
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
    const profile = await page.request.patch('/api/me/profile', {
        headers,
        data: { profilePublic: true, displayName: 'Link Owner', bio: 'A short public bio' }
    });
    return (await profile.json()).profile as { publicLinkId: string };
}

/** The send button is on the first phone screen, without scrolling. */
async function sendButtonInView(page: Page) {
    const box = (await page.getByRole('button', { name: /Send message|ابعت الرسالة/ }).boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
}

test('message links are send-only, profiles are separate, and only the active link works', async ({
    page,
    browser
}, info) => {
    test.setTimeout(120000);
    const username = 'LinkOwner' + Date.now().toString(36).slice(-5);
    const { publicLinkId } = await signIn(page, username);
    const visitor = await browser.newContext({
        viewport: { width: 360, height: 740 },
        isMobile: true,
        hasTouch: true
    });
    const phone = await visitor.newPage();
    try {
        // A question to publish, so the profile has public Q&A.
        const sent = await phone.request.post('/api/addresses/' + username + '/messages', {
            headers,
            data: { content: 'A question for the profile' }
        });
        expect(sent.status()).toBe(201);
        const { messages } = await (await page.request.get('/api/me/messages?limit=10')).json();
        expect(
            (
                await page.request.post('/api/me/messages/' + messages[0].id + '/reply', {
                    headers,
                    data: { content: 'A public answer', visibility: 'public' }
                })
            ).status()
        ).toBe(201);

        // The message link: name, avatar, message box and send button on the first screen, in both languages.
        for (const locale of ['en', 'ar']) {
            await visitor.addCookies([
                { name: 'roastruth_locale', value: locale, url: 'http://127.0.0.1:4317' }
            ]);
            await phone.goto('/' + username);
            await expect(phone.getByRole('heading', { level: 1 })).toHaveText('Link Owner');
            await expect(phone.locator('.send-recipient .profile-avatar')).toBeVisible();
            await expect(phone.getByText('A public answer')).toHaveCount(0);
            await sendButtonInView(phone);
            await phone.screenshot({ path: info.outputPath(`message-link-${locale}-360.png`) });
        }
        await phone.getByRole('link', { name: 'شوف البروفايل' }).click();
        await expect(phone).toHaveURL(new RegExp('/ar/profile/' + publicLinkId + '$'));

        // The profile: avatar, bio, public Q&A and a send button that opens the message link.
        await visitor.addCookies([{ name: 'roastruth_locale', value: 'en', url: 'http://127.0.0.1:4317' }]);
        await phone.goto('/profile/' + publicLinkId);
        await expect(phone).toHaveURL(new RegExp('/en/profile/' + publicLinkId + '$'));
        await expect(phone.getByText('A short public bio')).toBeVisible();
        await expect(phone.getByText('A public answer')).toBeVisible();
        await expect(phone.getByRole('link', { name: 'Send message' })).toHaveAttribute(
            'href',
            '/' + username
        );

        // An older /send/{id} link opens the message link.
        await phone.goto('/send/' + publicLinkId);
        await expect(phone).toHaveURL(new RegExp('/' + username + '$'));

        // The owner switches to a custom link from the app, after reading what changes.
        await page.goto('/en/app/share');
        await page.getByLabel('More actions').click();
        await page.getByRole('button', { name: 'Change link', exact: true }).click();
        const editor = page.getByRole('dialog');
        await expect(editor).toContainText('will stop working');
        const ending = editor.getByRole('textbox', { name: 'Ending' });
        for (const [value, status] of [
            ['ab', 'Use 3–24 English letters'],
            ['deadbeef', 'Use 3–24 English letters'],
            ['my--link', 'Use 3–24 English letters'],
            ['close-friends', 'Available.']
        ]) {
            await ending.fill(value);
            await expect(editor.getByRole('status')).toContainText(status);
        }
        await expect(editor).toContainText(`${username}~close-friends`);
        await page.screenshot({ path: info.outputPath('change-link-desktop.png') });
        await editor.getByRole('button', { name: 'Use this link', exact: true }).click();
        await expect(editor).toBeHidden();
        const custom = username + '~close-friends';
        await expect(page.locator('.copy-link-url').first()).toHaveAttribute(
            'href',
            new RegExp('/' + custom + '$')
        );
        await expect(page.getByText('You’re using a custom link.')).toBeVisible();

        // The old links stop; the profile neither shows the new link nor offers sending.
        expect((await phone.goto('/' + username))?.status()).toBe(404);
        expect((await phone.goto('/send/' + publicLinkId))?.status()).toBe(404);
        await phone.goto('/profile/' + publicLinkId);
        await expect(phone.getByText('A public answer')).toBeVisible();
        await expect(phone.getByRole('link', { name: 'Send message' })).toHaveCount(0);
        expect(await phone.content()).not.toContain('close-friends');
        // The custom link, typed in any case, opens the send page and delivers.
        await phone.goto('/' + username.toLowerCase() + '~Close-Friends');
        await expect(phone).toHaveURL(new RegExp('/' + custom + '$'));
        await phone.getByLabel('Your message').fill('Through the custom link');
        await phone.getByRole('button', { name: 'Send message' }).click();
        await expect(phone.getByText('Message sent.', { exact: true })).toBeVisible();

        // One tap back to the plain link, with the warning in view; the custom link stops.
        await expect(page.getByText('will be able to message you again')).toBeVisible();
        await page.getByRole('button', { name: 'Use my plain link' }).click();
        await expect(page.locator('.copy-link-url').first()).toHaveAttribute(
            'href',
            new RegExp('/' + username + '$')
        );
        expect((await phone.goto('/' + custom))?.status()).toBe(404);
        expect((await phone.goto('/' + username))?.status()).toBe(200);
        // Choosing the custom link again says it reopens a link people may have.
        await page.getByLabel('More actions').click();
        await page.getByRole('button', { name: 'Change link', exact: true }).click();
        await editor.getByRole('textbox', { name: 'Ending' }).fill('close-friends');
        await expect(editor.getByRole('status')).toContainText('People who still have it');
        await page.keyboard.press('Escape');
    } finally {
        await visitor.close();
    }
});
