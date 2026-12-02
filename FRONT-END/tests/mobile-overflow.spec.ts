import { expect, test, type Browser, type BrowserContextOptions, type Page } from '@playwright/test';
import { fitsEveryWidth } from './layout';

const headers = { 'X-Roastruth-Request': '1' };
const origin = 'http://127.0.0.1:4317';
const publicPages = (handle: string, linkId: string, locale: string) => [
    '/' + locale,
    '/' + locale + '/explore',
    '/' + locale + '/login',
    '/' + locale + '/register',
    '/' + handle,
    '/' + locale + '/profile/' + linkId,
    '/' + locale + '/u/' + handle
];
const appPages = [
    '',
    '/inbox',
    '/share',
    '/studio',
    '/explore',
    '/duo',
    '/profile',
    '/settings',
    '/notifications',
    '/visits'
];

async function phone(browser: Browser, locale: string, storageState?: BrowserContextOptions['storageState']) {
    const context = await browser.newContext({
        storageState,
        viewport: { width: 360, height: 780 },
        isMobile: true,
        hasTouch: true
    });
    await context.addCookies([{ name: 'roastruth_locale', value: locale, url: origin }]);
    return context.newPage();
}

async function fits(page: Page, path: string) {
    await page.goto(path);
    await expect(page.locator('main h1, main .loading').first()).toBeVisible();
    await expect(page.locator('main .loading')).toHaveCount(0);
    await fitsEveryWidth(page, path);
    const name = path
        .replace(/[^a-z0-9]+/gi, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);
    await page.screenshot({ path: test.info().outputPath(`${name}-360.png`), fullPage: true });
}

test('no public or app page scrolls sideways from 320 to 1440px, even with a 64-character username', async ({
    browser
}) => {
    test.setTimeout(240000);
    const username = ('Wide' + Date.now().toString(36)).padEnd(64, 'w');
    const password = 'Mobile layout fixture password 7!';
    const owner = await browser.newContext();
    const data = {
        username,
        email: 'wide' + Date.now() + '@example.test',
        password,
        confirmPassword: password
    };
    expect((await owner.request.post(origin + '/api/auth/register', { headers, data })).status()).toBe(201);
    expect(
        (await owner.request.post(origin + '/api/auth/login', { headers, data: { username, password } })).ok()
    ).toBe(true);
    const updated = await owner.request.patch(origin + '/api/me/profile', {
        headers,
        data: {
            profilePublic: true,
            bio: 'A bio that is long enough to wrap across several lines on a phone.'
        }
    });
    const { publicLinkId } = (await updated.json()).profile;
    // The app opens with its content: the server renders the signed-in home, not a spinner.
    const home = await (await owner.request.get(origin + '/en/app')).text();
    expect(home).toContain(username);
    expect(home).not.toMatch(/class="(?:inline-)?loading/);
    const signedIn = await owner.storageState();
    await owner.close();

    for (const locale of ['en', 'ar']) {
        const visitor = await phone(browser, locale);
        for (const path of publicPages(username, publicLinkId, locale)) await fits(visitor, path);
        await visitor.context().close();
        const member = await phone(browser, locale, signedIn);
        for (const path of appPages) await fits(member, '/' + locale + '/app' + path);
        await member.context().close();
    }
});
