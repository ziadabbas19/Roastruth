import { expect, test, type Page } from '@playwright/test';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cardStyles } from '../src/features/studio/styles';

const evidence = resolve('../.dev-notes/v2-refinement/screenshots');
const csrf = { 'X-Roastruth-Request': '1' };
test.use({ trace: 'off', screenshot: 'off', video: 'off', reducedMotion: 'reduce' });

async function theme(page: Page, mode: string) {
    await page.evaluate((value) => {
        localStorage.setItem('theme', value);
        window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: value }));
    }, mode);
    await expect(page.locator('html')).toHaveAttribute('data-theme', mode);
}

async function capture(page: Page, name: string, mask = false) {
    await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: 'instant' });
    });
    await page.screenshot({
        path: resolve(evidence, name + '.png'),
        animations: 'disabled',
        mask: mask ? [page.locator('.copy-link-url')] : [],
        maskColor: '#74635c'
    });
}

async function views(page: Page, name: string, mask = false) {
    for (const mode of ['light', 'dark']) {
        await theme(page, mode);
        for (const width of [1440, 390]) {
            await page.setViewportSize({ width, height: width === 390 ? 844 : 980 });
            await capture(page, name + '-' + (width === 390 ? 'mobile' : 'desktop') + '-' + mode, mask);
        }
    }
}

async function widths(page: Page, name: string, overflow: string[]) {
    for (const width of [320, 360, 390, 430, 768, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 980 });
        const measured = await page.evaluate(async () => {
            await document.fonts.ready;
            await new Promise<void>((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done()))
            );
            return document.documentElement.scrollWidth;
        });
        if (measured > width) overflow.push(name + ' at ' + width + 'px measures ' + measured + 'px');
    }
}

test('visual refinement across formats, themes, widths and Duo states', async ({
    page,
    browser,
    baseURL
}) => {
    test.setTimeout(180000);
    await mkdir(evidence, { recursive: true });
    const overflow: string[] = [];
    const guest = await browser.newContext({ baseURL });
    const visitor = await guest.newPage();
    try {
        await visitor.goto('/en');
        await expect(visitor.locator('.pack')).toHaveCount(10);
        await widths(visitor, 'Home', overflow);
        await views(visitor, 'home');
        await theme(visitor, 'black');
        await visitor.setViewportSize({ width: 1440, height: 980 });
        await capture(visitor, 'home-desktop-amoled');
        await visitor.goto('/ar');
        await expect(visitor.locator('html')).toHaveAttribute('dir', 'rtl');
        await visitor.setViewportSize({ width: 390, height: 844 });
        await capture(visitor, 'home-mobile-rtl-amoled');
        await visitor.emulateMedia({ colorScheme: 'dark' });
        await visitor.evaluate(() => {
            localStorage.setItem('theme', 'system');
            window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: 'system' }));
        });
        await expect(visitor.locator('html')).toHaveAttribute('data-theme', 'dark');
        await capture(visitor, 'home-mobile-rtl-system');

        await page.goto('/en/login');
        await widths(page, 'Authentication', overflow);
        await views(page, 'authentication');
        await page.goto('/en/register');
        await capture(page, 'registration-mobile-dark');
        const fixture = JSON.parse(await readFile('build/playwright/moderator.json', 'utf8'));
        const login = await page.request.post('/api/auth/login', { headers: csrf, data: fixture });
        expect(login.ok()).toBeTruthy();
        const account = (await (await page.request.get('/api/me/profile')).json()).profile;
        const handle = account.publicHandle;
        expect(
            (
                await page.request.patch('/api/me/profile', { headers: csrf, data: { profilePublic: true } })
            ).ok()
        ).toBeTruthy();

        await page.goto('/en/app/explore');
        await expect(page.locator('.question-entry')).toHaveCount(12);
        const recommended = await (await page.request.get('/api/library/questions?discover=true')).json();
        expect(
            new Set(recommended.questions.map((question: { scenarioId: string }) => question.scenarioId)).size
        ).toBe(12);
        expect(
            new Set(recommended.questions.map((question: { categoryId: string }) => question.categoryId)).size
        ).toBe(10);
        await widths(page, 'Explore', overflow);
        await views(page, 'explore');
        await page.getByText('View answer choices').first().click();
        await page.getByRole('button', { name: 'Explore related angles' }).first().click();
        await expect(page.getByText('Related angles', { exact: true })).toBeVisible();
        await expect(page.locator('.question-entry')).toHaveCount(5);
        await capture(page, 'explore-related-mobile-dark');

        await page.goto('/en/app/studio?question=ethics-001-choice');
        await expect(page.getByAltText('Share card preview')).toBeVisible();
        await widths(page, 'Studio', overflow);
        await views(page, 'studio');
        await page.getByRole('button', { name: 'Templates', exact: true }).click();
        await expect(page.getByRole('dialog', { name: 'Templates' })).toBeVisible();
        await capture(page, 'studio-templates-mobile-dark');
        await page.getByRole('button', { name: 'Editorial Cream', exact: true }).click();
        await page.getByRole('button', { name: 'Publish & Get Link', exact: true }).click();
        const publicLink = page.locator('.share-tools .copy-link-url');
        await expect(publicLink).toBeVisible();
        const questionPath = new URL((await publicLink.getAttribute('href'))!).pathname;
        // Short links keep the language the visitor browsed last, which was Arabic above.
        await visitor.goto('/en');
        await visitor.goto(questionPath);
        await expect(visitor.getByRole('radio')).toHaveCount(3);
        await widths(visitor, 'Public question', overflow);
        await views(visitor, 'public-question');
        await visitor.getByRole('radio').last().check();
        await visitor.getByLabel('Your answer').fill('This stays in the recipient inbox.');
        await visitor.getByRole('button', { name: 'Send answer' }).click();
        await expect(visitor.getByText('Your answer was received.')).toBeVisible();

        await page.goto('/en/app/inbox');
        await expect(page.getByText('This stays in the recipient inbox.')).toBeVisible();
        await widths(page, 'Inbox', overflow);
        await views(page, 'inbox');
        // The profile has its own link; the message link is the send-only page below.
        await visitor.goto('/en/profile/' + account.publicLinkId);
        await expect(visitor.locator('.social-identity')).toBeVisible();
        await widths(visitor, 'Public profile', overflow);
        await views(visitor, 'public-profile');
        await visitor.goto('/en/send/' + account.publicLinkId);
        await expect(visitor.locator('#message')).toBeVisible();
        await widths(visitor, 'Anonymous composer', overflow);
        await views(visitor, 'anonymous-composer');
        await page.goto('/en/app/settings');
        await expect(page.getByRole('heading', { name: 'Settings', exact: true })).toBeVisible();
        await widths(page, 'Settings', overflow);
        await views(page, 'settings');
        await page.goto('/ar/app/settings');
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        await capture(page, 'settings-mobile-rtl-dark');

        await page.goto('/en/app/duo');
        await expect(page.locator('.duo-pack-picker .pack')).toHaveCount(10);
        await widths(page, 'Duo setup', overflow);
        await views(page, 'duo-create');
        await page.getByRole('button', { name: 'Create session', exact: true }).click();
        // The invitation is a link with its own copy button.
        const invite = page.locator('.copy-link-url');
        await expect(invite).toBeVisible();
        await widths(page, 'Duo waiting', overflow);
        await views(page, 'duo-wait', true);
        await visitor.goto((await invite.getAttribute('href'))!).catch(() => {
            throw new Error('Local guest navigation failed');
        });
        await visitor.getByRole('button', { name: 'Join as guest' }).click();
        await expect(page.getByText('Partner online')).toBeVisible();
        await widths(page, 'Duo answering', overflow);
        await views(page, 'duo-answering');
        await page.getByRole('radio').first().check();
        await page.getByRole('button', { name: 'Send answer', exact: true }).click();
        await visitor.getByRole('radio').nth(1).check();
        await visitor.getByRole('button', { name: 'Send answer', exact: true }).click();
        await expect(page.getByRole('heading', { name: 'Both answers' })).toBeVisible();
        await page.getByLabel('Private comment').fill('Interesting, I had a different reason.');
        await page.getByRole('button', { name: 'Send comment' }).click();
        await expect(
            visitor.getByText('Interesting, I had a different reason.', { exact: false })
        ).toBeVisible();
        await widths(page, 'Duo reveal', overflow);
        await views(page, 'duo-reveal');
        await page.getByRole('button', { name: 'Next round' }).click();
        for (let round = 2; round <= 5; round++) {
            await expect(page.getByText(new RegExp('Round ' + round + ' / 5'))).toBeVisible();
            await page
                .getByRole('button', { name: 'Skip for both and discard this round’s answers' })
                .click();
        }
        await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
        await widths(page, 'Duo completion', overflow);
        await views(page, 'duo-complete');

        const capped = (value: string, length: number) =>
            Array.from(value.repeat(length)).slice(0, length).join('').trimEnd().padEnd(length, 'ـ');
        const question = {
            en: capped(
                'What would make you reconsider an important decision when the people you trust disagree? ',
                320
            ),
            ar: capped(
                'إيه اللي ممكن يخليك تفكر تاني في قرار مهم لما الناس اللي بتثق فيهم يختلفوا معاك؟ ',
                320
            )
        };
        const options = Array.from({ length: 5 }, (_, index) => ({
            en: capped(
                'Option ' + (index + 1) + ': hear the other person and ask what matters most to them. ',
                72
            ),
            ar: capped('الاختيار ' + (index + 1) + ': أسمع الطرف التاني وأسأله إيه الأهم بالنسبة له. ', 72)
        }));
        for (const [layout, style] of Object.entries(cardStyles)) {
            const create = await page.request.post('/api/studio/links', {
                headers: csrf,
                data: {
                    kind: 'custom',
                    question,
                    options,
                    other: true,
                    design: {
                        layout,
                        color: style.color,
                        font: style.font,
                        align: style.align,
                        size: 'large',
                        choices: true
                    }
                }
            });
            expect(create.status(), layout).toBe(201);
            const { path } = await create.json();
            for (const [lang, format, w, h] of [
                ['en', 'story', 1080, 1920],
                ['ar', 'square', 1080, 1080],
                ['ar', 'landscape', 1200, 675]
            ] as const) {
                const response = await page.request.get(
                    '/' + lang + '/card/' + handle + '/' + path + '?format=' + format
                );
                expect(response.status(), layout + ' ' + format).toBe(200);
                const png = await response.body();
                expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([w, h]);
                if (format === 'square' || layout === 'signature')
                    await writeFile(
                        resolve(evidence, 'card-' + layout + '-' + lang + '-' + format + '.png'),
                        png
                    );
            }
        }
        expect(overflow).toEqual([]);
    } finally {
        await guest.close();
    }
});
