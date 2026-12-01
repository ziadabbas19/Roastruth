import { expect, test, type Locator, type Page } from '@playwright/test';

const headers = { 'X-Roastruth-Request': '1' };

async function signIn(page: Page, username: string) {
    const password = 'Browser fixture long test password 7!';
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
    return (await (await page.request.get('/api/me/profile')).json()).profile as { publicLinkId: string };
}

/** Same-document history steps do not wait for a navigation. */
const back = (page: Page) => page.evaluate(() => history.back());

/** Opens the panel and waits until the shared overlay behaviour has registered it. */
async function open(page: Page, trigger: Locator, panel: Locator) {
    await trigger.click();
    await expect(panel).toBeVisible();
    await page.waitForFunction(() => history.state?.roastruthOverlay);
}

/** Trigger, outside tap, Escape and back button each close the panel; the page stays put. */
async function checkDismissal(
    page: Page,
    trigger: Locator,
    panel: Locator,
    outside: { click: () => Promise<unknown> }
) {
    const url = page.url();
    await open(page, trigger, panel);
    await trigger.click();
    await expect(panel).toBeHidden();

    await open(page, trigger, panel);
    await outside.click();
    await expect(panel).toBeHidden();

    await open(page, trigger, panel);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();

    await open(page, trigger, panel);
    await back(page);
    await expect(panel).toBeHidden();
    expect(page.url()).toBe(url);
}

test('menus and dialogs share one dismissal behaviour', async ({ page, browser }) => {
    test.setTimeout(90000);
    const profile = await signIn(page, 'Overlay' + Date.now().toString(36));
    const guest = await browser.newContext();
    await guest.request.post('/api/messages/' + profile.publicLinkId, {
        headers,
        data: { content: 'A message for the overlay test' }
    });
    await guest.close();

    // Desktop: theme picker, notification bell, account menu and the message menu.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/en/app/share');
    await page.goto('/en/app/inbox');
    const heading = page.getByRole('heading', { level: 1 });
    const header = page.locator('.app-header');
    const picker = page.locator('.appearance-picker').filter({ visible: true });
    const theme = picker.locator('summary');
    const themePanel = picker.locator('.appearance-list');
    await checkDismissal(page, theme, themePanel, heading);

    const bell = header.locator('summary[aria-label^="Notifications"]');
    const bellPanel = header.locator('.notification-popover');
    await checkDismissal(page, bell, bellPanel, heading);

    const account = header.locator('.account-menu summary');
    const accountPanel = header.locator('.account-popover');
    await checkDismissal(page, account, accountPanel, heading);

    const messageMenu = page.getByLabel('Message actions').first();
    const messagePanel = page.locator('.message-card .message-menu-items').first();
    await checkDismissal(page, messageMenu, messagePanel, heading);

    const filters = page.locator('.inbox-advanced summary');
    const filterPanel = page.locator('.inbox-filter-panel');
    await checkDismissal(page, filters, filterPanel, heading);

    // Only one open at a time.
    await theme.click();
    await expect(themePanel).toBeVisible();
    await account.click();
    await expect(accountPanel).toBeVisible();
    await expect(themePanel).toBeHidden();
    // The account menu covers the page below it, so switch to another header menu.
    await bell.click();
    await expect(bellPanel).toBeVisible();
    await expect(accountPanel).toBeHidden();
    await heading.click();
    await expect(bellPanel).toBeHidden();

    // Opening and closing a menu leaves the back button on the previous page.
    await page.waitForFunction(() => !history.state?.roastruthOverlay);
    await back(page);
    await expect(page).toHaveURL(/\/en\/app\/share$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/en\/app\/inbox$/);

    // A page change closes a menu that stays open while used.
    await bell.click();
    await expect(bellPanel).toBeVisible();
    await bellPanel.getByRole('link', { name: 'See all notifications' }).click();
    await expect(page).toHaveURL(/\/en\/app\/notifications$/);
    await expect(bellPanel).toBeHidden();

    // Dialogs: Escape, back button and a tap on the backdrop.
    await page.goto('/en/app/share');
    const dialog = page.getByRole('dialog');
    const replace = {
        // The action sits in the page's "more" menu, which hands over to the dialog.
        click: async () => {
            await page.getByLabel('More actions').click();
            await page.getByRole('button', { name: 'Change link' }).click();
        }
    };
    await replace.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await replace.click();
    await expect(dialog).toBeVisible();
    await back(page);
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/en\/app\/share$/);
    await replace.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(4, 4);
    await expect(dialog).toBeHidden();
    // The dialog's history step finishes before the next navigation.
    await page.waitForFunction(() => !history.state?.roastruthOverlay);

    // Explore filters.
    await page.goto('/en/app/explore');
    const exploreFilters = page.getByRole('button', { name: 'Filters' });
    await checkDismissal(page, exploreFilters, page.locator('.explore-filters'), heading);

    // Phone: the public navigation menu, with touch.
    const phone = await browser.newContext({
        viewport: { width: 360, height: 780 },
        hasTouch: true,
        isMobile: true
    });
    const mobile = await phone.newPage();
    await mobile.goto('/ar/explore');
    const toggle = mobile.locator('.public-menu-toggle');
    const menu = mobile.locator('#public-header-menu');
    await checkDismissal(mobile, toggle, menu, mobile.locator('footer'));
    await open(mobile, toggle, menu);
    await menu.getByRole('link', { name: 'الرئيسية' }).click();
    await expect(mobile).toHaveURL(/\/ar$/);
    await expect(menu).toBeHidden();
    // One back press returns to the page the menu was opened on.
    await back(mobile);
    await expect(mobile).toHaveURL(/\/ar\/explore$/);
    await phone.close();

    // Phone: the notification bell opens a panel that taps close and that navigates, in both languages.
    const signedIn = await browser.newContext({
        storageState: await page.context().storageState(),
        viewport: { width: 360, height: 780 },
        hasTouch: true,
        isMobile: true
    });
    for (const [locale, history] of [
        ['en', 'See all notifications'],
        ['ar', 'شوف كل الإشعارات']
    ]) {
        const tab = await signedIn.newPage();
        await tab.goto(`/${locale}/app/inbox`);
        const trigger = tab.locator('.notification-menu summary');
        const panel = tab.locator('.notification-popover');
        await trigger.tap();
        await expect(panel).toBeVisible();
        await trigger.tap();
        await expect(panel).toBeHidden();
        // The left gutter, above the bottom bar, is outside the panel in both directions.
        await checkDismissal(tab, trigger, panel, { click: () => tab.touchscreen.tap(4, 680) });
        await open(tab, trigger, panel);
        const box = (await panel.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(360);
        await tab.screenshot({ path: test.info().outputPath(`notification-popover-${locale}-360.png`) });
        await panel.locator('.notification-items a').first().tap();
        await expect(tab).toHaveURL(new RegExp(`/${locale}/app/inbox\\?message=`));
        await expect(panel).toBeHidden();
        await open(tab, trigger, panel);
        await panel.getByRole('link', { name: history }).tap();
        await expect(tab).toHaveURL(new RegExp(`/${locale}/app/notifications$`));
        await expect(panel).toBeHidden();
        await tab.close();
    }
    await signedIn.close();
});
