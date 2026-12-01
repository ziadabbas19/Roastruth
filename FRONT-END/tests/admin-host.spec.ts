import { fitsEveryWidth } from './layout';
import { expect, test, type Page } from '@playwright/test';
import { NextRequest } from 'next/server';
import { proxy } from '../src/proxy';
import { adminHostMark } from '../src/lib/site';
import { adminOrigin, enroll, signIn, staffFixture } from './staff';

const main = 'http://127.0.0.1:4317';

test.describe('admin host routing', () => {
    const route = (url: string, method = 'GET', headers: Record<string, string> = {}) =>
        proxy(new NextRequest(url, { method, headers: { host: new URL(url).host, ...headers } }));
    /** The header the proxy hands to the layouts. */
    const marked = (response: Response) =>
        response.headers.get('x-middleware-request-x-roastruth-admin-host');
    const rewritten = (response: Response) => response.headers.get('x-middleware-rewrite');
    test.afterEach(() => {
        delete process.env.ADMIN_ORIGIN;
    });

    test('without ADMIN_ORIGIN the console stays at /{locale}/admin', () => {
        const page = route('https://roastruth.test/en/admin/users');
        expect(page.status).toBe(200);
        expect(rewritten(page)).toBeNull();
        expect(route('https://roastruth.test/api/admin/state').headers.get('x-middleware-next')).toBe('1');
        expect(route('https://roastruth.test/robots.txt').headers.get('x-middleware-next')).toBe('1');
    });

    test('with ADMIN_ORIGIN each host serves only its part', () => {
        process.env.ADMIN_ORIGIN = 'https://admin.roastruth.test';
        const admin = 'https://admin.roastruth.test';
        // Main host: no console API; pages answer 404 from the admin layout.
        expect(route('https://roastruth.test/api/admin/state').status).toBe(404);
        expect(route('https://roastruth.test/api/ADMIN/state').status).toBe(404);
        expect(route('https://roastruth.test/api/auth/login', 'POST').status).toBe(200);
        expect(route('https://roastruth.test/sw.js').headers.get('x-middleware-next')).toBe('1');

        // Only the proxy marks admin host requests; a client's copy is dropped, dotted paths included.
        const forged = { 'x-roastruth-admin-host': '1' };
        expect(marked(route('https://roastruth.test/en/admin', 'GET', forged))).toBeNull();
        expect(marked(route('https://roastruth.test/en/admin/users/a.b', 'GET', forged))).toBeNull();
        expect(marked(route(admin + '/en/users'))).toBe(adminHostMark());

        // Admin host: clean paths rewritten into the console.
        expect(rewritten(route(admin + '/en'))).toBe(admin + '/en/admin');
        expect(rewritten(route(admin + '/ar/users/abc'))).toBe(admin + '/ar/admin/users/abc');
        expect(rewritten(route(admin + '/en/login'))).toBeNull();
        expect(route(admin + '/en/users').headers.get('x-robots-tag')).toBe('noindex, nofollow');
        for (const [from, to] of [
            ['/', '/en'],
            ['/users?page=2', '/en/users?page=2'],
            ['/en/admin/users', '/en/users'],
            ['/ar/admin', '/ar']
        ]) {
            const response = route(admin + from);
            expect(response.status, from).toBe(307);
            expect(response.headers.get('location'), from).toBe(admin + to);
        }
        // Main-site pages fall through to the console, which has no such page.
        expect(rewritten(route(admin + '/en/app/inbox'))).toBe(admin + '/en/admin/app/inbox');

        // Only the console, sign-in and session APIs.
        for (const [path, method, status] of [
            ['/api/admin/users', 'GET', 200],
            ['/api/auth/login', 'POST', 200],
            ['/api/auth/refresh', 'POST', 200],
            ['/api/auth/logout', 'POST', 200],
            ['/api/auth/email/otp', 'POST', 200],
            ['/api/me/profile', 'GET', 200],
            ['/api/me/profile', 'PATCH', 404],
            ['/api/auth/register', 'POST', 404],
            ['/api/auth/google/start', 'POST', 404],
            ['/api/me/messages', 'GET', 404],
            ['/api/users/someone', 'GET', 404]
        ] as const)
            expect(route(admin + path, method).status, method + ' ' + path).toBe(status);

        // Not indexed and not the installable app.
        expect(route(admin + '/sw.js').status).toBe(404);
        expect(route(admin + '/manifest.webmanifest').status).toBe(404);
    });

    test('the admin host robots file disallows everything', async () => {
        process.env.ADMIN_ORIGIN = 'https://admin.roastruth.test';
        expect(await route('https://admin.roastruth.test/robots.txt').text()).toBe(
            'User-agent: *\nDisallow: /\n'
        );
    });
});

/** No sideways scroll, and the bottom bar holds four sections and "More" without overlap. */
async function checkMobile(page: Page, width: number) {
    // Phones zoom out to fit wide content, so compare with the device width, not innerWidth.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const items = await page.locator('.admin-mobile-nav > *').evaluateAll((elements) =>
        elements.map((element) => {
            const box = element.getBoundingClientRect();
            const label = element.querySelector<HTMLElement>('.app-nav-label')!;
            return { left: box.left, right: box.right, clipped: label.scrollWidth > label.clientWidth + 1 };
        })
    );
    expect(items).toHaveLength(5);
    items.sort((a, b) => a.left - b.left);
    for (const [index, item] of items.entries()) {
        expect(item.clipped).toBe(false);
        if (index) expect(item.left).toBeGreaterThanOrEqual(items[index - 1].right - 0.5);
    }
}

test('the console lives on its own host with a session that survives reloads, tabs and restarts', async ({
    page,
    browser
}) => {
    test.setTimeout(300000);
    const owner = await staffFixture('owner');

    // The main host no longer serves the console or its API.
    expect((await page.goto('/en/admin'))?.status()).toBe(404);
    expect((await page.request.get('/api/admin/state')).status()).toBe(404);

    // The admin host sends visitors to its own sign-in, without sign-up or social sign-in.
    const visit = await page.goto(adminOrigin + '/');
    await expect(page).toHaveURL(adminOrigin + '/en/login');
    expect(visit?.headers()['x-robots-tag']).toBe('noindex, nofollow');
    await expect(page.getByRole('link', { name: 'Create account' })).toHaveCount(0);
    await expect(page.locator('.public-footer')).toHaveCount(0);
    await signIn(page, owner);
    await expect(page).toHaveURL(adminOrigin + '/en');
    await enroll(page, owner);

    // Host-only cookies: nothing reaches the main site, and the console cookie outlives the browser.
    const cookies = await page.context().cookies(adminOrigin);
    expect(cookies.every((cookie) => cookie.domain === 'admin.localhost')).toBe(true);
    expect((await page.context().cookies(main)).some((cookie) => cookie.name === 'rt_access')).toBe(false);
    const consoleCookie = cookies.find((cookie) => cookie.name === 'rt_admin')!;
    expect(consoleCookie.httpOnly).toBe(true);
    expect(consoleCookie.sameSite).toBe('Strict');
    // It lasts as long as the sign-in, which staff renew 30 days after signing in.
    const signInCookie = cookies.find((cookie) => cookie.name === 'rt_refresh')!;
    expect(Math.abs(consoleCookie.expires - signInCookie.expires)).toBeLessThan(2);
    expect(consoleCookie.expires).toBeGreaterThan(Date.now() / 1000 + 29 * 86400);
    expect(consoleCookie.expires).toBeLessThan(Date.now() / 1000 + 31 * 86400);
    await expect(page.getByRole('link', { name: 'Back to app' })).toHaveAttribute('href', main + '/en/app');

    // Reload, a new tab and a restarted browser stay unlocked.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    const tab = await page.context().newPage();
    await tab.goto(adminOrigin + '/en/users');
    await expect(tab.getByRole('heading', { name: 'Users' })).toBeVisible();
    await expect(tab.locator('.app-sidebar [aria-current="page"]')).toHaveText('Users');
    const state = await page.context().storageState();
    const persistent = { ...state, cookies: state.cookies.filter((cookie) => cookie.expires > 0) };
    const restarted = await browser.newContext({ storageState: persistent });
    const reopened = await restarted.newPage();
    await reopened.goto(adminOrigin + '/en/system');
    await expect(reopened.getByRole('heading', { name: 'System health' })).toBeVisible();
    await restarted.close();
    // After the access token expires, the console refreshes it without asking for the code again.
    const expired = await browser.newContext({
        storageState: {
            ...persistent,
            cookies: persistent.cookies.filter((cookie) => cookie.name !== 'rt_access')
        }
    });
    const later = await expired.newPage();
    await later.goto(adminOrigin + '/en/audit');
    await expect(later.getByRole('heading', { name: 'Audit log' })).toBeVisible();
    // Moving between sections keeps it unlocked.
    for (const name of ['Users', 'Reports', 'Overview']) {
        await later.locator('.app-sidebar').getByRole('link', { name }).click();
        await expect(later.locator('main h1').first()).toHaveText(name);
    }
    await expect(later.getByRole('heading', { name: 'Unlock the admin console' })).toHaveCount(0);
    await expired.close();

    // Every page on phones, in English and Arabic.
    const users = await (await page.request.get(adminOrigin + '/api/admin/users?q=OwnerFixture')).json();
    const pages = [
        '',
        '/users',
        '/users/' + users.users[0].id,
        '/reports',
        '/library',
        '/team',
        '/audit',
        '/system'
    ];
    for (const locale of ['en', 'ar']) {
        // Full page loads add up; stay under the console's limit of 120 requests a minute per staff member.
        if (locale === 'ar') await page.waitForTimeout(60000);
        for (const width of [360, 430]) {
            const phone = await browser.newContext({
                storageState: persistent,
                viewport: { width, height: 800 },
                isMobile: true,
                hasTouch: true
            });
            const mobile = await phone.newPage();
            for (const path of pages) {
                await mobile.goto(`${adminOrigin}/${locale}${path}`);
                await expect(mobile.locator('main h1').first()).toBeVisible();
                await expect(mobile.locator('main .loading, main .inline-loading')).toHaveCount(0);
                await checkMobile(mobile, width);
                if (width === 360) await fitsEveryWidth(mobile, `${locale}${path}`);
                const [, section = 'overview', detail] = path.split('/');
                const name = `admin-${locale}-${width}-${section}${detail ? '-detail' : ''}.png`;
                await mobile.screenshot({ path: test.info().outputPath(name), fullPage: true });
            }
            // "More" holds the remaining sections and closes after navigating.
            const more = mobile.locator('.admin-more');
            await more.locator('summary').click();
            await expect(more.locator('.admin-more-menu')).toBeVisible();
            await mobile.screenshot({ path: test.info().outputPath(`admin-${locale}-${width}-more.png`) });
            await more.getByRole('link', { name: locale === 'ar' ? 'الفريق' : 'Team' }).click();
            await expect(mobile).toHaveURL(`${adminOrigin}/${locale}/team`);
            await expect(mobile.locator('.admin-more-menu')).toBeHidden();
            await expect(mobile.locator('.admin-more summary')).toHaveAttribute('data-current', 'true');
            await phone.close();
        }
    }

    // Lock ends the session in every tab, including after a reload.
    await page.getByRole('button', { name: 'Lock' }).click();
    await expect(page.getByRole('heading', { name: 'Unlock the admin console' })).toBeVisible();
    await tab.reload();
    await expect(tab.getByRole('heading', { name: 'Unlock the admin console' })).toBeVisible();
});

test('members signed in on the admin host get the same 404 as visitors', async ({ page }) => {
    const username = 'HostMember_' + Date.now().toString(36);
    const password = 'Test-only long password 7!';
    const registered = await page.request.post('/api/auth/register', {
        headers: { 'X-Roastruth-Request': '1' },
        data: {
            username,
            email: username.toLowerCase() + '@example.test',
            password,
            confirmPassword: password
        }
    });
    expect(registered.status()).toBe(201);
    // Registration and the main site's API stay off the admin host.
    const offHost = await page.request.post(adminOrigin + '/api/auth/register', {
        headers: { 'X-Roastruth-Request': '1' },
        data: {}
    });
    expect(offHost.status()).toBe(404);
    await page.goto(adminOrigin + '/en/login');
    const consoleResponse = page.waitForResponse((response) => response.url() === adminOrigin + '/en');
    await signIn(page, { username, password });
    expect((await consoleResponse).status()).toBe(404);
    expect((await page.request.get(adminOrigin + '/api/admin/state')).status()).toBe(404);
    expect((await page.request.get(adminOrigin + '/en/users')).status()).toBe(404);
});
