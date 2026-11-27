import { expect, test, type Browser, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const password = 'Test-only long password';

async function registerAndSignIn(page: Page, username: string) {
    await page.goto('/en/register');
    await page.getByLabel('Username', { exact: true }).fill(username);
    await page.getByLabel('Email address').fill(username.toLowerCase() + '@example.test');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page.getByText('Registration request received.', { exact: false })).toBeVisible();
    await page.getByRole('status').getByRole('link', { name: 'Sign in' }).click();
    await page.getByRole('textbox', { name: 'Username or email' }).fill(username);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('heading', { name: new RegExp(username) })).toBeVisible();
}

test('landing supports persistent themes, keyboard access, Arabic RTL and mobile width', async ({ page }) => {
    const violations: string[] = [];
    page.on('console', (message) => {
        if (message.type() === 'error' && message.text().includes('Content Security Policy'))
            violations.push(message.text());
    });
    const response = await page.goto('/en');
    expect(response?.headers()['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(response?.headers()['content-security-policy']).not.toContain("'unsafe-inline'");
    await expect(page.getByRole('heading', { name: /No names/ })).toBeVisible();
    await page.screenshot({ path: test.info().outputPath('landing-desktop.png'), fullPage: true });
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to main content' })).toBeFocused();
    const themes = page.getByRole('combobox', { name: 'Appearance' });
    for (const mode of ['light', 'dark', 'black']) {
        await themes.selectOption(mode);
        await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
    }
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'black');
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await themes.selectOption('system');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('link', { name: 'العربية' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByRole('heading', { name: /بلا أسماء/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await page.screenshot({ path: test.info().outputPath('landing-mobile-ar.png'), fullPage: true });
    await page.goto('/');
    await expect(page).toHaveURL('/ar');
    expect((await page.request.get('/other/login')).status()).toBe(404);
    expect(violations).toEqual([]);
});

test('a real anonymous message can be received, archived, restored and deleted', async ({
    page,
    browser
}) => {
    test.setTimeout(45000);
    await page.goto('/en/app/inbox');
    await expect(page).toHaveURL('/en/login');
    await registerAndSignIn(page, 'InboxMember');
    await page.getByRole('link', { name: 'Share link', exact: true }).first().click();
    const link = await page.getByRole('link', { name: /^\/send\// }).getAttribute('href');
    expect(link).toMatch(/^\/send\//);
    await page.getByRole('button', { name: 'QR code', exact: true }).click();
    await expect(page.getByRole('img', { name: 'QR code for your public messaging link' })).toBeVisible();
    const guest = await browser.newContext();
    const sender = await guest.newPage();
    try {
        await sender.goto(link!);
        const content = '<b>Plain text</b>\n' + 'رسالة' + ' ' + String.fromCodePoint(0x1f642);
        await sender.getByLabel('Your message').fill(content);
        await sender.getByRole('button', { name: 'Send message' }).click();
        await expect(sender.getByText('Message sent.', { exact: true })).toBeVisible();
        await page.getByRole('link', { name: 'Inbox', exact: true }).click();
        await expect(page.getByText('<b>Plain text</b>', { exact: false })).toBeVisible();
        await expect(page.getByText('1 unread message')).toBeVisible();
        await page.getByRole('button', { name: 'Report', exact: true }).click();
        await page.getByRole('dialog').getByLabel('Reason').selectOption('spam');
        await page
            .getByRole('dialog')
            .getByLabel('Additional details (optional)')
            .fill('Browser report note');
        await page.getByRole('button', { name: 'Send report' }).click();
        await expect(page.getByText('Report submitted.', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Mark all as read' }).click();
        await expect(page.getByText('No unread messages')).toBeVisible();
        await page.getByRole('button', { name: 'Archive', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();
        await page.getByLabel('Folder').selectOption('archive');
        await page.getByRole('button', { name: 'Restore' }).click();
        await page.getByLabel('Folder').selectOption('inbox');
        await page.getByRole('button', { name: 'Delete', exact: true }).click();
        const dialog = page.getByRole('dialog');
        await expect(dialog).toBeVisible();
        await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Nothing here yet' })).toBeVisible();

        await page.getByRole('link', { name: 'Settings', exact: true }).click();
        await page.getByLabel('Display name').fill('Visible name');
        await page.getByLabel('Show public profile').check();
        await page.getByRole('button', { name: 'Save changes' }).click();
        await expect(page.getByText('Saved.', { exact: true })).toBeVisible();
        await page.getByRole('link', { name: 'Share link', exact: true }).click();
        await expect(page.getByRole('link', { name: 'Open public profile' })).toBeVisible();
        await page.getByRole('button', { name: 'Replace link', exact: true }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Replace link', exact: true }).click();
        await expect(page.getByRole('link', { name: /^\/send\// })).not.toHaveAttribute('href', link!);

        await sender.goto(link!);
        await sender.getByLabel('Your message').fill('Old link is unavailable');
        await sender.getByRole('button', { name: 'Send message' }).click();
        await expect(sender.getByRole('alert').filter({ hasText: 'unavailable' })).toBeVisible();
        await page.goto('/en/app/moderation');
        await expect(page.getByText('Moderator access is required.')).toBeVisible();
        await test.step('a moderator can review the snapshot after inbox deletion', () =>
            reviewReport(browser));
    } finally {
        await guest.close();
    }
});

async function reviewReport(browser: Browser) {
    const fixture = JSON.parse(await readFile('build/playwright/moderator.json', 'utf8')) as {
        username: string;
        password: string;
    };
    const page = await browser.newPage();
    try {
        await page.goto('/en/login');
        await page.getByRole('textbox', { name: 'Username or email' }).fill(fixture.username);
        await page.getByLabel('Password', { exact: true }).fill(fixture.password);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await expect(page.getByRole('heading', { name: /ModeratorFixture/ })).toBeVisible();
        await page.goto('/en/app/moderation');
        await page.getByRole('button', { name: 'View report' }).click();
        const report = page.locator('.message-card').filter({ hasText: 'Browser report note' });
        await expect(report.getByText('<b>Plain text</b>', { exact: false })).toBeVisible();
        await report.getByRole('button', { name: 'Mark reviewed' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Mark reviewed' }).click();
        await expect(page.getByText('No reports match this status.')).toBeVisible();
        await page.getByLabel('Report status').selectOption('reviewed');
        await expect(page.getByRole('button', { name: 'View report' })).toBeVisible();
    } finally {
        await page.close();
    }
}

test('expired access restores once across browser tabs and logout clears both views', async ({
    page,
    context
}) => {
    await registerAndSignIn(page, 'SessionMember');
    await context.clearCookies({ name: 'rt_access' });
    let rotations = 0;
    context.on('request', (request) => {
        if (request.method() === 'POST' && request.url().endsWith('/api/auth/refresh')) rotations++;
    });
    const other = await context.newPage();
    await Promise.all([page.goto('/en/app'), other.goto('/en/app/settings')]);
    await expect(page.getByRole('heading', { name: /SessionMember/ })).toBeVisible();
    await expect(other.getByRole('heading', { name: 'Settings' })).toBeVisible();
    expect(rotations).toBe(1);
    await other.getByRole('button', { name: 'Sign out from all devices' }).click();
    await other.getByRole('dialog').getByRole('button', { name: 'Sign out from all devices' }).click();
    await expect(other).toHaveURL('/en/login');
    await expect(page).toHaveURL('/en/login');
});
