import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { adminOrigin, enroll, signIn, staffFixture } from './staff';

const password = 'Test-only long password 7!';

async function registerAndSignIn(page: Page, username: string) {
    await page.goto('/en/register');
    await expect(page.locator('.public-header .brand-logo-light')).toBeVisible();
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('Email address').fill(username.toLowerCase() + '@example.test');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL('/en/app/inbox');
    await page.goto('/en/app');
    await expect(page.getByRole('heading', { name: new RegExp(username) })).toBeVisible();
}

test('landing supports persistent themes, keyboard access, Arabic RTL and mobile width', async ({
    page,
    baseURL
}) => {
    const violations: string[] = [];
    page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('Content Security Policy'))
            violations.push(message.text());
    });
    const response = await page.goto('/en');
    expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response?.headers()['content-security-policy']).not.toContain("'unsafe-inline'");
    await expect(page.getByRole('heading', { name: /Anonymous messages/, level: 1 })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('landing-desktop.png'), fullPage: true });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    await page.locator('.hero-description').click();
    const themes = page.locator('.appearance-picker:visible summary');
    const header = page.locator('.public-header');
    const lightLogo = header.locator('.brand-logo-light');
    const darkLogo = header.locator('.brand-logo-dark');
    await expect(lightLogo).toHaveAttribute('src', '/logo-navbar-light.svg');
    await expect(darkLogo).toHaveAttribute('src', '/logo-navbar-dark.svg');
    await expect(page.locator('.public-footer .brand-logo-light')).toHaveAttribute('src', '/logo-light.svg');
    for (const mode of ['light', 'dark', 'black']) {
        await themes.click();
        await page.locator(`.appearance-list:visible [data-mode=${mode}]`).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
        await expect(mode === 'light' ? lightLogo : darkLogo).toBeVisible();
        await expect(mode === 'light' ? darkLogo : lightLogo).toBeHidden();
        if (mode !== 'light') {
            await page.screenshot({
                path: test.info().outputPath(`landing-${mode}.png`),
                animations: 'disabled'
            });
        }
    }
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'black');
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await expect(page.locator('.art-bubble-primary')).toHaveCSS('animation-name', 'none');
    await themes.click();
    await page.locator('.appearance-list:visible [data-mode=system]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(darkLogo).toBeVisible();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(lightLogo).toBeVisible();
    await page.setViewportSize({ width: 768, height: 980 });
    const tabletLogo = await lightLogo.boundingBox();
    expect(tabletLogo!.width).toBeGreaterThan(tabletLogo!.height * 4);
    expect(await header.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(768);
    await page.screenshot({ path: test.info().outputPath('landing-tablet.png') });
    const menu = header.getByRole('button', { name: 'Open navigation' });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(header.getByRole('link', { name: 'FAQ' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg');
    await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
        'href',
        '/apple-touch-icon.png'
    );
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /\/og-en\.png$/);
    await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute('content', '1200');
    await expect(page.locator('link[hreflang="x-default"]')).toHaveAttribute('href', baseURL + '/en');
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', baseURL + '/en');
    await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', baseURL + '/en');
    await expect(page.locator('link[hreflang="ar"]')).toHaveAttribute('href', baseURL + '/ar');
    const manifest = await (await page.request.get('/manifest.webmanifest')).json();
    expect(manifest).toMatchObject({ id: '/', scope: '/', start_url: '/', theme_color: '#660000' });
    expect(manifest.icons.map((icon: { src: string }) => icon.src)).toEqual([
        '/app-icon.svg',
        '/icon-192.png',
        '/icon-512.png'
    ]);
    for (const [src, size] of [
        ['/icon-192.png', 192],
        ['/icon-512.png', 512],
        ['/apple-touch-icon.png', 180]
    ] as const) {
        const icon = await page.request.get(src);
        expect(icon.ok()).toBe(true);
        const bytes = await icon.body();
        expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([size, size]);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await menu.click();
    await header.getByRole('link', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: /رسايل من غير اسم/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath('landing-mobile-ar.png'), fullPage: true });
    const mobileMenu = header.locator('.public-menu-toggle');
    const mobileTheme = header.locator('.appearance-picker summary');
    for (const mode of ['dark', 'black', 'system']) {
        await mobileMenu.click();
        await mobileTheme.click();
        await header.locator(`[data-mode=${mode}]`).click();
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode === 'system' ? 'light' : mode);
        await mobileMenu.click();
        if (mode !== 'system') {
            await expect(darkLogo).toBeVisible();
            await page.screenshot({ path: test.info().outputPath(`landing-mobile-ar-${mode}.png`) });
        }
    }
    await page.setViewportSize({ width: 320, height: 740 });
    await expect(lightLogo).toHaveAttribute('src', '/logo-navbar-light.svg');
    expect(await header.evaluate((element) => element.scrollWidth)).toBeLessThanOrEqual(320);
    await page.goto('/');
    await expect(page).toHaveURL('/ar');
    expect((await page.request.get('/other/login')).status()).toBe(404);
    expect(violations).toEqual([]);
});

test('a real anonymous message can be received, archived, restored and deleted', async ({
    page,
    browser,
    baseURL
}) => {
    test.setTimeout(45000);
    await page.goto('/en/app/inbox');
    await expect(page).toHaveURL('/en/login');
    await expect(page.locator('.public-header .brand-logo-light')).toBeVisible();
    await registerAndSignIn(page, 'InboxMember');
    await expect(page.locator('.app-sidebar .brand-logo-light')).toBeVisible();
    await page.getByRole('link', { name: 'Share link', exact: true }).first().click();
    // The app home has the same link tools, so wait for the share page itself.
    await expect(page).toHaveURL(/\/en\/app\/share$/);
    // The message link comes first; the profile link follows it.
    const shareLink = page.locator('.copy-link-url').first();
    const link = new URL((await shareLink.getAttribute('href'))!);
    expect(link.origin).toBe(baseURL);
    expect(link.pathname).toBe('/InboxMember');
    await page.getByRole('button', { name: 'QR code', exact: true }).click();
    await expect(page.getByRole('img', { name: 'QR code for your public messaging link' })).toBeVisible();
    const guest = await browser.newContext();
    const sender = await guest.newPage();
    try {
        await sender.goto(link.href);
        await expect(sender.locator('.public-header .brand-logo-light')).toBeVisible();
        await expect(sender.locator('meta[property="og:image"]')).toHaveAttribute(
            'content',
            baseURL + '/en/card/InboxMember?format=social'
        );
        const content = '<b>Plain text</b>\n' + 'رسالة' + ' ' + String.fromCodePoint(0x1f642);
        await sender.getByLabel('Your message').fill(content);
        await sender.getByRole('button', { name: 'Send message' }).click();
        await expect(sender.getByText('Message sent.', { exact: true })).toBeVisible();
        await page.getByRole('link', { name: 'Inbox', exact: true }).click();
        await expect(page.getByText('<b>Plain text</b>', { exact: false })).toBeVisible();
        await expect(page.getByText('1 unread message')).toBeVisible();
        await page.screenshot({ path: test.info().outputPath('inbox-desktop.png') });
        await expect(page.locator('.app-sidebar').getByRole('link', { name: 'Moderation' })).toHaveCount(0);
        await page.getByRole('button', { name: 'Collapse sidebar' }).click();
        await expect(page.locator('.workspace')).toHaveAttribute('data-sidebar', 'collapsed');
        await page.getByRole('button', { name: 'Expand sidebar' }).click();
        const search = page.getByRole('searchbox', { name: 'Search messages' });
        await search.fill('not present');
        await expect(page.getByRole('heading', { name: 'No matching conversations' })).toBeVisible();
        await search.fill('Plain text');
        await expect(page.getByText('<b>Plain text</b>', { exact: false })).toBeVisible();
        await search.fill('');
        await page.getByLabel('Message actions').click();
        await page.getByRole('button', { name: 'Report', exact: true }).click();
        await page.getByRole('dialog').getByLabel('Reason').selectOption('spam');
        await page
            .getByRole('dialog')
            .getByLabel('Additional details (optional)')
            .fill('Browser report note');
        await page.getByRole('button', { name: 'Send report' }).click();
        await expect(page.getByText('Report submitted.', { exact: true })).toBeVisible();
        await page.getByLabel('More actions').click();
        await page.getByRole('button', { name: 'Mark all as read' }).click();
        // The unread count disappears once everything is read.
        await expect(page.locator('.unread-copy')).toHaveCount(0);
        await page.getByLabel('Message actions').click();
        await page.getByRole('button', { name: 'Archive', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();
        await page.locator('.inbox-advanced summary').click();
        await page.getByLabel('Folder').selectOption('archive');
        await page.keyboard.press('Escape');
        await page.getByLabel('Message actions').click();
        await page.getByRole('button', { name: 'Restore' }).click();
        await page.locator('.inbox-advanced summary').click();
        await page.getByLabel('Folder').selectOption('inbox');
        await page.keyboard.press('Escape');
        await page.getByLabel('Message actions').click();
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();

        await page.getByRole('link', { name: 'Settings', exact: true }).click();
        await page.locator('#personal summary').click();
        await page.getByLabel('Display name').fill('Visible name');
        await page.getByRole('button', { name: 'Save profile' }).click();
        await expect(page.getByRole('button', { name: 'Save profile' })).toBeDisabled();
        await page.locator('#privacy summary').click();
        await page.getByLabel('Show public profile').check();
        await page.getByRole('button', { name: 'Save changes' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Make profile public' }).click();
        await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
        await page.getByRole('link', { name: 'Share link', exact: true }).click();
        await expect(page.locator('.profile-link .copy-link-url')).toHaveAttribute(
            'href',
            /\/profile\/[0-9a-f-]{36}$/
        );
        // A custom ending replaces the plain link, which stops working.
        await page.getByLabel('More actions').click();
        await page.getByRole('button', { name: 'Change link', exact: true }).click();
        const editor = page.getByRole('dialog');
        await editor.getByRole('button', { name: '~friends' }).click();
        await expect(editor.getByRole('status')).toHaveText('Available.');
        await editor.getByRole('button', { name: 'Use this link', exact: true }).click();
        await expect(shareLink).toHaveAttribute('href', link.href + '~friends');

        await sender.goto(link.href);
        expect((await sender.request.get(link.href)).status()).toBe(404);
        expect((await page.goto('/en/admin'))?.status()).toBe(404);
        expect((await page.request.get('/api/admin/reports')).status()).toBe(404);
        await test.step('a moderator can review the snapshot after inbox deletion', () =>
            reviewReport(browser));
    } finally {
        await guest.close();
    }
});

async function reviewReport(browser: Browser) {
    const fixture = await staffFixture('moderator');
    const page = await browser.newPage();
    try {
        await page.goto('/en/login');
        await signIn(page, fixture);
        await expect(page.getByRole('heading', { name: /ModeratorFixture/ })).toBeVisible();
        // The app links to the admin host, which keeps its own host-only sign-in.
        await page.getByRole('link', { name: 'Admin' }).first().click();
        await expect(page).toHaveURL(adminOrigin + '/en/login');
        await signIn(page, fixture);
        await enroll(page, fixture);
        await expect(page.locator('.admin-trend')).toHaveCount(8);
        await expect(page.locator('.app-sidebar').getByRole('link', { name: 'Team' })).toHaveCount(0);
        await page.locator('.app-sidebar').getByRole('link', { name: 'Users' }).click();
        await expect(page.getByRole('button', { name: 'Export CSV' })).toHaveCount(0);
        await page.getByRole('searchbox', { name: 'Search' }).fill(fixture.username);
        await page.getByRole('button', { name: 'Search' }).click();
        const row = page.getByRole('row').filter({ hasText: fixture.username });
        // Moderators see masked addresses only.
        await expect(row.locator('.admin-email bdi')).toContainText('***@');
        await row.getByRole('link').first().click();
        for (const name of ['Profile', 'Account', 'Sessions', 'Activity', 'Published Q&As', 'Reports'])
            await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
        await expect(page.getByRole('heading', { name: 'Staff actions' })).toHaveCount(0);
        await expect(page.locator('.session-item')).not.toHaveCount(0);
        await page.locator('.app-sidebar').getByRole('link', { name: 'Reports' }).click();
        await page.getByRole('button', { name: 'View report' }).click();
        const report = page.locator('.message-card').filter({ hasText: 'Browser report note' });
        await expect(report.getByText('<b>Plain text</b>', { exact: false })).toBeVisible();
        await report.getByRole('button', { name: 'Assign to me' }).click();
        await expect(report.getByText('ModeratorFixture').first()).toBeVisible();
        await report.getByRole('button', { name: 'Mark reviewed' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Mark reviewed' }).click();
        await expect(page.getByText('No reports match this status.')).toBeVisible();
        await page.getByLabel('Report status').selectOption('reviewed');
        await expect(page.getByRole('button', { name: 'View report' })).toBeVisible();
        expect((await page.request.get(adminOrigin + '/api/admin/team')).status()).toBe(404);
    } finally {
        await page.close();
    }
}

test('expired access restores once across browser tabs and logout clears both views', async ({
    page,
    context
}) => {
    const username = 'SessionMember_' + Date.now().toString(36);
    await registerAndSignIn(page, username);
    await context.clearCookies({ name: 'rt_access' });
    let rotations = 0;
    context.on('response', (response) => {
        if (response.status() === 204 && response.url().endsWith('/api/auth/refresh')) rotations++;
    });
    const other = await context.newPage();
    await Promise.all([page.goto('/en/app'), other.goto('/en/app/settings#security')]);
    await expect(page.getByRole('heading', { name: new RegExp(username) })).toBeVisible();
    await expect(other.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(rotations).toBe(1);
    await other.getByRole('button', { name: 'Sign out from all devices' }).click();
    await other.getByRole('dialog').getByRole('button', { name: 'Sign out from all devices' }).click();
    await expect(other).toHaveURL('/en/login');
    await expect(page).toHaveURL('/en/login');
});

test('private and published replies, sharing, avatar and profile customization work with the real API', async ({
    page,
    browser
}) => {
    test.setTimeout(110000);
    await page.addInitScript(() => {
        Object.defineProperty(navigator, 'canShare', {
            value: () => window.testFileSharing === true,
            configurable: true
        });
        Object.defineProperty(navigator, 'share', {
            value: async (data: ShareData) => {
                window.testSharedFiles = data.files?.length ?? 0;
            },
            configurable: true
        });
    });
    await registerAndSignIn(page, 'QAMember');
    const profile = (await (await page.request.get('/api/me/profile')).json()).profile;
    const link = profile.publicLinkId;
    const inbox = '/en/app/inbox';
    const question = 'How do you mix two languages?';
    const second = 'Tell us about the next project.';
    const guest = await browser.newContext();
    const visitor = await guest.newPage();
    try {
        const longQuestion =
            second + '\n' + 'Can you explain the process step by step? وكيف بدأت؟ '.repeat(27);
        for (const content of [question, longQuestion]) {
            const sent = await visitor.request.post('/api/messages/' + link, {
                headers: { 'X-Roastruth-Request': '1' },
                data: { content }
            });
            expect(sent.status()).toBe(201);
        }

        await page.goto(inbox);
        const firstCard = page.getByRole('article').filter({ hasText: question });
        await firstCard.getByRole('button', { name: 'Reply', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog.getByRole('radio', { name: 'Save privately' })).toBeChecked();
        await dialog.getByRole('textbox', { name: 'Reply', exact: true }).fill('Private answer');
        await expect(dialog.getByText('Private answer', { exact: true })).toBeVisible();
        await dialog.getByRole('button', { name: 'Save and share' }).click();
        const share = page.getByRole('dialog', { name: 'Share a reply' });
        await expect(share.getByRole('img', { name: 'Question and reply image preview' })).toBeVisible();
        await expect(share.getByRole('button', { name: 'Copy public reply link' })).toHaveCount(0);
        await share.screenshot({ path: test.info().outputPath('sharing-studio-desktop.png') });
        await expect(share.getByRole('button', { name: 'Instagram Story' }).locator('img')).toHaveAttribute(
            'src',
            '/brands/instagram.svg'
        );
        const privateX = share.getByRole('button', { name: 'Post on X' });
        await expect(privateX.locator('img')).toHaveAttribute('src', '/brands/x-twitter.svg');
        await privateX.click();
        await expect(share.getByText(/needs a published reply on a visible profile/)).toBeVisible();
        await share.getByText('More sharing options', { exact: true }).click();
        await share.getByRole('button', { name: 'Share image with device' }).click();
        await expect(share.getByText(/File sharing is unavailable/)).toBeVisible();
        const square = await expectPng(page, share.getByRole('link', { name: 'Download PNG' }), 1080, 1080);
        await expectBrandPixels(page, square, { x: 56, y: 50, width: 167, height: 90 });
        await verifyStudioTemplates(share);
        await share.getByText('Card details', { exact: true }).click();
        await share.getByRole('switch', { name: 'Show QR code' }).click();
        await expect(share.getByRole('switch', { name: 'Show QR code' })).toBeChecked();

        await share.getByRole('button', { name: 'Snapchat' }).click();
        await expect(share.getByText(/upload the PNG in Snapchat/)).toBeVisible();
        await expect(share.getByRole('radio', { name: 'Story', exact: true })).toBeChecked();
        await expectPng(page, share.getByRole('link', { name: 'Download PNG' }), 1080, 1920);
        await share.getByRole('button', { name: 'Close', exact: true }).click();
        const appearance = page.locator('.appearance-picker:visible summary');
        for (const mode of ['dark', 'black', 'system', 'light']) {
            if (mode === 'system') await page.emulateMedia({ colorScheme: 'dark' });
            await appearance.click();
            await page.locator(`.appearance-list:visible [data-mode=${mode}]`).click();
            await expect(page.locator('html')).toHaveAttribute(
                'data-theme',
                mode === 'system' ? 'dark' : mode
            );
            await firstCard.getByRole('button', { name: 'Share reply' }).click();
            await expect(share.getByRole('img', { name: 'Question and reply image preview' })).toBeVisible();
            await expect(share.getByRole('button', { name: 'Post on X', exact: true })).toBeVisible();
            await share.getByRole('button', { name: 'Close', exact: true }).click();
        }
        await page.evaluate(() => {
            window.testFileSharing = true;
        });
        await firstCard.getByRole('button', { name: 'Share reply' }).click();
        await share.getByRole('button', { name: 'Share image with device' }).click();
        const privateConfirm = page.getByRole('dialog', { name: 'Share an image outside Roastruth?' });
        await expect(privateConfirm).toBeVisible();
        expect(await page.evaluate(() => window.testSharedFiles)).toBeUndefined();
        await privateConfirm.getByRole('button', { name: 'Share image with device' }).click();
        expect(await page.evaluate(() => window.testSharedFiles)).toBe(1);
        await share.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(firstCard.getByText('Replied privately')).toBeVisible();

        await page.goto('/en/app/settings#reply-preferences');
        await page.getByRole('radio', { name: 'Publish on my profile' }).check();
        await page.getByRole('button', { name: 'Save reply preferences' }).click();
        await expect(page.getByRole('button', { name: 'Save reply preferences' })).toBeDisabled();
        await page.locator('#personal summary').click();
        await page.getByLabel('Display name').fill('Q&A Profile');
        await page.getByLabel('Bio').fill('محتوى بالعربي وEnglish');
        await page.getByRole('textbox', { name: 'X', exact: true }).fill('https://x.com/qa_profile');
        await page.getByRole('button', { name: 'Preview profile' }).click();
        const draftProfile = page.getByRole('dialog', { name: 'Preview profile' });
        await expect(draftProfile.getByRole('heading', { name: 'Q&A Profile' })).toBeVisible();
        expect((await visitor.request.get('/en/profile/' + link)).status()).toBe(404);
        await draftProfile.getByRole('button', { name: 'Close', exact: true }).click();

        await page.getByRole('button', { name: 'Save profile' }).click();
        await expect(page.getByRole('button', { name: 'Save profile' })).toBeDisabled();
        await page.getByLabel('Requested username').fill('UpdatedQA');
        await expect(page.getByText('Username is available.', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Change username' }).click();
        await dialog.getByRole('button', { name: 'Change username' }).click();
        await expect(page.getByText(/You can change your username again/)).toBeVisible();

        const png = await page.evaluate(() => {
            const canvas = document.createElement('canvas');
            canvas.width = 180;
            canvas.height = 120;
            const ctx = canvas.getContext('2d')!;
            ctx.fillStyle = '#2374e1';
            ctx.fillRect(0, 0, 180, 120);
            ctx.fillStyle = '#ff6347';
            ctx.fillRect(20, 20, 80, 60);
            return canvas.toDataURL().split(',')[1];
        });
        await page
            .locator('.profile-avatar-settings input[type=file]')
            .setInputFiles({ name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
        const crop = page.getByRole('dialog', { name: 'Crop profile picture' });
        await expect(crop.getByLabel('Preview of cropped profile picture')).toBeVisible();
        await crop.getByRole('slider', { name: 'Zoom' }).press('ArrowRight');
        await crop.getByRole('slider', { name: 'Horizontal position' }).press('ArrowRight');
        await crop.getByRole('button', { name: 'Save picture' }).click();
        await expect(page.getByRole('button', { name: 'Replace picture' })).toBeVisible();
        const cover = page.locator('#cover');
        await cover.locator('summary').click();
        await cover.getByRole('button', { name: 'Choose a cover preset' }).click();
        const presets = page.getByRole('dialog', { name: 'Choose a cover preset' });
        await expect(presets.getByRole('radio')).toHaveCount(12);
        await presets.getByText('Ocean waves', { exact: true }).click();
        await expect(presets.locator('.profile-cover img').first()).toHaveAttribute(
            'src',
            '/covers/ocean.svg'
        );
        await presets.getByRole('button', { name: 'Save cover' }).click();
        await expect(cover.locator('.settings-group-body > .profile-cover img')).toHaveAttribute(
            'src',
            '/covers/ocean.svg'
        );
        await page.reload();
        await expect(cover.locator('.settings-group-body > .profile-cover img')).toHaveAttribute(
            'src',
            '/covers/ocean.svg'
        );
        await cover.locator('summary').click();
        await cover.locator('input[type=file]').setInputFiles({
            name: 'cover.png',
            mimeType: 'image/png',
            buffer: Buffer.from(png, 'base64')
        });
        const coverCrop = page.getByRole('dialog', { name: 'Crop profile cover' });
        await expect(coverCrop.getByLabel('Preview of cropped profile cover')).toBeVisible();
        await coverCrop.getByRole('slider', { name: 'Horizontal position' }).press('ArrowRight');
        await coverCrop.getByRole('button', { name: 'Save cover' }).click();
        await expect(cover.locator('.settings-group-body > .profile-cover img')).toHaveAttribute(
            'src',
            /\/api\/me\/profile\/cover\//
        );
        const coverSource = await cover
            .locator('.settings-group-body > .profile-cover img')
            .getAttribute('src');
        expect((await visitor.request.get(coverSource!)).status()).toBe(401);
        const avatar = await page.locator('.profile-avatar-settings .profile-avatar img').getAttribute('src');
        expect((await visitor.request.get(avatar!)).status()).toBe(401);
        await page.locator('#privacy summary').click();
        await page.getByLabel('Show public profile').check();
        await page.getByRole('button', { name: 'Save changes' }).click();
        await dialog.getByRole('button', { name: 'Make profile public' }).click();
        await page.locator('#personal summary').click();
        await expect(page.getByRole('link', { name: 'View public profile' })).toBeVisible();

        await page.goto(inbox);
        const secondCard = page.getByRole('article').filter({ hasText: second });
        await secondCard.getByRole('button', { name: 'Reply', exact: true }).click();
        await expect(dialog.getByRole('radio', { name: 'Publish on my profile' })).toBeChecked();
        await dialog.getByRole('radio', { name: 'Save privately' }).check();
        await dialog.getByRole('textbox', { name: 'Reply', exact: true }).fill('Explicitly private');
        await dialog.getByRole('button', { name: 'Save reply', exact: true }).click();
        await expect(secondCard.getByText('Replied privately')).toBeVisible();
        await firstCard.getByLabel('Message actions').click();
        await firstCard.getByRole('button', { name: 'Publish on my profile' }).click();
        await dialog.getByRole('button', { name: 'Publish on my profile' }).click();
        await expect(firstCard.getByText('Published publicly')).toBeVisible();

        const feedPath = '/en/profile/' + link;
        await visitor.goto(feedPath);
        await expect(visitor.locator('.public-header .brand-logo-light')).toBeVisible();
        await expect(visitor.getByRole('heading', { name: 'Q&A Profile' })).toBeVisible();
        await expect(visitor.locator('.profile-cover img')).toHaveAttribute(
            'src',
            /\/api\/users\/[^/]+\/cover\//
        );
        const publicCover = await visitor.locator('.profile-cover img').getAttribute('src');
        expect((await visitor.request.get(publicCover!)).status()).toBe(200);
        await expect(visitor.getByRole('link', { name: 'Edit profile', exact: true })).toHaveCount(0);
        const ownerProfile = await page.context().newPage();
        await ownerProfile.goto(feedPath);
        await expect(ownerProfile.getByRole('link', { name: 'Edit profile', exact: true })).toBeVisible();
        await ownerProfile.close();
        await expect(visitor.getByText('@UpdatedQA').first()).toBeVisible();
        await expect(visitor.getByRole('link', { name: 'X', exact: true }).locator('img')).toHaveAttribute(
            'src',
            '/brands/x-twitter.svg'
        );
        await expect(visitor.locator('.profile-avatar img')).toHaveJSProperty('complete', true);
        await expect(visitor.getByText('Private answer', { exact: true })).toBeVisible();
        await expect(visitor.getByText('Explicitly private', { exact: true })).toHaveCount(0);
        await visitor.screenshot({ path: test.info().outputPath('public-profile-desktop.png') });
        await visitor.setViewportSize({ width: 390, height: 844 });
        expect(await visitor.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await visitor.screenshot({ path: test.info().outputPath('public-profile-mobile.png') });
        await visitor.setViewportSize({ width: 1280, height: 720 });
        const replyUrl = await visitor.getByRole('link', { name: 'Open reply' }).getAttribute('href');
        const publicPage = await visitor.goto(replyUrl!);
        await expect(visitor.locator('.public-header .brand-logo-light')).toBeVisible();
        expect(publicPage?.headers()['cache-control']).toContain('no-store');
        await expect(visitor.locator('meta[property="og:description"]')).toHaveAttribute(
            'content',
            'Private answer — Q&A Profile'
        );
        const preview = await visitor.request.get(replyUrl + '/image');
        expect(preview.status()).toBe(200);
        const previewBytes = await preview.body();
        expect([previewBytes.readUInt32BE(16), previewBytes.readUInt32BE(20)]).toEqual([1200, 630]);
        await expectBrandPixels(visitor, previewBytes, { x: 84, y: 36, width: 200, height: 44 });
        await visitor.getByRole('button', { name: 'Share reply' }).click();
        await visitor.getByText('More sharing options', { exact: true }).click();
        await expect(visitor.getByRole('link', { name: 'Facebook' })).toHaveAttribute(
            'href',
            /facebook\.com\/sharer\//
        );
        await expect(
            visitor.getByRole('button', { name: 'Post on X', exact: true }).locator('img')
        ).toHaveAttribute('src', '/brands/x-twitter.svg');
        await visitor.getByRole('button', { name: 'Post on X', exact: true }).click();
        const xPost = new URL(
            (await visitor.getByRole('link', { name: 'Open X composer' }).getAttribute('href'))!
        );
        expect(xPost.searchParams.get('text')).toBe(question);
        expect(xPost.searchParams.get('url')).toBe(visitor.url());
        await visitor.getByRole('button', { name: 'Close', exact: true }).click();

        await firstCard.getByRole('button', { name: 'Edit reply' }).click();
        await dialog.getByRole('textbox', { name: 'Reply', exact: true }).fill('Updated public answer');
        await dialog.getByRole('button', { name: 'Publish reply', exact: true }).click();
        await expect(firstCard.getByText('Updated public answer')).toBeVisible();
        await visitor.reload();
        await expect(visitor.getByText('Updated public answer', { exact: true })).toBeVisible();
        await firstCard.getByLabel('Message actions').click();
        await firstCard.getByRole('button', { name: 'Unpublish reply' }).click();
        await dialog.getByRole('button', { name: 'Unpublish reply' }).click();
        await expect(firstCard.getByText('Replied privately')).toBeVisible();
        expect((await visitor.request.get(replyUrl!)).status()).toBe(404);
        expect((await visitor.request.get(replyUrl + '/image')).status()).toBe(404);
        const removedHtml = await (await visitor.request.get(replyUrl!)).text();
        expect(removedHtml).not.toContain('Updated public answer');
        expect(removedHtml).not.toContain('og:image');
        await firstCard.getByLabel('Message actions').click();
        await firstCard.getByRole('button', { name: 'Delete reply' }).click();
        await dialog.getByRole('button', { name: 'Delete reply' }).click();
        await expect(firstCard.getByRole('button', { name: 'Reply', exact: true })).toBeVisible();
        await expect(firstCard.getByText(question, { exact: true })).toBeVisible();

        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/ar/app/inbox');
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(page.locator('.mobile-brand .brand-logo-light')).toBeVisible();
        await expect(page.locator('.mobile-brand .brand-logo-light')).toHaveAttribute(
            'src',
            '/logo-navbar-light.svg'
        );
        await page.screenshot({ path: test.info().outputPath('inbox-mobile-ar.png') });
        const arabicCard = page.getByRole('article').filter({ hasText: second });
        await arabicCard.getByRole('button', { name: 'تعديل الرد' }).click();
        const multiline = Array.from(
            { length: 24 },
            (_, index) => `سطر ${index} — العربية وEnglish مع بعض 😀 كلمتين بالعربي قبل نهاية السطر`
        ).join('\n');
        await dialog.getByRole('textbox', { name: 'الرد', exact: true }).fill(multiline);
        await dialog.getByRole('button', { name: 'الحفظ والمشاركة' }).click();
        const arabicShare = page.getByRole('dialog', { name: 'مشاركة رد' });
        await arabicShare.getByText('منشور أفقي', { exact: true }).click();
        await expect(arabicShare.getByRole('radio', { name: 'منشور أفقي' })).toBeChecked();
        const arabicDownload = arabicShare.getByRole('link', { name: 'تنزيل PNG' });
        // Long replies auto-fit one image, like the server preview, instead of paging.
        await expectPng(page, arabicDownload, 1200, 675);
        await expect(arabicShare.getByRole('button', { name: 'التالي' })).toHaveCount(0);
        const inkCount = await arabicShare
            .getByRole('img', { name: 'معاينة صورة السؤال والرد' })
            .evaluate(async (element) => {
                const image = element as HTMLImageElement;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const context = canvas.getContext('2d')!;
                context.drawImage(image, 0, 0);
                const pixels = context.getImageData(80, 280, 1040, 195).data;
                let nearWhite = 0;
                for (let index = 0; index < pixels.length; index += 4) {
                    if (pixels[index] > 220 && pixels[index + 1] > 220 && pixels[index + 2] > 220)
                        nearWhite++;
                }
                return nearWhite;
            });
        expect(inkCount).toBeGreaterThan(100);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
        await arabicShare.getByText('منشور رأسي', { exact: true }).click();
        await expectPng(page, arabicDownload, 1080, 1350);
        await page.setViewportSize({ width: 320, height: 720 });
        expect(await arabicShare.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
        await arabicShare.getByRole('button', { name: 'معاينة بملء الشاشة' }).click();
        const full = page.getByRole('dialog', { name: 'معاينة بملء الشاشة' });
        await expect(full.getByRole('img', { name: 'معاينة صورة السؤال والرد' })).toBeVisible();
        const bounds = await full.boundingBox();
        expect(bounds?.width).toBe(320);
        expect(bounds?.height).toBe(720);
        await page.keyboard.press('Escape');
        await expect(full).toHaveCount(0);
        await expect(arabicShare.getByRole('button', { name: 'معاينة بملء الشاشة' })).toBeFocused();
        await page.goto('/en/app/settings#cover');
        await cover.getByRole('button', { name: 'Reset cover' }).click();
        await expect(cover.locator('.settings-group-body > .profile-cover img')).toHaveAttribute(
            'src',
            '/covers/mountains.svg'
        );
        expect((await visitor.request.get(publicCover!)).status()).toBe(404);
    } finally {
        await guest.close();
    }
});

declare global {
    interface Window {
        testFileSharing?: boolean;
        testSharedFiles?: number;
    }
}

async function verifyStudioTemplates(studio: ReturnType<Page['getByRole']>) {
    const designs = studio.getByRole('group', { name: 'Template' });
    const formats = studio.getByRole('group', { name: 'Image format' });
    await expect(designs.locator('img')).toHaveCount(15);
    await studio.locator('summary').filter({ hasText: 'Color palettes' }).click();
    const palette = studio.getByRole('group', { name: 'Color palettes' });
    await palette.getByText('Paper', { exact: true }).click();
    await palette.getByText('Burgundy', { exact: true }).click();
    await studio.getByText('Custom colors', { exact: true }).click();
    await studio.getByLabel('Text', { exact: true }).fill('#301218');
    await expect(studio.getByText(/higher-contrast text color/)).toBeVisible();
    await studio.getByRole('button', { name: 'Reset colors' }).click();
    // Keep one palette for each comparison so the hashes verify differences in composition.
    await palette.getByText('Paper', { exact: true }).click();
    const preview = studio.getByRole('img', { name: 'Question and reply image preview' });
    for (const [format, width, height] of [
        ['Story', 1080, 1920],
        ['Portrait post', 1080, 1350],
        ['Square post', 1080, 1080],
        ['Landscape post', 1200, 675]
    ] as const) {
        await formats.getByText(format, { exact: true }).click();
        const hashes = new Set();
        for (const template of ['Signature', 'Editorial', 'Split', 'Midnight', 'Postcard', 'Horizon']) {
            await designs.getByText(template, { exact: true }).click();
            await expect(designs.getByRole('radio', { name: template, exact: true })).toBeChecked();
            await expect(preview).toHaveAttribute('width', String(width));
            await expect(preview).toHaveAttribute('height', String(height));
            const result = await preview.evaluate(async (element) => {
                const image = element as HTMLImageElement;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 160;
                const context = canvas.getContext('2d')!;
                context.drawImage(image, 0, 0, canvas.width, canvas.height);
                const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
                const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', pixels))).join(
                    ','
                );
                return { dimensions: [image.naturalWidth, image.naturalHeight], source: image.src, hash };
            });
            expect(result.dimensions).toEqual([width, height]);
            await expect(studio.getByRole('link', { name: 'Download PNG' })).toHaveAttribute(
                'href',
                result.source
            );
            hashes.add(result.hash);
        }
        expect(hashes.size).toBe(6);
    }
}

async function expectPng(page: Page, button: ReturnType<Page['getByRole']>, width: number, height: number) {
    const [download] = await Promise.all([page.waitForEvent('download'), button.click()]);
    const path = await download.path();
    const bytes = await readFile(path!);
    expect(bytes.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([width, height]);
    expect(bytes.length).toBeGreaterThan(3000);
    return bytes;
}

async function expectBrandPixels(
    page: Page,
    png: Buffer,
    region: { x: number; y: number; width: number; height: number }
) {
    const colors = await page.evaluate(
        async ({ imageUrl, region }) => {
            const image = new Image();
            image.src = imageUrl;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = region.width;
            canvas.height = region.height;
            const context = canvas.getContext('2d')!;
            context.drawImage(image, -region.x, -region.y);
            const pixels = context.getImageData(0, 0, region.width, region.height).data;
            let burgundy = 0;
            let white = 0;
            for (let index = 0; index < pixels.length; index += 4) {
                const [r, g, b] = pixels.subarray(index, index + 3);
                if (r >= 98 && r <= 107 && g <= 8 && b <= 8) burgundy++;
                if (Math.abs(r - 245) < 6 && Math.abs(g - 237) < 6 && Math.abs(b - 227) < 6) white++;
            }
            return { burgundy, white };
        },
        { imageUrl: 'data:image/png;base64,' + png.toString('base64'), region }
    );
    expect(colors.burgundy).toBeGreaterThan(35);
    expect(colors.white).toBeGreaterThan(500);
}

test('my profile shows the visitor view with owner-only tools, even while hidden', async ({ page }) => {
    const username = 'ProfileOwner_' + Date.now().toString(36);
    await registerAndSignIn(page, username);
    await page.locator('.app-sidebar').getByRole('link', { name: 'My profile' }).click();
    await expect(page.getByRole('heading', { name: 'My profile' })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'Your profile is hidden' })).toBeVisible();
    await expect(page.getByRole('heading', { name: username })).toBeVisible();
    const tools = page.getByRole('region', { name: 'Your profile tools' });
    await expect(tools.getByText('Messages received')).toBeVisible();
    await expect(tools.getByRole('button', { name: 'QR code' })).toBeVisible();
    await expect(page.getByText('No questions yet. Share your link to get your first one.')).toBeVisible();
    await page.getByRole('switch', { name: 'Preview as visitor' }).check();
    await expect(tools).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Edit profile' })).toHaveCount(0);
    await page.getByRole('switch', { name: 'Preview as visitor' }).uncheck();
    await page.getByRole('switch', { name: 'Show public profile' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Make profile public' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Your profile is hidden' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Open public page' })).toBeVisible();
    const html = await (await page.request.get('/' + username)).text();
    expect(html).toContain(username);
    expect(html).not.toContain(username.toLowerCase() + '@example.test');
});
