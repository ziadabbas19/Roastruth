import { expect, test, type Page } from '@playwright/test';

// A real message link to open; sending is stubbed, so nothing reaches the inbox.
const handle = 'ChallengeTarget' + Date.now().toString(36).slice(-5);
test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4317' });
    const password = 'Challenge fixture password 7!';
    const registered = await context.request.post('/api/auth/register', {
        headers: { 'X-Roastruth-Request': '1' },
        data: {
            username: handle,
            email: handle.toLowerCase() + '@example.test',
            password,
            confirmPassword: password
        }
    });
    expect(registered.status()).toBe(201);
    await context.close();
});

/**
 * Stands in for Cloudflare's script: `outcome` decides whether the check passes after a delay,
 * needs an interaction first, or fails.
 */
async function stubTurnstile(page: Page, outcome: 'pass' | 'interact' | 'fail') {
    await page.route('**/api/auth/options', (route) =>
        route.fulfill({ json: { email: false, providers: [], captchaSiteKey: '1x00000000000000000000AA' } })
    );
    await page.route('https://challenges.cloudflare.com/turnstile/**', (route) =>
        route.fulfill({
            contentType: 'text/javascript',
            body: `window.turnstile = {
                render(element, options) {
                    window.challengeOptions = { appearance: options.appearance, action: options.action };
                    const outcome = ${JSON.stringify(outcome)};
                    setTimeout(() => {
                        if (outcome === 'fail') return options['error-callback']();
                        if (outcome === 'interact') {
                            options['before-interactive-callback']();
                            element.innerHTML = '<button type="button" id="human">I am human</button>';
                            element.querySelector('#human').onclick = () => {
                                options['after-interactive-callback']();
                                options.callback('token-interactive');
                            };
                            return;
                        }
                        options.callback('token-' + Date.now());
                    }, 900);
                    return 'widget';
                },
                remove() {},
                reset() {}
            };`
        })
    );
    const sent: (string | undefined)[] = [];
    await page.route('**/api/addresses/' + handle + '/messages', (route) => {
        sent.push(route.request().headers()['x-roastruth-challenge']);
        return route.fulfill({ status: 201, json: {} });
    });
    return sent;
}

test('anonymous senders never see the bot check unless it needs them', async ({ page }) => {
    const sent = await stubTurnstile(page, 'pass');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/' + handle);
    const widget = page.locator('.verification-widget');
    await expect(widget).toHaveAttribute('data-hidden', 'true');
    expect((await widget.boundingBox())?.height).toBe(0);
    await page.locator('#message').fill('Sent before the check finished');
    const send = page.locator('.send-panel button[type=submit]');
    await send.click();
    await expect(send).toHaveText(/Checking/);
    await expect(send).toBeDisabled();
    await expect(page.getByRole('status')).toContainText('Message sent');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatch(/^token-/);
    expect(
        await page.evaluate(() => (window as unknown as { challengeOptions: object }).challengeOptions)
    ).toEqual({ appearance: 'interaction-only', action: 'anonymous' });
});

test('the bot check appears only when it needs an interaction, then sends once', async ({ page }) => {
    const sent = await stubTurnstile(page, 'interact');
    await page
        .context()
        .addCookies([{ name: 'roastruth_locale', value: 'ar', url: 'http://127.0.0.1:4317' }]);
    await page.goto('/' + handle);
    await page.locator('#message').fill('رسالة بعد التحقق');
    await page.locator('.send-panel button[type=submit]').click();
    const widget = page.locator('.verification-widget');
    await expect(widget).toHaveAttribute('data-hidden', 'false');
    await widget.getByRole('button', { name: 'I am human' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    expect(sent).toEqual(['token-interactive']);
});

test('a failed bot check offers a retry and leaves the send button usable', async ({ page }) => {
    const sent = await stubTurnstile(page, 'fail');
    await page.goto('/' + handle);
    await page.locator('#message').fill('This check fails');
    const send = page.locator('.send-panel button[type=submit]');
    await send.click();
    await expect(page.locator('.send-panel [role=alert]')).toContainText(
        'The security challenge didn’t load or expired.'
    );
    await expect(page.getByRole('button', { name: 'Retry verification' })).toBeVisible();
    await expect(send).toHaveText(/Send message/);
    await expect(send).toBeEnabled();
    expect(sent).toHaveLength(0);
});

test('after sending, signed-out visitors may dismiss an invitation to make their own link', async ({
    page,
    context
}) => {
    await stubTurnstile(page, 'pass');
    await page.goto('/' + handle);
    await page.locator('#message').fill('First anonymous message');
    await page.locator('.send-panel button[type=submit]').click();
    const invite = page.locator('.sent-invite');
    await expect(invite).toBeVisible();
    // The sign-up link carries nothing about the message or the sender.
    await expect(invite.getByRole('link', { name: 'Create my link' })).toHaveAttribute(
        'href',
        '/en/register'
    );
    await invite.getByRole('button', { name: 'Dismiss' }).click();
    await expect(invite).toHaveCount(0);
    await page.getByRole('button', { name: 'Write another message' }).click();
    await expect(page.locator('#message')).toHaveValue('');

    // Signed-in visitors only see the confirmation.
    await context.addCookies([{ name: 'rt_refresh', value: 'present', url: page.url() }]);
    await page.reload();
    await page.locator('#message').fill('Second anonymous message');
    await page.locator('.send-panel button[type=submit]').click();
    await expect(page.locator('.sent-confirmation')).toBeVisible();
    await expect(invite).toHaveCount(0);
});
