import { chromium, expect, test, type BrowserContext, type Page } from '@playwright/test';

const password = 'Portable fixture password 7!';
const csrf = { 'X-Roastruth-Request': '1' };

async function createAccount(page: Page, username: string) {
    await page.goto('/en/register');
    await page.getByLabel('Username', { exact: true }).fill(username);
    await expect(page.getByText('Username is available.')).toBeVisible();
    await page.getByLabel('Email address').fill(username.toUpperCase() + '@example.test');
    await expect(page.getByText(/Use your username to sign in until/)).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create account' }).click();
    await expect(page).toHaveURL('/en/app/inbox');
}

async function signIn(context: BrowserContext, username: string) {
    const result = await context.request.post('/api/auth/login', {
        headers: csrf,
        data: { identifier: username, password }
    });
    expect(result.status()).toBe(200);
}

test('registration validates live input, signs in automatically and supports other-device sign-out', async ({
    page,
    context,
    browser
}) => {
    await createAccount(page, 'HotfixRegister');
    const refresh = (await context.cookies()).find((cookie) => cookie.name === 'rt_refresh');
    expect(refresh?.httpOnly).toBe(true);
    expect(refresh?.sameSite).toBe('Strict');
    expect((refresh?.expires || 0) * 1000 - Date.now()).toBeGreaterThan(59 * 86_400_000);

    const other = await browser.newContext({
        baseURL: 'http://127.0.0.1:4317',
        isMobile: true,
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/604.1'
    });
    try {
        await signIn(other, 'HOTFIXREGISTER');
        await page.goto('/en/app/settings#security');
        await expect(page.getByRole('heading', { name: 'Active Sessions' })).toBeVisible();
        await expect(page.getByText('Current device', { exact: true })).toBeVisible();
        await expect(page.getByText('Safari', { exact: true })).toBeVisible();
        await page.getByRole('button', { name: 'Sign out of all other devices' }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Sign out of all other devices' }).click();
        await expect(page.getByText('Safari', { exact: true })).toHaveCount(0);
        const denied = await other.request.get('/api/me/profile');
        expect(denied.status()).toBe(401);
        await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
        await page.locator('#personal summary').click();
        await page.getByLabel('Requested username').fill('Next Name');
        await expect(
            page.getByText('Use 3 to 64 English letters, numbers or underscores only.')
        ).toBeVisible();
        await page.getByLabel('Requested username', { exact: true }).fill('Next_Name');
        await expect(page.getByText('Username is available.')).toBeVisible();
        const second = await other.newPage();
        await second.goto('/en/register');
        await second.getByLabel('Username', { exact: true }).fill('hotfixregister');
        await expect(second.getByText('That username is unavailable.')).toBeVisible();
        const options = second.getByRole('button', { name: /^hotfixregister_\d{4}$/ });
        await expect(options.first()).toBeVisible();
        await options.first().click();
        await expect(second.getByText('Username is available.')).toBeVisible();
    } finally {
        await other.close();
    }
});

test('refresh recovers from network errors and when Web Locks is unavailable', async ({ context, page }) => {
    await context.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }));
    await createAccount(page, 'RefreshFallback');
    await context.clearCookies({ name: 'rt_access' });
    let attempts = 0;
    await context.route('**/api/auth/refresh', (route) => {
        attempts++;
        return attempts <= 2 ? route.abort('internetdisconnected') : route.continue();
    });
    await page.goto('/en/app');
    await expect(page).toHaveURL('/en/app');
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: /RefreshFallback/ })).toBeVisible();
    expect(attempts).toBeGreaterThanOrEqual(3);

    await context.clearCookies({ name: 'rt_access' });
    const tab = await context.newPage();
    await Promise.all([page.goto('/en/app'), tab.goto('/en/app/settings')]);
    await expect(page.getByRole('heading', { name: /RefreshFallback/ })).toBeVisible();
    await expect(tab.getByRole('heading', { name: 'Settings' })).toBeVisible();
});

test('a reopened browser profile restores the session from the PWA start URL', async ({}, testInfo) => {
    const profile = testInfo.outputPath('browser-profile');
    const options = { baseURL: 'http://127.0.0.1:4317' };
    let context = await chromium.launchPersistentContext(profile, options);
    try {
        const page = context.pages()[0];
        await createAccount(page, 'RestartFixture');
        await page.evaluate(async () => {
            await navigator.serviceWorker.ready;
        });
        await context.clearCookies({ name: 'rt_access' });
        await context.close();

        context = await chromium.launchPersistentContext(profile, options);
        const reopened = context.pages()[0];
        await reopened.goto('/');
        await expect(reopened).toHaveURL('/en/app');
        await expect(reopened.getByRole('heading', { name: /RestartFixture/ })).toBeVisible();
        expect(await reopened.evaluate(async () => (await caches.keys()).length)).toBe(0);
        expect((await context.request.get('/api/me/profile')).headers()['cache-control']).toContain(
            'no-store'
        );
    } finally {
        await context.close();
    }
});

test('Google appears on both entry pages and the verification banner can be used or dismissed', async ({
    page
}) => {
    await page.route('**/api/auth/options', (route) =>
        route.fulfill({
            json: {
                email: true,
                providers: ['google'],
                captchaSiteKey: null
            }
        })
    );
    await page.goto('/en/login');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await createAccount(page, 'BannerFixture');
    await page.goto('/en/register');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();

    // The banner sits on the app's home page.
    await page.goto('/en/app');
    const banner = page.locator('.verification-banner');
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Verify email' }).click();
    await expect(banner.getByLabel('8-digit code')).toBeVisible();
    await banner.getByRole('button', { name: 'Dismiss' }).click();
    await expect(banner).toHaveCount(0);
});

test('English username feedback and password checks update live', async ({ page }) => {
    await page.goto('/en/register');
    const name = page.getByLabel('Username', { exact: true });
    const secret = page.getByLabel('Password', { exact: true });
    const confirmation = page.getByLabel('Confirm password', { exact: true });
    const requirements = page.getByRole('list', { name: 'Password requirements' });
    const submit = page.getByRole('button', { name: 'Create account' });
    await expect(requirements.locator('[data-met=true]')).toHaveCount(0);
    await name.fill('اسم_جديد');
    await expect(page.getByText('Use 3 to 64 English letters, numbers or underscores only.')).toBeVisible();
    await name.fill('Name_7');
    await expect(page.getByText('Username is available.')).toBeVisible();
    await page.getByLabel('Email address').fill('name7@example.test');
    await secret.fill('No special 1234');
    await confirmation.fill('No special 1234');
    await expect(
        requirements.getByRole('listitem').filter({ hasText: 'One special character' })
    ).toHaveAttribute('data-met', 'false');
    await expect(submit).toBeDisabled();
    await secret.fill(password);
    await expect(requirements.locator('[data-met=true]')).toHaveCount(6);
    await expect(submit).toBeDisabled();
    await confirmation.fill(password);
    await expect(submit).toBeEnabled();

    await page.route('**/api/auth/onboarding', (route) =>
        route.fulfill({ json: { provider: 'google', needsEmail: false } })
    );
    await page.goto('/en/login?oauth=onboarding');
    await page.getByLabel('Choose a username').fill('Name With Space');
    await expect(page.getByText('Use 3 to 64 English letters, numbers or underscores only.')).toBeVisible();
    await expect(page.locator('form').getByRole('button', { name: 'Create account' })).toBeDisabled();
});

test('password input layout, confirmation and visibility work across mobile widths and themes', async ({
    page
}, testInfo) => {
    await page.goto('/en/register');
    const confirmation = page.getByLabel('Confirm password', { exact: true });
    const field = page.getByLabel('Password', { exact: true });
    const show = page.getByRole('button', { name: 'Show password', exact: true });
    const long = 'a'.repeat(72);
    await field.fill(long);
    await show.click();
    await expect(field).toHaveAttribute('type', 'text');
    await expect(confirmation).toHaveAttribute('type', 'password');
    await confirmation.fill('mismatch');
    await expect(page.getByText('Passwords do not match.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Create account' })).toBeDisabled();
    await confirmation.fill(long);
    await expect(page.getByText('Passwords match')).toBeVisible();
    await page.getByRole('button', { name: 'Hide password', exact: true }).click();
    await expect(field).toHaveAttribute('type', 'password');
    await page.screenshot({ path: testInfo.outputPath('registration-confirmation.png'), fullPage: true });

    for (const locale of ['en', 'ar']) {
        await page.goto('/' + locale + '/register');
        for (const [index, width] of [320, 360, 390, 412, 430].entries()) {
            await page.setViewportSize({ width, height: 810 });
            await page.evaluate((index) => {
                const theme = ['light', 'dark', 'black', 'system', 'light'][index];
                document.documentElement.dataset.theme =
                    theme === 'system'
                        ? matchMedia('(prefers-color-scheme: dark)').matches
                            ? 'dark'
                            : 'light'
                        : theme;
                document.documentElement.style.zoom = index === 4 ? '1.25' : '';
            }, index);
            const input = page.locator('.password-wrap input').first();
            await input.fill(long);
            const geometry = await input.evaluate((element) => {
                const field = element.getBoundingClientRect();
                const button = element.parentElement!.querySelector('button')!.getBoundingClientRect();
                const { direction, paddingInlineEnd } = getComputedStyle(element);
                const zoom = document.documentElement.style.zoom
                    ? Number(document.documentElement.style.zoom)
                    : 1;
                const distance = direction === 'rtl' ? button.right - field.left : field.right - button.left;
                return {
                    distance,
                    padding: parseFloat(paddingInlineEnd) * zoom,
                    width: button.width / zoom,
                    direction
                };
            });
            expect(geometry.direction).toBe(locale === 'ar' ? 'rtl' : 'ltr');
            expect(geometry.width).toBeGreaterThanOrEqual(44);
            expect(geometry.padding).toBeGreaterThan(geometry.distance);
        }
    }
    await page.screenshot({ path: testInfo.outputPath('registration-arabic.png'), fullPage: true });
    await page.goto('/en/login');
    await page.screenshot({ path: testInfo.outputPath('login.png'), fullPage: true });

    await page.route('**/api/auth/options', (route) =>
        route.fulfill({
            json: { email: true, providers: [], captchaSiteKey: null }
        })
    );
    await page.route('**/api/auth/email/reset', (route) => route.fulfill({ status: 202 }));
    await page.goto('/en/login?flow=reset');
    await page.getByLabel('Email address').fill('fixture@example.test');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByLabel('Confirm password', { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath('password-reset.png'), fullPage: true });
});
