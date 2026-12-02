import { expect, test, type Browser, type Page } from '@playwright/test';
import { fitsEveryWidth, widths } from './layout';
import { visitSource } from '../src/features/visits/source';

const headers = { 'X-Roastruth-Request': '1' };
const origin = 'http://127.0.0.1:4317';
const cairo = 'Africa/Cairo';

test.use({ timezoneId: cairo });

test('the source comes from the referrer domain only', () => {
    const sources = {
        '': 'direct',
        'http://127.0.0.1:4317/en': 'direct',
        'https://l.instagram.com/?u=https://facebook.com': 'instagram',
        'android-app://com.whatsapp/': 'whatsapp',
        'https://wa.me/': 'whatsapp',
        'https://l.facebook.com/l.php': 'facebook',
        'https://t.co/abc': 'x',
        'https://x.com/': 'x',
        'https://web.telegram.org/': 'telegram',
        'https://netflix.com/': 'other',
        'https://example.com/?from=whatsapp.com': 'other'
    };
    for (const [referrer, source] of Object.entries(sources))
        expect(visitSource(referrer, '127.0.0.1'), referrer).toBe(source);
});

async function newOwner(page: Page) {
    const username = 'Visits' + Date.now().toString(36);
    const password = 'Visits browser fixture password 7!';
    const data = { username, email: username + '@example.test', password, confirmPassword: password };
    expect((await page.request.post('/api/auth/register', { headers, data })).status()).toBe(201);
    const updated = await page.request.patch('/api/me/profile', { headers, data: { profilePublic: true } });
    expect(updated.ok()).toBe(true);
    return username;
}

/** Opens a link in a page and waits until the page has reported the visit. */
async function open(page: Page, path: string, referer?: string) {
    const reported = page.waitForResponse((response) => response.url() === origin + '/api/visits');
    await page.goto(path, { referer });
    expect((await reported).status()).toBe(204);
}

async function visitor(browser: Browser, locale = 'en') {
    const context = await browser.newContext();
    await context.addCookies([{ name: 'roastruth_locale', value: locale, url: origin }]);
    return context.newPage();
}

test('real visits reach the home card and the Visits screen, and the owner’s own do not', async ({
    page,
    browser
}) => {
    test.setTimeout(90000);
    const username = await newOwner(page);
    const published = await page.request.post('/api/studio/links', {
        headers,
        data: { kind: 'custom', question: { en: 'Tea or coffee?' }, design: {} }
    });
    const { path } = await published.json();

    const guest = await visitor(browser);
    // A preview reads the page without running it.
    expect((await guest.request.get('/' + username)).ok()).toBe(true);
    await open(guest, '/' + username, 'https://l.instagram.com/');
    await open(guest, '/' + username);
    await open(guest, '/u/' + username, 'https://t.co/');
    await open(guest, '/' + username + '/' + path);
    await guest.context().close();
    await open(page, '/' + username);

    await page.goto('/en/app');
    const card = page.getByRole('link', { name: 'Visits today' });
    await expect(card.locator('.metric')).toHaveText('3');
    await card.click();
    await expect(page).toHaveURL(/\/en\/app\/visits$/);
    await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Today']);
    await expect(page.locator('.visits-total strong')).toHaveText('3');
    const rows = page.locator('.visits-day li');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText('Tea or coffee?');
    await expect(rows.nth(0)).toContainText('Question link');
    await expect(rows.nth(1)).toContainText('Profile link');
    await expect(rows.nth(1)).toContainText('X');
    await expect(rows.nth(2)).toContainText('Message link');
    await expect(rows.nth(2)).toContainText('Instagram');
    const time = rows.nth(2).locator('time');
    await expect(time).toHaveText(
        new Intl.DateTimeFormat('en', { timeStyle: 'short', timeZone: cairo }).format(
            new Date((await time.getAttribute('datetime'))!)
        )
    );
    await page.getByRole('link', { name: 'Back to home' }).click();
    await expect(page).toHaveURL(/\/en\/app$/);
    await page.locator('.account-menu summary').click();
    await page.locator('.account-popover').getByRole('link', { name: 'Visits' }).click();
    await expect(page).toHaveURL(/\/en\/app\/visits$/);
    await expect(page.locator('.mobile-nav a')).toHaveCount(5);
});

test('the home card and the Visits screen fit every width in both languages', async ({ page }) => {
    test.setTimeout(120000);
    await newOwner(page);
    const at = (days: number, hour: number) => {
        const date = new Date();
        date.setUTCHours(hour, 7, 0, 0);
        date.setUTCDate(date.getUTCDate() - days);
        return date.toISOString();
    };
    const question = {
        en: 'What is one thing you have always wanted to tell me but never found the right moment for?',
        ar: 'إيه الحاجة اللي نفسك تقولهالي من زمان ومش لاقي الوقت المناسب؟'
    };
    const items = [
        { kind: 'message', ending: null, question: null, source: 'whatsapp', visitedAt: at(0, 0) },
        { kind: 'question', ending: null, question, source: 'instagram', visitedAt: at(1, 18) },
        { kind: 'profile', ending: null, question: null, source: 'telegram', visitedAt: at(1, 12) },
        {
            kind: 'message',
            ending: 'the-longest-custom-ends',
            question: null,
            source: 'direct',
            visitedAt: at(4, 9)
        }
    ].map((item, index) => ({ ...item, id: 'visit-' + index }));
    await page.route(
        (url) => url.pathname.startsWith('/api/me/visits'),
        (route) => {
            const url = new URL(route.request().url());
            if (url.pathname.endsWith('/count')) return route.fulfill({ json: { count: 1284 } });
            return route.fulfill({
                json: url.searchParams.has('after')
                    ? { items: items.slice(2), next: null }
                    : { items: items.slice(0, 2), next: 'next' }
            });
        }
    );
    for (const locale of ['en', 'ar']) {
        const shots = async (name: string, shown: string) => {
            await fitsEveryWidth(page, `${name} ${locale}`);
            for (const width of widths) {
                await page.setViewportSize({ width, height: 780 });
                await page
                    .locator(shown)
                    .evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
                await page.screenshot({
                    path: test.info().outputPath(`${name}-${locale}-${width}.png`),
                    animations: 'disabled'
                });
            }
        };
        await page.goto(`/${locale}/app`);
        await expect(page.locator('.overview-stat .metric').nth(1)).toHaveText(/1.?284/);
        await shots('home', '.overview-grid');
        await page.goto(`/${locale}/app/visits`);
        await expect(page.locator('.visits-day li')).toHaveCount(2);
        await page
            .getByRole('button', { name: locale === 'ar' ? 'حمّل زيارات أكتر' : 'Load more visits' })
            .click();
        await expect(page.locator('.visits-day li')).toHaveCount(4);
        await expect(page.locator('.visits-day')).toHaveCount(3);
        await shots('visits', '.visits-heading');
    }
    await page.unrouteAll();
    await page.reload();
    await expect(page.getByRole('link', { name: 'شارك لينكك' }).last()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'لسه مفيش زيارات' })).toBeVisible();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.screenshot({ path: test.info().outputPath('visits-empty-ar-360.png') });
});
