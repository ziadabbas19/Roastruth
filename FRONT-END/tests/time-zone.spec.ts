import { expect, test, type Page } from '@playwright/test';
import { formatDateTime } from '../src/lib/date-time';

const headers = { 'X-Roastruth-Request': '1' };
const cairo = 'Africa/Cairo';
const utcInstant = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/;

// Egypt is UTC+2 in winter and UTC+3 in summer; 2026 summer time starts at 00:00 on 24 April.
const winter = '2026-01-15T06:00:00.000Z';
const summer = '2026-07-15T05:00:00.000Z';

test.describe('date and time formatting', () => {
    test('shows Cairo winter time as UTC+2', () => {
        expect(formatDateTime(winter, 'en', cairo)).toBe('Jan 15, 2026, 8:00 AM');
        expect(formatDateTime(winter, 'ar', cairo)).toBe('15\u200f/01\u200f/2026، 8:00 ص');
    });

    test('shows Cairo summer time as UTC+3', () => {
        expect(formatDateTime(summer, 'en', cairo)).toBe('Jul 15, 2026, 8:00 AM');
        expect(formatDateTime(summer, 'ar', cairo)).toBe('15\u200f/07\u200f/2026، 8:00 ص');
    });

    test('follows the Cairo daylight saving switch', () => {
        expect(formatDateTime('2026-04-23T21:59:00.000Z', 'en', cairo)).toBe('Apr 23, 2026, 11:59 PM');
        expect(formatDateTime('2026-04-23T22:00:00.000Z', 'en', cairo)).toBe('Apr 24, 2026, 1:00 AM');
    });

    test('uses the given zone, not a fixed offset, and ignores invalid input', () => {
        expect(formatDateTime(winter, 'en', 'UTC')).toBe('Jan 15, 2026, 6:00 AM');
        expect(formatDateTime(winter, 'en', 'America/New_York')).toBe('Jan 15, 2026, 1:00 AM');
        expect(formatDateTime('not a date', 'en', cairo)).toBe('');
    });
});

test.describe('pages in the Africa/Cairo time zone', () => {
    test.use({ timezoneId: cairo });

    test('notifications show real and stored times in local time without hydration errors', async ({
        page,
        browser
    }) => {
        test.setTimeout(85000);
        const errors = watchErrors(page);
        await signIn(page, 'CairoNotice');
        const profile = (await (await page.request.get('/api/me/profile')).json()).profile;
        const guest = await browser.newContext();
        try {
            const sent = await guest.request.post('/api/messages/' + profile.publicLinkId, {
                headers,
                data: { content: 'Cairo time zone message' }
            });
            expect(sent.status()).toBe(201);
        } finally {
            await guest.close();
        }
        const list = await (await page.request.get('/api/me/notifications')).json();
        const stored: string = list.items[0].createdAt;
        expect(stored).toMatch(utcInstant);

        await page.goto('/en/app/notifications');
        const main = page.locator('main');
        await expect(main.locator(`time[datetime="${stored}"]`)).toHaveText(
            formatDateTime(stored, 'en', cairo)
        );

        await page.route(
            (url) => url.pathname === '/api/me/notifications',
            (route) =>
                route.fulfill({
                    json: {
                        items: [winter, summer].map((createdAt, index) => ({
                            id: '00000000-0000-4000-8000-00000000000' + index,
                            category: 'message',
                            target: null,
                            readAt: createdAt,
                            createdAt
                        })),
                        next: null
                    }
                })
        );
        await page.reload();
        await expect(main.locator(`time[datetime="${winter}"]`)).toHaveText('Jan 15, 2026, 8:00 AM');
        await expect(main.locator(`time[datetime="${summer}"]`)).toHaveText('Jul 15, 2026, 8:00 AM');
        expect(errors).toEqual([]);
    });

    test('server-rendered public answers show local time without hydration errors', async ({
        page,
        browser
    }) => {
        test.setTimeout(85000);
        await signIn(page, 'CairoPublic');
        const profile = (
            await (
                await page.request.patch('/api/me/profile', { headers, data: { profilePublic: true } })
            ).json()
        ).profile;
        const guest = await browser.newContext();
        try {
            const sent = await guest.request.post('/api/messages/' + profile.publicLinkId, {
                headers,
                data: { content: 'Cairo public question' }
            });
            expect(sent.status()).toBe(201);
        } finally {
            await guest.close();
        }
        const { messages } = await (await page.request.get('/api/me/messages?limit=50')).json();
        const message = messages.find(
            (item: { content: string }) => item.content === 'Cairo public question'
        );
        expect(message.createdAt).toMatch(utcInstant);
        const created = await page.request.post('/api/me/messages/' + message.id + '/reply', {
            headers,
            data: { content: 'Cairo public answer', visibility: 'public' }
        });
        expect(created.status()).toBe(201);
        const reply = (await created.json()).reply as { slug: string; publishedAt: string };
        expect(reply.publishedAt).toMatch(utcInstant);

        const html = await (await page.request.get('/en/r/' + reply.slug)).text();
        expect(html).toMatch(new RegExp(`<time dateTime="${reply.publishedAt}"></time>`, 'i'));

        const errors = watchErrors(page);
        await page.goto('/en/r/' + reply.slug);
        await expect(page.locator(`time[datetime="${reply.publishedAt}"]`).first()).toHaveText(
            formatDateTime(reply.publishedAt, 'en', cairo)
        );
        await page.goto('/ar/r/' + reply.slug);
        await expect(page.locator(`time[datetime="${reply.publishedAt}"]`).first()).toHaveText(
            formatDateTime(reply.publishedAt, 'ar', cairo)
        );
        expect(errors).toEqual([]);
    });
});

function watchErrors(page: Page) {
    const errors: string[] = [];
    const hydration = /hydrat|#418|#423|#425/i;
    page.on('console', (message) => {
        if (message.type() === 'error' && hydration.test(message.text())) errors.push(message.text());
    });
    page.on('pageerror', (error) => {
        if (hydration.test(error.message)) errors.push(error.message);
    });
    return errors;
}

async function signIn(page: Page, username: string) {
    const password = 'Cairo time zone fixture password 7!';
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
}
