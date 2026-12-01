import { test, expect, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { io, type Socket } from 'socket.io-client';
const artifacts = resolve('../.dev-notes/v2-verification/screenshots');
const headers = { 'X-Roastruth-Request': '1' };
test.use({ trace: 'off' });
async function shot(page: Page, name: string, mask = false) {
    await mkdir(artifacts, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({
        path: resolve(artifacts, name + '.png'),
        animations: 'disabled',
        maskColor: '#746661',
        mask: mask ? [page.locator('.copy-link-url')] : []
    });
}
test('approved hero in all themes, mobile widths and Egyptian RTL', async ({ page }) => {
    await page.goto('/en');
    await expect(page.locator('.pack')).toHaveCount(10);
    for (const width of [1440, 768, 430, 390, 360, 320]) {
        await page.setViewportSize({ width, height: width > 800 ? 900 : 844 });
        for (const mode of width === 1440
            ? ['light', 'dark', 'black', 'system']
            : width === 390
              ? ['light', 'dark']
              : ['light']) {
            await page.evaluate((m) => localStorage.setItem('theme', m), mode);
            await page.reload();
            await expect(page.locator('.hero-art image[href="/brand-symbol-cream.svg"]')).toHaveAttribute(
                'href',
                '/brand-symbol-cream.svg'
            );
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
                width
            );
            if (width === 1440 || width === 390)
                await shot(page, 'home-' + (width === 1440 ? 'desktop' : 'mobile') + '-' + mode);
        }
    }
    await page.goto('/ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await shot(page, 'home-ar-320');
});
test('Studio, public answers, realtime rooms, Duo reveal and revocation through the same origin', async ({
    page,
    browser,
    baseURL
}) => {
    test.setTimeout(120000);
    const name = 'StudioMember';
    await page.request.post('/api/auth/register', {
        headers,
        data: {
            username: name,
            email: 'studio@example.test',
            password: 'Local test account password 7!',
            confirmPassword: 'Local test account password 7!'
        }
    });
    expect(
        (
            await page.request.post('/api/auth/login', {
                headers,
                data: { username: name, password: 'Local test account password 7!' }
            })
        ).status()
    ).toBe(200);
    const guest = await browser.newContext({ baseURL }),
        visitor = await guest.newPage();
    let live: Socket | undefined, poll: Socket | undefined, unauthorized: Socket | undefined;
    try {
        await page.goto('/en/app/explore');
        await expect(page.locator('.question-entry')).toHaveCount(12);
        await shot(page, 'explore');
        await page.goto('/en/app/studio?question=ethics-001-choice');
        await expect(page.getByAltText('Share card preview')).toBeVisible();
        await shot(page, 'studio-desktop');
        await page.setViewportSize({ width: 390, height: 844 });
        await shot(page, 'studio-mobile');
        await page.getByRole('button', { name: 'Publish & Get Link', exact: true }).click();
        const shared = page.locator('.share-tools .copy-link-url');
        await expect(shared).toBeVisible();
        const target = new URL((await shared.getAttribute('href'))!).pathname;
        await visitor.goto(target);
        await expect(visitor.getByRole('radio')).toHaveCount(3);
        await visitor.getByRole('radio').last().check();
        await visitor.getByLabel('Your answer', { exact: true }).fill('A personal answer');
        await shot(visitor, 'public-question');
        await visitor.locator('.public-header').getByRole('link', { name: 'العربية' }).click();
        await expect(visitor.locator('html')).toHaveAttribute('dir', 'rtl');
        await expect(visitor.getByRole('radio').last()).toBeChecked();
        await expect(visitor.locator('textarea')).toHaveValue('A personal answer');
        await shot(visitor, 'question-ar');
        const imagePath = (await visitor.locator('meta[property="og:image"]').getAttribute('content'))!;
        const png = await visitor.request.get(imagePath);
        expect(png.status()).toBe(200);
        const pngBytes = await png.body();
        expect(pngBytes.readUInt32BE(16)).toBe(1200);
        await writeFile(resolve(artifacts, 'question-card-ar.png'), pngBytes);
        const cookies = (await page.context().cookies()).map((c) => c.name + '=' + c.value).join('; ');
        const connection = (transport: 'websocket' | 'polling', cookie: string, origin = baseURL!) =>
            io(baseURL!, {
                path: '/api/realtime',
                addTrailingSlash: false,
                transports: [transport],
                upgrade: false,
                forceNew: true,
                reconnection: false,
                timeout: 5000,
                extraHeaders: { Cookie: cookie, Origin: origin }
            });
        unauthorized = connection('websocket', cookies, 'https://untrusted.example');
        await new Promise<void>((ok, fail) => {
            unauthorized!.once('connect_error', () => ok());
            unauthorized!.once('connect', () => fail(new Error('Unexpected origin accepted')));
        });
        live = connection('websocket', cookies);
        await new Promise<void>((ok, fail) => {
            live!.once('connect', ok);
            live!.once('connect_error', fail);
        });
        poll = connection('polling', cookies);
        await new Promise<void>((ok, fail) => {
            poll!.once('connect', ok);
            poll!.once('connect_error', fail);
        });
        const notice = new Promise((resolve) => live!.once('inbox.changed', resolve));
        await page.setViewportSize({ width: 1280, height: 850 });
        await page.goto('/en/app/inbox');
        await expect(page.getByRole('heading', { name: 'Inbox', exact: true })).toBeVisible();
        await visitor.locator('.answer-form button').click();
        await expect(visitor.getByRole('status').filter({ hasText: 'إجابتك وصلت' })).toBeVisible();
        expect(await notice).toEqual({ kind: 'response' });
        await expect(page.getByText('A personal answer', { exact: true })).toBeVisible();
        await shot(page, 'inbox');
        const messageEvent = new Promise((resolve) => poll!.once('inbox.changed', resolve));
        const endpoint =
            '/api/messages/' +
            (await (await page.request.get('/api/me/profile')).json()).profile.publicLinkId;
        expect(
            (
                await visitor.request.post(endpoint, {
                    headers,
                    data: { content: 'Anonymous delivery check' }
                })
            ).status()
        ).toBe(201);
        expect(await messageEvent).toEqual({ kind: 'message' });
        await expect(page.getByText('Anonymous delivery check', { exact: true })).toBeVisible();
        const current = (await (await page.request.get('/api/me/profile')).json()).profile;
        await page.request.patch('/api/me/profile', { headers, data: { profilePublic: true } });
        await visitor.goto('/en/profile/' + current.publicLinkId);
        await expect(visitor.locator('.social-identity')).toBeVisible();
        await shot(visitor, 'public-profile');
        await page.goto('/en/app/duo');
        await expect(page.getByRole('button', { name: 'Create session' })).toBeVisible();
        await shot(page, 'duo-create');
        await page.getByRole('button', { name: 'Create session' }).click();
        await expect(page.locator('.copy-link-url')).toBeVisible();
        await shot(page, 'duo-wait', true);
        const invitation = (await page.locator('.copy-link-url').getAttribute('href'))!;
        await visitor.goto(invitation);
        await visitor.getByRole('button', { name: /guest|ضيف/ }).click();
        await expect(page.getByRole('radio').first()).toBeVisible();
        await expect(page.getByText('Partner online')).toBeVisible();
        await shot(page, 'duo-answer');
        await page.getByRole('radio').first().check();
        await page.getByRole('button', { name: 'Send answer', exact: true }).click();
        await expect(page.getByText('Answer saved.', { exact: false })).toBeVisible();
        const session = new URL(page.url()).searchParams.get('session')!;
        const unrevealed = await (await visitor.request.get('/api/duo/' + session)).json();
        expect(unrevealed.reveal).toBeUndefined();
        expect(unrevealed.own).toBeNull();
        await visitor.reload();
        await visitor.getByRole('radio').nth(1).check();
        await visitor.locator('.answer-form button').click();
        await expect(page.getByRole('heading', { name: 'Both answers' })).toBeVisible();
        await shot(page, 'duo-reveal');
        const guestCookie = (await guest.cookies()).map((c) => c.name + '=' + c.value).join('; ');
        const guestRoom = connection('polling', guestCookie);
        try {
            await new Promise<void>((ok, fail) => {
                guestRoom.once('connect', ok);
                guestRoom.once('connect_error', fail);
            });
            const invisible = (
                await (await page.request.post('/api/duo', { headers, data: { rounds: 5 } })).json()
            ).id;
            expect(await guestRoom.timeout(3000).emitWithAck('duo.watch', invisible)).toEqual({ ok: false });
            expect((await visitor.request.get('/api/duo/' + invisible)).status()).toBe(404);
        } finally {
            guestRoom.disconnect();
        }
        await page.getByLabel('Private comment').fill('Discuss this choice');
        await page.getByRole('button', { name: 'Send comment' }).click();
        await expect(visitor.getByText('Discuss this choice', { exact: false })).toBeVisible();
        await guest.setOffline(true);
        await expect(
            visitor.getByRole('status').filter({ hasText: /Reconnecting|بنعيد الاتصال/ })
        ).toBeVisible({ timeout: 50000 });

        await page.getByRole('button', { name: 'Next round' }).click();
        await expect(page.getByText(/Round 2 \/ 5/)).toBeVisible();
        await guest.setOffline(false);
        await expect(visitor.getByRole('radio').first()).toBeVisible({ timeout: 15000 });
        await expect(visitor.getByText(/(?:Round|جولة) 2 \/ 5/)).toBeVisible();
        await expect(page.getByText('Partner online')).toBeVisible();
        const links = await (await page.request.get('/api/studio/links')).json();
        expect((await page.request.delete('/api/studio/links/' + links[0].id, { headers })).status()).toBe(
            204
        );
        expect((await visitor.request.get(imagePath)).status()).toBe(404);
        expect((await visitor.request.get('/api/studio/p/' + target.slice(1))).status()).toBe(404);
    } finally {
        live?.disconnect();
        poll?.disconnect();
        unauthorized?.disconnect();
        await guest.close();
    }
});
