import { expect, test, type Browser, type Page } from '@playwright/test';
import { fitsEveryWidth, widths } from './layout';
import { adminOrigin, staffFixture, type Staff } from './staff';

const headers = { 'X-Roastruth-Request': '1' };
const languages = {
    en: { other: 'العربية', next: 'ar', dir: 'rtl' },
    ar: { other: 'English', next: 'en', dir: 'ltr' }
};
const locales = ['en', 'ar'] as const;

async function newAccount(page: Page): Promise<Staff> {
    const username = 'Menu' + Date.now().toString(36);
    const password = 'Browser fixture long test password 7!';
    const data = { username, email: username + '@example.test', password, confirmPassword: password };
    expect((await page.request.post('/api/auth/register', { headers, data })).status()).toBe(201);
    return { username, password };
}

/** A touch screen signed in to a new account, or to the given one. */
async function phone(browser: Browser, account?: Staff) {
    const context = await browser.newContext({
        viewport: { width: 360, height: 780 },
        hasTouch: true,
        isMobile: true
    });
    const page = await context.newPage();
    const data = account || (await newAccount(page));
    expect((await page.request.post('/api/auth/login', { headers, data })).ok()).toBe(true);
    return page;
}

/** Opens a menu and waits until the shared overlay behaviour has registered it. */
async function openMenu(page: Page, trigger = '.account-menu summary') {
    await page.locator(trigger).tap();
    await page.waitForFunction(() => history.state?.roastruthOverlay);
}

test('the language button in an open menu changes the language', async ({ browser }) => {
    test.setTimeout(60000);
    const page = await phone(browser);
    const menus = [
        ['/app/inbox?status=unread', '.account-menu summary', '.account-popover'],
        ['/explore', '.public-menu-toggle', '#public-header-menu']
    ];
    for (const locale of locales) {
        const { other, next, dir } = languages[locale];
        const switched = async (path: string) => {
            await expect(page).toHaveURL(`/${next}${path}`);
            await expect(page.locator('html')).toHaveAttribute('dir', dir);
            const saved = (await page.context().cookies()).find(({ name }) => name === 'roastruth_locale');
            expect(saved?.value).toBe(next);
        };
        for (const [path, trigger, panel] of menus) {
            const language = page.locator(panel).getByRole('link', { name: other });
            await page.goto(`/${locale}${path}`);
            await openMenu(page, trigger);
            await language.tap();
            await switched(path);
            // The menu left no entry behind: one step back is the page it was opened on.
            await page.evaluate(() => history.back());
            await expect(page).toHaveURL(`/${locale}${path}`);
        }
        // Reloading with the menu open keeps its history entry; the language still changes.
        await page.goto(`/${locale}/app/settings#appearance`);
        await openMenu(page);
        await page.reload();
        await page.locator('.settings-flow').getByRole('link', { name: other }).tap();
        await switched('/app/settings#appearance');
    }
    await page.context().close();
});

test('page loads started while a menu or dialog is open finish', async ({ browser }) => {
    test.setTimeout(60000);
    // The staff console has its own host, so its link leaves the site.
    const staff = await phone(browser, await staffFixture('moderator'));
    await staff.goto('/en/app/inbox');
    await openMenu(staff);
    await staff.locator('.account-popover').getByRole('link', { name: 'Admin' }).tap();
    await expect(staff).toHaveURL(new RegExp('^' + adminOrigin));
    await staff.context().close();

    // Another tab signs in to a different account: the page reloads instead of staying on the spinner.
    const page = await phone(browser);
    const cancelled: string[] = [];
    page.on('requestfailed', (request) => {
        if (request.isNavigationRequest()) cancelled.push(request.url());
    });
    const otherTab = await page.context().newPage();
    await otherTab.goto('/en/about');
    await page.bringToFront();
    const announce = (change: string) =>
        otherTab.evaluate(
            (value) => localStorage.setItem('roastruth-session-changed', value),
            change + ':' + Date.now()
        );
    await page.goto('/en/app/inbox');
    await openMenu(page);
    await announce('signed-in');
    await expect(page.locator('.account-popover')).toBeHidden();
    await expect(page.locator('.app-header')).toBeVisible();

    // Signing out everywhere confirms in a dialog.
    await page.goto('/en/app/settings#security');
    const signOutAll = { name: 'Sign out from all devices' };
    await page.getByRole('button', signOutAll).tap();
    await page.waitForFunction(() => history.state?.roastruthOverlay);
    await page.getByRole('dialog').getByRole('button', signOutAll).tap();
    await expect(page).toHaveURL(/\/en\/login$/);
    await expect(page.getByRole('textbox', { name: 'Username or email' })).toBeVisible();
    expect(cancelled).toEqual([]);
    await page.context().close();
});

test('the account menu and the home hero fit every width', async ({ browser }) => {
    test.setTimeout(120000);
    for (const [role, account] of [
        ['user', undefined],
        ['staff', await staffFixture('moderator')]
    ] as const) {
        const page = await phone(browser, account);
        const shot = (name: string) =>
            page.screenshot({ path: test.info().outputPath(`${name}-${role}.png`), animations: 'disabled' });
        for (const locale of locales) {
            await page.goto(`/${locale}/app/inbox`);
            const panel = page.locator('.account-popover');
            for (const width of [...widths, 900]) {
                await page.setViewportSize({ width, height: 780 });
                await openMenu(page);
                if (role === 'staff' && width <= 900)
                    await expect(panel.locator('.mobile-moderation')).toBeVisible();
                const label = `${role} ${locale} menu at ${width}px`;
                const box = (await panel.boundingBox())!;
                expect.soft(box.x, label).toBeGreaterThanOrEqual(0);
                expect.soft(box.x + box.width, label).toBeLessThanOrEqual(width);
                // Every row holds its text on one line, inside the panel.
                const broken = await panel.locator('a, button').evaluateAll((rows) =>
                    rows
                        .filter((row) => row.getClientRects().length)
                        .filter((row) => row.clientHeight > 50 || row.scrollWidth > row.clientWidth)
                        .map((row) => row.textContent || row.ariaLabel)
                );
                expect.soft(broken, label).toEqual([]);
                await shot(`menu-${locale}-${width}`);
                await page.keyboard.press('Escape');
                await page.waitForFunction(() => !history.state?.roastruthOverlay);
            }
            await page.goto(`/${locale}`);
            await fitsEveryWidth(page, `${role} ${locale} home`);
            const accent = page.locator('.hero h1 em');
            if (locale === 'ar') await expect(accent).toHaveText('كلام صريح.');
            for (const width of widths) {
                await page.setViewportSize({ width, height: 780 });
                const lines = await accent.evaluate((line) => {
                    const text = document.createRange();
                    text.selectNodeContents(line);
                    return new Set([...text.getClientRects()].map((rect) => Math.round(rect.top))).size;
                });
                expect.soft(lines, `${locale} hero line at ${width}px`).toBe(1);
                await shot(`hero-${locale}-${width}`);
            }
        }
        await page.context().close();
    }
});
