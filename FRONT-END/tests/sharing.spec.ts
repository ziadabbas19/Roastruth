import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { xCaption } from '../src/features/share/share-data';

const headers = { 'X-Roastruth-Request': '1' };
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function signIn(page: Page, username: string) {
    const password = 'Local sharing fixture password';
    const signup = await page.request.post('/api/auth/register', {
        headers,
        data: { username, email: username.toLowerCase() + '@example.test', password }
    });
    expect(signup.status()).toBe(202);
    const signin = await page.request.post('/api/auth/login', {
        headers,
        data: { username, password }
    });
    expect(signin.ok()).toBe(true);
}

function expectPng(bytes: Buffer, width: number, height: number) {
    expect(bytes.subarray(0, 8)).toEqual(pngSignature);
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([width, height]);
    expect(bytes.length).toBeGreaterThan(3000);
}

async function downloadPng(page: Page, dialog: Locator, name = 'Download PNG') {
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        dialog.getByRole('link', { name, exact: true }).click()
    ]);
    return readFile((await download.path())!);
}

async function installShareMock(page: Page) {
    await page.addInitScript(() => {
        window.shareTest = { mode: 'unsupported', copied: '', capability: false };
        Object.defineProperty(navigator, 'canShare', {
            configurable: true,
            value: (data: ShareData) => {
                window.shareTest.capability = data.files?.[0] instanceof File;
                return window.shareTest.capability && window.shareTest.mode !== 'unsupported';
            }
        });
        Object.defineProperty(navigator, 'share', {
            configurable: true,
            value: async (data: ShareData) => {
                if (window.shareTest.mode === 'cancel') throw new DOMException('Canceled', 'AbortError');
                if (window.shareTest.mode === 'error') throw new DOMException('Failed', 'NotAllowedError');
                const file = data.files?.[0];
                if (!file) throw new Error('Expected an actual file');
                const bytes = new DataView(await file.arrayBuffer());
                window.shareTest.sent = {
                    type: file.type,
                    width: bytes.getUint32(16),
                    height: bytes.getUint32(20),
                    text: data.text
                };
            }
        });
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: {
                async writeText(value: string) {
                    if (window.shareTest.clipboardUnavailable) throw new Error('Clipboard unavailable');
                    window.shareTest.copied = value;
                }
            }
        });
    });
}

async function xComposer(dialog: Locator, caption: string, url: string) {
    const link = dialog.getByRole('link', { name: 'Open X composer' });
    await expect(link).toBeVisible();
    const intent = new URL((await link.getAttribute('href'))!);
    expect(intent.origin + intent.pathname).toBe('https://x.com/intent/tweet');
    expect(intent.searchParams.get('text')).toBe(caption);
    expect(intent.searchParams.get('url')).toBe(url);
    expect(Array.from(intent.searchParams.keys())).toEqual(['text', 'url']);
}

test('personal Story export and saved-template crawler preview work without an external service', async ({
    page,
    browser,
    baseURL
}, info) => {
    test.setTimeout(85000);
    await installShareMock(page);
    await signIn(page, 'SocialFixture');
    await page.goto('/en/app/share');
    const url = baseURL + '/SocialFixture';
    await page.getByRole('button', { name: 'Instagram Story' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share your anonymous message link' });
    await expect(dialog.getByRole('img', { name: 'Share card preview' })).toHaveAttribute('height', '1920');
    await dialog.getByRole('button', { name: 'Share image with device' }).click();
    await expect(dialog.getByRole('status')).toContainText('File sharing is unavailable');
    expect(await page.evaluate(() => window.shareTest.capability)).toBe(true);
    await dialog.getByRole('button', { name: 'Copy link for Instagram sticker' }).click();
    await expect.poll(() => page.evaluate(() => window.shareTest.copied)).toBe(url);
    await page.evaluate(() => {
        window.shareTest.clipboardUnavailable = true;
    });
    await dialog.getByRole('button', { name: 'Copy link for Instagram sticker' }).click();
    await expect(dialog.getByLabel('Select and copy this text')).toHaveValue(url);
    expectPng(await downloadPng(page, dialog), 1080, 1920);
    await page.evaluate(() => {
        window.shareTest.mode = 'supported';
    });
    await dialog.getByRole('button', { name: 'Share image with device' }).click();
    await expect
        .poll(() => page.evaluate(() => window.shareTest.sent))
        .toEqual({
            type: 'image/png',
            width: 1080,
            height: 1920
        });
    await page.screenshot({
        path: info.outputPath('personal-instagram-desktop.png'),
        animations: 'disabled'
    });

    const guest = await browser.newContext({ userAgent: 'Twitterbot/1.0' });
    try {
        const cardEndpoint = '/en/card/SocialFixture';
        const before = await (await guest.request.get(cardEndpoint)).body();
        await dialog.getByLabel('Template').selectOption('editorial');
        expectPng(await downloadPng(page, dialog), 1080, 1920);
        await dialog.getByRole('button', { name: 'Post on X' }).click();
        await expect(dialog.getByText('Save this design to use it in the link preview on X.')).toBeVisible();
        await expect(dialog.getByRole('link', { name: 'Open X composer' })).toHaveCount(0);
        await dialog.getByRole('button', { name: 'Save link design' }).click();
        const caption = 'Send me an anonymous message.';
        await xComposer(dialog, caption, url);
        const publicPage = await guest.newPage();
        const response = await publicPage.goto(url);
        expect(response?.status()).toBe(200);
        await expect(publicPage.locator('meta[name="twitter:card"]')).toHaveAttribute(
            'content',
            'summary_large_image'
        );
        const image = baseURL + cardEndpoint;
        for (const selector of ['meta[name="twitter:image"]', 'meta[property="og:image"]'])
            await expect(publicPage.locator(selector)).toHaveAttribute('content', image);
        await expect(publicPage.locator('link[rel="canonical"]')).toHaveAttribute('href', url);
        await expect(publicPage.locator('meta[name="twitter:image:alt"]')).toHaveAttribute(
            'content',
            caption
        );
        const thumb = await guest.request.get(image);
        expect(thumb.headers()['cache-control']).toContain('no-store');
        const bytes = await thumb.body();
        expectPng(bytes, 1200, 675);
        expect(bytes.equals(before)).toBe(false);
        expect((await downloadPng(page, dialog)).equals(bytes)).toBe(true);

        const device = dialog.getByRole('button', { name: 'Share image and caption with device' });
        await device.click();
        await expect
            .poll(() => page.evaluate(() => window.shareTest.sent))
            .toEqual({
                type: 'image/png',
                width: 1200,
                height: 675,
                text: caption + '\n' + url
            });
        await page.evaluate(() => {
            window.shareTest.mode = 'cancel';
        });
        await device.click();
        await expect(dialog.getByRole('status')).toContainText('Device sharing was canceled');
        await page.evaluate(() => {
            window.shareTest.mode = 'error';
        });
        await device.click();
        await expect(dialog.getByRole('status')).toContainText('Download the PNG');
        await page.evaluate(() => {
            window.shareTest.mode = 'unsupported';
        });
        await device.click();
        await expect(dialog.getByRole('status')).toContainText('File sharing is unavailable');
        await page.screenshot({ path: info.outputPath('personal-x-desktop.png'), animations: 'disabled' });

        const rotated = await page.request.post('/api/me/profile/regenerate-link', { headers });
        expect(rotated.ok()).toBe(true);
        expect((await guest.request.get(image)).status()).toBe(404);
    } finally {
        await guest.close();
    }
});

test('Studio and structured replies use the published template and exact public reply URL', async ({
    page,
    browser,
    baseURL
}, info) => {
    test.setTimeout(100000);
    await installShareMock(page);
    await signIn(page, 'StructuredSocial');
    expect(
        (await page.request.patch('/api/me/profile', { headers, data: { profilePublic: true } })).ok()
    ).toBe(true);
    await page.goto('/en/app/studio');
    await page.getByRole('button', { name: 'Instagram Story' }).click();
    const draft = page.getByRole('dialog', { name: 'Share Studio template' });
    expectPng(await downloadPng(page, draft), 1080, 1920);
    await draft.getByRole('button', { name: 'Post on X' }).click();
    await expect(draft.getByText('Publish the question in Studio to get a link for X.')).toBeVisible();
    await draft.getByRole('button', { name: 'Close' }).click();

    const question = { en: 'What surprised you most? #Studio & friends', ar: 'إيه أكتر حاجة فاجأتك؟' };
    const created = await page.request.post('/api/studio/links', {
        headers,
        data: { kind: 'custom', question, design: { layout: 'midnight', color: '#1c171d', align: 'center' } }
    });
    expect(created.status()).toBe(201);
    const { path } = await created.json();
    const questionPath = '/StructuredSocial/' + path;
    const questionUrl = baseURL + questionPath;
    const guest = await browser.newContext({ userAgent: 'Twitterbot/1.0' });
    try {
        const visitor = await guest.newPage();
        await visitor.goto(questionUrl);
        await expect(visitor.locator('meta[name="twitter:card"]')).toHaveAttribute(
            'content',
            'summary_large_image'
        );
        await expect(visitor.locator('meta[name="twitter:title"]')).toHaveAttribute('content', question.en);
        await expect(visitor.locator('meta[name="twitter:image:alt"]')).toHaveAttribute(
            'content',
            question.en
        );
        await expect(visitor.locator('meta[property="og:url"]')).toHaveAttribute('content', questionUrl);
        const cloudImage = baseURL + '/en/card' + questionPath;
        await expect(visitor.locator('meta[name="twitter:image"]')).toHaveAttribute('content', cloudImage);
        const twitterImage = await guest.request.get(cloudImage);
        expect(twitterImage.status()).toBe(200);
        expect(twitterImage.headers()['cache-control']).toContain('no-store');
        expectPng(await twitterImage.body(), 1200, 675);
        await visitor.getByRole('button', { name: 'Post on X' }).click();
        const publishedQuestion = visitor.getByRole('dialog', { name: 'Share published question' });
        await xComposer(publishedQuestion, question.en, questionUrl);
        await publishedQuestion.getByRole('button', { name: 'Close' }).click();
        const incoming = 'This structured response starts in the inbox.';
        await visitor.getByLabel('Your answer').fill(incoming);
        await visitor.getByRole('button', { name: 'Send answer' }).click();
        await expect(visitor.getByText('Your answer was received.')).toBeVisible();
        await page.reload();
        await page.getByRole('button', { name: 'Share card' }).click();
        await page.getByRole('button', { name: 'Instagram Story' }).click();
        const studioShare = page.getByRole('dialog', { name: 'Share published question' });
        expectPng(await downloadPng(page, studioShare), 1080, 1920);
        await page.screenshot({
            path: info.outputPath('studio-question-desktop.png'),
            animations: 'disabled'
        });
        await studioShare.getByRole('button', { name: 'Close' }).click();

        await page.goto('/en/app/inbox');
        const card = page.getByRole('article').filter({ hasText: incoming });
        await card.getByRole('button', { name: 'Reply', exact: true }).click();
        const answer = 'It changed how I listen. #QandA & what comes next?';
        await page.getByRole('dialog').getByRole('textbox', { name: 'Reply', exact: true }).fill(answer);
        await page.getByRole('button', { name: 'Save and share' }).click();
        const share = page.getByRole('dialog', { name: 'Share a reply' });
        await share.getByRole('button', { name: 'Post on X' }).click();
        await expect(share.getByRole('link', { name: 'Open X composer' })).toHaveCount(0);
        const messages = await (await page.request.get('/api/me/messages')).json();
        const item = messages.messages.find((message: { content: string }) => message.content === incoming);
        expect(item.reply.publicReplyId).toBe(null);
        expect((await guest.request.get('/en/reply/' + item.id + '/image')).status()).toBe(404);
        await share.getByRole('button', { name: 'Publish to get a link' }).click();
        const confirmation = page.getByRole('dialog', { name: 'Publish on my profile' });
        await confirmation.getByRole('button', { name: 'Cancel' }).click();
        await expect(share.getByRole('link', { name: 'Open X composer' })).toHaveCount(0);
        await share.getByRole('button', { name: 'Publish to get a link' }).click();
        await confirmation.getByRole('button', { name: 'Publish on my profile' }).click();
        const intent = share.getByRole('link', { name: 'Open X composer' });
        await expect(intent).toBeVisible();
        const replyUrl = new URL((await intent.getAttribute('href'))!).searchParams.get('url')!;
        expect(new URL(replyUrl).pathname).toMatch(/^\/en\/reply\/[0-9a-f-]{36}$/);
        await xComposer(share, answer, replyUrl);
        await share.getByLabel('Include the original question').check();
        await xComposer(share, answer + '\n\n' + question.en, replyUrl);
        await page.evaluate(() => {
            window.shareTest.mode = 'supported';
        });
        await share.getByRole('button', { name: 'Share image and caption with device' }).click();
        await expect
            .poll(() => page.evaluate(() => window.shareTest.sent))
            .toEqual({
                type: 'image/png',
                width: 1080,
                height: 1080,
                text: answer + '\n\n' + question.en + '\n' + replyUrl
            });
        await visitor.goto(replyUrl);
        await expect(visitor.locator('meta[name="twitter:description"]')).toHaveAttribute('content', answer);
        await expect(visitor.locator('meta[name="twitter:image"]')).toHaveAttribute(
            'content',
            replyUrl + '/image'
        );
        const replyImage = await guest.request.get(replyUrl + '/image');
        expect(replyImage.headers()['cache-control']).toContain('no-store');
        expectPng(await replyImage.body(), 1200, 630);
        await share.getByRole('button', { name: 'Close' }).click();

        const arabic = 'بصراحة كنت متوقع الموضوع يبقى أسهل، بس التفاصيل دي فرقت معايا جدًا. '
            .repeat(24)
            .trim();
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto('/ar/app/inbox');
        await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
        const arCard = page.getByRole('article').filter({ hasText: incoming });
        await arCard.getByRole('button', { name: 'تعديل الرد' }).click();
        const editor = page.getByRole('dialog');
        await editor.getByRole('textbox', { name: 'الرد', exact: true }).fill(arabic);
        await editor.getByRole('button', { name: 'انشر وشارك' }).click();
        const rtlShare = page.getByRole('dialog', { name: 'مشاركة رد' });
        await rtlShare.getByRole('button', { name: 'ستوري إنستجرام' }).click();
        await expect(rtlShare.getByRole('img').first()).toHaveAttribute('height', '1920');
        const box = await rtlShare.boundingBox();
        expect(Math.round(box!.y + box!.height)).toBe(844);
        expect(await rtlShare.evaluate((dialog) => dialog.scrollWidth === dialog.clientWidth)).toBe(true);
        await page.screenshot({
            path: info.outputPath('reply-instagram-mobile-rtl.png'),
            animations: 'disabled'
        });
        expectPng(await downloadPng(page, rtlShare, 'تنزيل PNG'), 1080, 1920);
        await rtlShare.getByRole('button', { name: 'انشر على X' }).click();
        const arIntent = rtlShare.getByRole('link', { name: 'افتح كتابة بوست على X' });
        const post = new URL((await arIntent.getAttribute('href'))!).searchParams;
        expect(post.get('text')).toBe(xCaption(arabic));
        expect(post.get('text')).toMatch(/…$/);
        expect(post.get('url')).toBe(replyUrl.replace('/en/reply/', '/ar/reply/'));
        await rtlShare.getByRole('button', { name: 'إغلاق', exact: true }).click();

        expect(
            (
                await page.request.patch('/api/me/messages/' + item.id + '/reply', {
                    headers,
                    data: { visibility: 'private' }
                })
            ).ok()
        ).toBe(true);
        const revoked = await guest.request.get(replyUrl);
        expect(revoked.status()).toBe(404);
        expect(await revoked.text()).not.toContain('twitter:image');
        expect((await guest.request.get(replyUrl + '/image')).status()).toBe(404);
    } finally {
        await guest.close();
    }
});

test('X caption truncation preserves graphemes and keeps room for the canonical URL', () => {
    expect(xCaption('Text & punctuation? #مرحبا')).toBe('Text & punctuation? #مرحبا');
    expect(xCaption('x'.repeat(500))).toBe('x'.repeat(254) + '…');
    const family = '👩‍👩‍👧‍👧';
    const caption = xCaption(family.repeat(100));
    expect(caption.endsWith('…')).toBe(true);
    expect(
        caption
            .slice(0, -1)
            .split(family)
            .every((part) => part === '')
    ).toBe(true);
});

declare global {
    interface Window {
        shareTest: {
            mode: 'unsupported' | 'supported' | 'cancel' | 'error';
            copied: string;
            clipboardUnavailable?: boolean;
            capability: boolean;
            sent?: { type: string; width: number; height: number; text?: string };
        };
    }
}
