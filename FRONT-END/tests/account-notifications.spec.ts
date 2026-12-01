import { expect, test, type Page } from '@playwright/test';

const headers = { 'X-Roastruth-Request': '1' };
const options = { email: true, providers: ['google'], captchaSiteKey: null };

test('account screens render configured providers, OTP, recovery and email verification in Chromium', async ({
    page
}, info) => {
    await page.route('**/api/auth/options', (route) => route.fulfill({ json: options }));
    await page.route('**/api/auth/onboarding', (route) =>
        route.fulfill({ json: { provider: 'google', needsEmail: true } })
    );
    await page.route('**/api/auth/email/*', (route) => route.fulfill({ status: 202 }));
    await page.goto('/en/login');
    await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Continue with X' })).toHaveCount(0);
    await capture(page, info.outputPath('sign-in-desktop.png'));
    await page.getByRole('link', { name: 'Sign in with an email code' }).click();
    await page.getByLabel('Email address').fill('browser-fixture@example.test');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByLabel('8-digit code')).toBeVisible();
    await capture(page, info.outputPath('email-otp-desktop.png'));
    await page.goto('/en/login?flow=reset');
    await page.getByLabel('Email address').fill('browser-fixture@example.test');
    await page.getByRole('button', { name: 'Send code' }).click();
    await expect(page.getByLabel('New password', { exact: true })).toBeVisible();
    await capture(page, info.outputPath('password-recovery-desktop.png'));
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/ar/login?oauth=onboarding');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.getByText('كمّل إنشاء حسابك')).toBeVisible();
    await capture(page, info.outputPath('oauth-onboarding-mobile-rtl.png'));

    await signIn(page, 'AccountsBrowser');
    await page.goto('/en/app/settings#connected-accounts');
    const panel = page.locator('#connected-accounts');
    await expect(panel.getByRole('button', { name: 'Verify email' })).toBeVisible();
    await panel.getByRole('button', { name: 'Verify email' }).click();
    await panel.getByRole('button', { name: 'Resend verification' }).click();
    await expect(panel.getByLabel('8-digit code')).toBeVisible();
    await panel.screenshot({
        path: info.outputPath('connected-accounts-mobile.png'),
        animations: 'disabled'
    });
});

test('notifications appear in the bell, recover missed events, and open the exact inbox item', async ({
    page,
    browser
}, info) => {
    test.setTimeout(85000);
    await signIn(page, 'NoticeBrowser');
    const profile = (await (await page.request.get('/api/me/profile')).json()).profile;
    await page.goto('/en/app');
    const guest = await browser.newContext();
    try {
        const first = await guest.request.post('/api/messages/' + profile.publicLinkId, {
            headers: { 'X-Roastruth-Request': '1' },
            data: { content: 'First local notification message' }
        });
        expect(first.status()).toBe(201);
        const bell = page.locator('.notification-menu');
        await bell.locator('summary').click();
        await expect(bell.getByRole('link', { name: /New anonymous message/ })).toBeVisible();
        await capture(page, info.outputPath('notification-popover-desktop.png'));
        await page.context().setOffline(true);
        const second = await guest.request.post('/api/messages/' + profile.publicLinkId, {
            headers: { 'X-Roastruth-Request': '1' },
            data: { content: 'Second local notification message' }
        });
        expect(second.status()).toBe(201);
        await page.context().setOffline(false);
        await expect(bell.getByRole('link', { name: /New anonymous message/ })).toHaveCount(2, {
            timeout: 20000
        });
        // Phones open the same panel; choosing a notification opens it.
        await page.setViewportSize({ width: 390, height: 844 });
        const panel = bell.locator('.notification-popover');
        if (!(await panel.isVisible())) await bell.locator('summary').click();
        await expect(panel).toBeVisible();
        await capture(page, info.outputPath('notification-popover-mobile.png'));
        await panel
            .getByRole('link', { name: /New anonymous message/ })
            .first()
            .click();
        await expect(panel).toBeHidden();
        await expect(page.getByText('Second local notification message')).toBeVisible();
        await expect(page.getByText('First local notification message')).toHaveCount(0);
        await page.goto('/ar/app/settings#notifications');
        await expect(page.locator('#notifications').getByText('إعدادات الإشعارات')).toBeVisible();
        await page.locator('#notifications').screenshot({
            path: info.outputPath('notification-preferences-mobile-rtl.png'),
            animations: 'disabled'
        });
    } finally {
        await guest.close();
    }
});

async function signIn(page: Page, username: string) {
    const password = 'Browser fixture long test password 7!';
    const result = await page.request.post('/api/auth/register', {
        headers,
        data: {
            username,
            email: username.toLowerCase() + '@example.test',
            password,
            confirmPassword: password
        }
    });
    expect(result.status()).toBe(201);
    expect((await page.request.post('/api/auth/login', { headers, data: { username, password } })).ok()).toBe(
        true
    );
}

async function capture(page: Page, path: string) {
    await page.screenshot({ path, animations: 'disabled' });
}
