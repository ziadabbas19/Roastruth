import { expect, test } from '@playwright/test';

const headers = { 'X-Roastruth-Request': '1' };

test('public link pages keep the language the visitor browses in', async ({ browser, request }) => {
    const username = 'Locale' + Date.now().toString(36);
    const password = 'Browser fixture long test password 7!';
    const data = {
        username,
        email: username.toLowerCase() + '@example.test',
        password,
        confirmPassword: password
    };
    expect((await request.post('/api/auth/register', { headers, data })).status()).toBe(201);

    // Browsing /ar saves Arabic for short links, even with an English-only browser.
    const english = await browser.newContext({ locale: 'en-US' });
    const page = await english.newPage();
    await page.goto('/en/' + username);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await page.goto('/ar/explore');
    await page.goto('/' + username);
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await page.goto('/en');
    await page.goto('/' + username);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await english.close();

    // Without a saved choice, Arabic anywhere in the browser's languages wins.
    const bilingual = await browser.newContext();
    const visitor = await bilingual.newPage();
    // The runner's default locale would replace an Accept-Language set on the context.
    await visitor.route('**/*', (route) =>
        route.continue({
            headers: { ...route.request().headers(), 'accept-language': 'en-US,en;q=0.9,ar;q=0.8' }
        })
    );
    await visitor.goto('/' + username);
    await expect(visitor.locator('html')).toHaveAttribute('lang', 'ar');
    await bilingual.close();
});
