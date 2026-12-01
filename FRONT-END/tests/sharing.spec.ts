import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFile, writeFile as writeFileAsync } from 'node:fs/promises';
import { xCaption } from '../src/features/share/share-data';
import { qaBlocks, qaFrames } from '../src/features/share/qa-layout';

const headers = { 'X-Roastruth-Request': '1' };
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

async function signIn(page: Page, username: string) {
    const password = 'Local sharing fixture password 7!';
    const signup = await page.request.post('/api/auth/register', {
        headers,
        data: {
            username,
            email: username.toLowerCase() + '@example.test',
            password,
            confirmPassword: password
        }
    });
    expect(signup.status()).toBe(201);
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
        const cardEndpoint = '/en/card/SocialFixture?format=social';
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
        expectPng(bytes, 1200, 630);
        expect(bytes.equals(before)).toBe(false);
        const landscape = await guest.request.get(baseURL + '/en/card/SocialFixture?format=landscape');
        expect((await downloadPng(page, dialog)).equals(await landscape.body())).toBe(true);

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

        // Changing the message link retires the old link's card as well.
        const changed = await page.request.patch('/api/me/profile/message-link', {
            headers,
            data: { ending: 'friends' }
        });
        expect(changed.ok()).toBe(true);
        expect((await guest.request.get(image)).status()).toBe(404);
        expect((await guest.request.get('/en/card/SocialFixture~friends?format=social')).status()).toBe(200);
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
    await page.getByRole('button', { name: 'Share image', exact: true }).click();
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
        const cloudImage = baseURL + '/en/card' + questionPath + '?format=social';
        await expect(visitor.locator('meta[name="twitter:image"]')).toHaveAttribute('content', cloudImage);
        const twitterImage = await guest.request.get(cloudImage);
        expect(twitterImage.status()).toBe(200);
        expect(twitterImage.headers()['cache-control']).toContain('no-store');
        expectPng(await twitterImage.body(), 1200, 630);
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
        expect(new URL(replyUrl).pathname).toMatch(/^\/en\/r\/[0-9a-f]{12}$/);
        // A written response is the question the reply answers; the post carries it and the link only.
        await xComposer(share, incoming, replyUrl);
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
                text: incoming + '\n' + replyUrl
            });
        await visitor.goto(replyUrl);
        await expect(visitor.locator('meta[name="twitter:title"]')).toHaveAttribute('content', incoming);
        await expect(visitor.locator('meta[property="og:title"]')).toHaveAttribute('content', incoming);
        await expect(visitor.locator('meta[name="twitter:description"]')).toHaveAttribute(
            'content',
            answer + ' — @StructuredSocial'
        );
        await expect(visitor.locator('meta[property="og:image:alt"]')).toHaveAttribute(
            'content',
            'Anonymous question for @StructuredSocial: ' + incoming
        );
        const imageUrl = await visitor.locator('meta[name="twitter:image"]').getAttribute('content');
        expect(imageUrl).toMatch(new RegExp('^' + replyUrl + '/image\\?v=[\\w-]{12}$'));
        const replyImage = await guest.request.get(imageUrl!);
        expect(replyImage.headers()['cache-control']).toBe('public, no-cache');
        expectPng(await replyImage.body(), 1200, 630);
        const etag = replyImage.headers()['etag'];
        const revalidated = await guest.request.get(imageUrl!, { headers: { 'If-None-Match': etag } });
        expect(revalidated.status()).toBe(304);
        expectPng(await (await guest.request.get(replyUrl + '/image?format=story')).body(), 1080, 1920);
        await expect(visitor.getByRole('link', { name: 'Download story image' })).toHaveAttribute(
            'href',
            new URL(replyUrl).pathname + '/image?format=story'
        );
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
        expect(post.get('text')).toBe(incoming);
        expect(post.get('url')).toBe(replyUrl.replace('/en/r/', '/ar/r/'));
        await rtlShare.getByRole('button', { name: 'إغلاق', exact: true }).click();
        await visitor.goto(replyUrl);
        expect(await visitor.locator('meta[name="twitter:image"]').getAttribute('content')).not.toBe(
            imageUrl
        );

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

test('Studio keeps all previews and mobile sharing controls inside their own rows', async ({
    page
}, info) => {
    test.setTimeout(80000);
    await signIn(page, 'CanvasFixture');
    await page.goto('/en/app/studio');
    const toolbar = page.getByLabel('Card format');
    const stage = page.locator('.studio-workspace .studio-stage');
    const preview = stage.getByRole('img');
    const actions = page.locator('.studio-workspace .social-share-destinations');
    for (const width of [320, 360, 375, 390, 412, 430, 768, 1280]) {
        await page.setViewportSize({ width, height: 844 });
        for (const [format, pixels] of [
            ['story', 1080 / 1920],
            ['square', 1],
            ['landscape', 1200 / 675]
        ] as const) {
            await toolbar.selectOption(format);
            await expect(preview).toHaveClass(new RegExp(format));
            await expect(preview).toHaveJSProperty('complete', true);
            const [img, canvas, controls, header] = await Promise.all([
                preview.boundingBox(),
                stage.boundingBox(),
                actions.boundingBox(),
                page.locator('.studio-canvas-header').boundingBox()
            ]);
            expect(img!.x).toBeGreaterThanOrEqual(canvas!.x);
            expect(img!.x + img!.width).toBeLessThanOrEqual(canvas!.x + canvas!.width);
            expect(img!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
            expect(img!.y + img!.height).toBeLessThanOrEqual(controls!.y + 1);
            expect(img!.width / img!.height).toBeCloseTo(pixels, 2);
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
                width
            );
        }
        if (width === 390) {
            await toolbar.selectOption('story');
            await expect(preview).toHaveClass(/story/);
            await page.screenshot({
                path: info.outputPath('studio-mobile-contained.png'),
                animations: 'disabled'
            });
        }
    }

    await page.setViewportSize({ width: 320, height: 420 });
    await page.getByRole('button', { name: 'Share image', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Share Studio template' });
    await expect(dialog.getByRole('img', { name: 'Share card preview' })).toHaveAttribute('height', '675');
    expect(
        await dialog.evaluate(
            (box) => box.scrollWidth <= box.clientWidth && box.scrollHeight > box.clientHeight
        )
    ).toBe(true);
    await dialog.getByRole('button', { name: 'Copy caption' }).scrollIntoViewIfNeeded();
    expect((await dialog.boundingBox())!.height).toBeLessThanOrEqual(420);
});

test('WhatsApp Web keeps the exact public caption and system sharing sends a PNG for WhatsApp and Snapchat', async ({
    page,
    baseURL
}) => {
    await installShareMock(page);
    await signIn(page, 'WhatsAppFixture');
    await page.goto('/en/app/share');
    await page.getByRole('button', { name: 'WhatsApp', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Share your anonymous message link' });
    const launch = dialog.getByRole('link', { name: 'Open WhatsApp Web' });
    const target = new URL((await launch.getAttribute('href'))!);
    const caption = 'Send me an anonymous message.\n' + baseURL + '/WhatsAppFixture';
    expect(target.origin).toBe('https://web.whatsapp.com');
    expect(target.searchParams.get('text')).toBe(caption);
    await page.evaluate(() => {
        window.shareTest.mode = 'supported';
    });
    await dialog.getByRole('button', { name: 'Share image and caption with device' }).click();
    await expect
        .poll(() => page.evaluate(() => window.shareTest.sent))
        .toMatchObject({ type: 'image/png', text: caption });
    await dialog.getByRole('button', { name: 'Snapchat', exact: true }).click();
    await dialog.getByRole('button', { name: 'Share image with device' }).click();
    await expect
        .poll(() => page.evaluate(() => window.shareTest.sent))
        .toEqual({ type: 'image/png', width: 1080, height: 1920 });
});

test('Studio publishes before sharing and exposes one clickable version with an unauthenticated 1200×630 preview', async ({
    page,
    browser,
    baseURL
}, info) => {
    await installShareMock(page);
    await signIn(page, 'StudioReleaseFixture');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app/studio');
    const linkSection = page.getByRole('region', { name: 'Your link' });
    await expect(linkSection.getByRole('button', { name: 'Publish & Get Link' })).toBeVisible();
    await page.locator('.studio-share-targets').getByRole('button', { name: 'Post on X' }).click();
    const confirmation = page.getByRole('dialog', { name: 'Publish & Get Link' });
    await confirmation.getByRole('button', { name: 'Publish & Get Link' }).click();
    const dialog = page.getByRole('dialog', { name: 'Share published question' });
    const expected = baseURL + '/StudioReleaseFixture/anonymous';
    await xComposer(dialog, 'Send me an anonymous message.', expected);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(linkSection.getByRole('status')).toHaveText('Published');
    await expect(linkSection.getByRole('link', { name: 'Open link' })).toHaveAttribute('href', expected);
    await linkSection.getByRole('button', { name: 'Copy link' }).click();
    await expect.poll(() => page.evaluate(() => window.shareTest.copied)).toBe(expected);
    await linkSection.getByRole('button', { name: 'QR code' }).click();
    await expect(linkSection.getByRole('img', { name: 'QR code' })).toBeVisible();
    await linkSection.getByRole('button', { name: 'QR code' }).click();
    await linkSection.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath('studio-your-link-mobile.png'), animations: 'disabled' });
    const guest = await browser.newContext({
        userAgent: 'Twitterbot/1.0',
        extraHTTPHeaders: { 'Accept-Language': 'ar' }
    });
    try {
        const response = await guest.request.get(expected);
        expect(response.status()).toBe(200);
        const head = (await response.text()).split('</head>')[0];
        expect(head).toContain('name="twitter:card" content="summary_large_image"');
        expect(head).toContain('property="og:url" content="' + expected + '"');
        expect(head).toContain('property="og:image:height" content="630"');
        expect(head).toContain('ابعتلي رسالة من غير اسم.');
        const png = await guest.request.get('/ar/card/StudioReleaseFixture/anonymous?format=social');
        expectPng(await png.body(), 1200, 630);
    } finally {
        await guest.close();
    }
});

test('shared Q&A layout keeps the question larger than the answer inside the safe area', () => {
    const wrap = (_kind: string, text: string, size: number, width: number) => {
        const lines: { value: string }[] = [];
        const perLine = Math.max(1, Math.floor(width / (size * 0.6)));
        for (let i = 0; i < text.length; i += perLine) lines.push({ value: text.slice(i, i + perLine) });
        return lines;
    };
    for (const [name, frame] of Object.entries(qaFrames)) {
        for (const [question, answer] of [
            ['Short?', 'Yes.'],
            ['What would you change? '.repeat(12), 'Peace. '.repeat(4)],
            ['Why?', 'Because it matters to me. '.repeat(60)],
            ['ليه؟ '.repeat(80), 'عشان كده. '.repeat(80)]
        ]) {
            const blocks = qaBlocks({
                frame,
                question,
                answer,
                top: frame.top + 80,
                bottom: frame.bottom,
                width: { question: frame.width - frame.margin * 2, answer: frame.width - frame.margin * 2 },
                chrome: 60,
                wrap
            });
            expect(blocks.question.size, name).toBeGreaterThan(blocks.answer.size);
            expect(blocks.question.y, name).toBeGreaterThanOrEqual(frame.top + 80);
            expect(blocks.answer.y + blocks.answer.height, name).toBeLessThanOrEqual(frame.bottom + 0.5);
        }
    }
    expect(qaFrames.social.height - qaFrames.social.bottom).toBe(90);
    expect(qaFrames.landscape.height - qaFrames.landscape.bottom).toBe(90);
});

test('Q&A sharing uses the answered question and renders every size within the shared rules', async ({
    page,
    browser,
    baseURL
}, info) => {
    test.setTimeout(180000);
    await installShareMock(page);
    await signIn(page, 'LayoutSocial');
    expect(
        (await page.request.patch('/api/me/profile', { headers, data: { profilePublic: true } })).ok()
    ).toBe(true);
    const prompt = { en: 'Coffee or tea? ☕', ar: 'قهوة ولا شاي؟ ☕' };
    const choice = await page.request.post('/api/studio/links', {
        headers,
        data: {
            kind: 'custom',
            question: prompt,
            options: [
                { en: 'Coffee', ar: 'قهوة' },
                { en: 'Tea', ar: 'شاي' }
            ],
            design: {}
        }
    });
    expect(choice.status(), await choice.text()).toBe(201);
    const preset = await page.request.post('/api/studio/links', {
        headers,
        data: { kind: 'preset', source: 'one', design: {} }
    });
    expect(preset.status()).toBe(201);
    const asked = "What's one thing you want to change about your life? 🌱";
    const guest = await browser.newContext({ userAgent: 'Twitterbot/1.0' });
    try {
        const visitor = await guest.newPage();
        await visitor.goto(baseURL + '/LayoutSocial/' + (await choice.json()).path);
        await visitor.getByLabel('Coffee').check();
        await visitor.getByRole('button', { name: 'Send answer' }).click();
        await expect(visitor.getByText('Your answer was received.')).toBeVisible();
        await visitor.goto(baseURL + '/LayoutSocial/' + (await preset.json()).path);
        await visitor.getByLabel('Your answer').fill(asked);
        await visitor.getByRole('button', { name: 'Send answer' }).click();
        await expect(visitor.getByText('Your answer was received.')).toBeVisible();

        const { messages } = await (await page.request.get('/api/me/messages')).json();
        const publish = async (content: string, answer: string) => {
            const id = messages.find((message: { content: string }) => message.content === content).id;
            const created = await page.request.post('/api/me/messages/' + id + '/reply', {
                headers,
                data: { content: answer, visibility: 'public' }
            });
            expect(created.status()).toBe(201);
            return baseURL + '/en/r/' + (await created.json()).reply.slug;
        };
        const coffeeUrl = await publish('Coffee', 'Always coffee, preferably before anyone talks to me.');
        const answer = 'بصراحة السلام النفسي والرضا، وده أهم من أي حاجة تانية 🙏 '.repeat(9).trim();
        const askedUrl = await publish(asked, answer);

        // Crawlers get the answered question: the prompt for a picked choice, the sender's text otherwise.
        for (const [url, title] of [
            [coffeeUrl, prompt.en],
            [askedUrl, asked],
            [askedUrl.replace('/en/r/', '/ar/r/'), asked]
        ]) {
            await visitor.goto(url);
            await expect(visitor.locator('meta[property="og:title"]')).toHaveAttribute('content', title);
            await expect(visitor.locator('meta[name="twitter:title"]')).toHaveAttribute('content', title);
            const image = await visitor.locator('meta[property="og:image"]').getAttribute('content');
            const png = await (await guest.request.get(image!)).body();
            expectPng(png, 1200, 630);
            await expectClearBand(visitor, png, 90);
            await writeFileAsync(
                info.outputPath(`server-${new URL(url).pathname.split('/')[1]}-${title.length}.png`),
                png
            );
        }

        await page.goto('/en/app/inbox');
        await page
            .getByRole('article')
            .filter({ hasText: 'Coffee' })
            .getByRole('button', { name: 'Share reply' })
            .click();
        const coffeeShare = page.getByRole('dialog', { name: 'Share a reply' });
        await coffeeShare.getByRole('button', { name: 'Post on X' }).click();
        await xComposer(coffeeShare, prompt.en, coffeeUrl);
        await coffeeShare.getByRole('button', { name: 'Close', exact: true }).click();
        // The dialog's history step finishes before the next navigation.
        await page.waitForFunction(() => !history.state?.roastruthOverlay);

        for (const locale of ['en', 'ar'] as const) {
            const t =
                locale === 'en'
                    ? {
                          share: 'Share reply',
                          dialog: 'Share a reply',
                          download: 'Download PNG',
                          close: 'Close'
                      }
                    : { share: 'مشاركة الرد', dialog: 'مشاركة رد', download: 'تنزيل PNG', close: 'إغلاق' };
            await page.goto(`/${locale}/app/inbox`);
            await page
                .getByRole('article')
                .filter({ hasText: asked })
                .getByRole('button', { name: t.share })
                .click();
            const share = page.getByRole('dialog', { name: t.dialog });
            const url = askedUrl.replace('/en/r/', `/${locale}/r/`);
            for (const mode of ['x', 'whatsapp'] as const) {
                await share
                    .locator('.social-share-destinations button')
                    .nth(mode === 'x' ? 1 : 3)
                    .click();
            }
            const whatsapp = new URL((await share.locator('a[href*="whatsapp.com"]').getAttribute('href'))!);
            expect(whatsapp.searchParams.get('text')).toBe(asked + '\n' + url);
            await page.evaluate(() => {
                window.shareTest.mode = 'supported';
            });
            await share.locator('.social-share-actions > button.button.secondary').last().click();
            await expect
                .poll(() => page.evaluate(() => window.shareTest.sent?.text))
                .toBe(asked + '\n' + url);
            const formats = share.locator('.studio-format-choice');
            for (const [index, [width, height]] of [
                [1080, 1920],
                [1080, 1350],
                [1080, 1080],
                [1200, 675]
            ].entries()) {
                await formats.nth(index).click();
                const preview = share.locator('.studio-stage img');
                await expect(preview).toHaveAttribute('height', String(height));
                const png = await downloadPng(page, share, t.download);
                expectPng(png, width, height);
                if (width === 1200) await expectClearBand(page, png, 90);
                await writeFileAsync(info.outputPath(`card-${locale}-${width}x${height}.png`), png);
                const html = await preview.evaluate((element) => (element as HTMLImageElement).src);
                expect(html.startsWith('blob:')).toBe(true);
            }
            await share.getByRole('button', { name: t.close, exact: true }).click();
        }
    } finally {
        await guest.close();
    }
});

/** The bottom band of a landscape image stays plain background for platform overlays. */
async function expectClearBand(page: Page, png: Buffer, band: number) {
    const mismatched = await page.evaluate(
        async ({ imageUrl, band }) => {
            const image = new Image();
            image.src = imageUrl;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const context = canvas.getContext('2d')!;
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(0, image.height - band, image.width, band).data;
            const [r, g, b] = pixels;
            let count = 0;
            for (let index = 0; index < pixels.length; index += 4) {
                const delta =
                    Math.abs(pixels[index] - r) +
                    Math.abs(pixels[index + 1] - g) +
                    Math.abs(pixels[index + 2] - b);
                if (delta > 6) count++;
            }
            return count;
        },
        { imageUrl: 'data:image/png;base64,' + png.toString('base64'), band }
    );
    expect(mismatched).toBe(0);
}
