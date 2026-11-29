import { publicReply } from '@/lib/public-data';
import { publicOrigin } from '@/lib/site';
import { isLocale } from '@/i18n/locales';
import { label } from '@/features/library/types';
import { palettes, mix } from '@/features/replies/card-templates';
import { escapeXml, wrapCardText } from '@/features/studio/card';
import { imageHeaders, pngResponse, socialLogo } from '@/features/share/social-image';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';

function excerpt(text: string, limit: number) {
    const lines = wrapCardText(text, 990 / 41);
    const clipped = lines.slice(0, limit);
    if (lines.length > limit) {
        const last = Array.from(clipped[limit - 1]);
        clipped[limit - 1] = last.slice(0, -2).join('').trimEnd() + '…';
    }
    return clipped;
}

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string; locale: string }> }
) {
    const { id, locale } = await params;
    const data = isLocale(locale) && (await publicReply(id));
    if (!data) return new Response(null, { status: 404, headers: imageHeaders });
    const { reply } = data;
    const rtl = locale === 'ar';
    const messages = rtl ? ar : en;
    const question = reply.promptQuestion ? label(reply.promptQuestion, locale) : reply.question;
    const { background, accent, ink } = palettes.burgundy;
    const logo = await socialLogo(background);
    const x = rtl ? 1104 : 96;
    const text = (
        value: string,
        y: number,
        size: number,
        color: string,
        direction: 'rtl' | 'ltr',
        weight = 500
    ) =>
        `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}" direction="${direction}" text-anchor="${rtl === (direction === 'rtl') ? 'start' : 'end'}">${escapeXml(value)}</text>`;
    const dir = rtl ? 'rtl' : 'ltr';
    const block = (value: string, heading: string, y: number, limit: number) => {
        const firstLetter = value.match(/\p{Letter}/u)?.[0];
        const direction = firstLetter ? (/\p{Script=Arabic}/u.test(firstLetter) ? 'rtl' : 'ltr') : dir;
        return (
            text(heading, y, 25, accent, dir, 700) +
            excerpt(value, limit)
                .map((line, index) => text(line, y + 52 + index * 58, 41, ink, direction, 650))
                .join('')
        );
    };
    const url = (publicOrigin() + '/' + locale + '/reply/' + id).replace(/^https?:\/\//, '');
    return pngResponse(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630">
        <rect width="1200" height="630" fill="${background}"/>
        <image x="${rtl ? 870 : 76}" y="42" width="250" height="55" xlink:href="${logo}"/>
        <rect x="64" y="304" width="1072" height="248" rx="25" fill="${mix(background, accent, 0.23)}"/>
        <g font-family="Noto Sans Arabic, DejaVu Sans, sans-serif">
            ${block(question, reply.promptQuestion ? messages.replySharing.structuredQuestion : messages.reply.question, 147, 2)}
            ${block(reply.answer, messages.reply.answer, 351, 3)}
            ${text(url, 596, 22, ink, 'ltr')}
        </g>
    </svg>`);
}
