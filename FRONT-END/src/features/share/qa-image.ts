import { createHash } from 'node:crypto';
import type { PublicReply } from '@/lib/api';
import { mix, palettes } from '@/features/replies/card-templates';
import { cardDirection, escapeXml, wrapCardText } from '@/features/studio/card';
import { publicOrigin } from '@/lib/site';
import { socialLogo } from './social-image';
import { authorName, qaQuestion } from './qa-share';
import { logoHeight, qaAnswerLabel, qaBlocks, qaDomain, qaFrames, qaSpacing } from './qa-layout';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export type QaFormat = 'social' | 'story';
type Direction = 'ltr' | 'rtl';

export function qaImageVersion(reply: PublicReply, locale: string) {
    const { displayName, username } = reply.profile;
    return createHash('sha256')
        .update(JSON.stringify([2, locale, qaQuestion(reply, locale), reply.answer, displayName, username]))
        .digest('base64url')
        .slice(0, 12);
}

export async function qaImageSvg(reply: PublicReply, locale: string, format: QaFormat) {
    const frame = qaFrames[format];
    const { width, height, margin, label } = frame;
    const { pad, labelGap } = qaSpacing(frame);
    const t = locale === 'ar' ? ar : en;
    const align: Direction = locale === 'ar' ? 'rtl' : 'ltr';
    const { background, accent, ink } = palettes.burgundy;
    const usable = width - margin * 2;
    const start = align === 'rtl' ? width - margin : margin;
    const end = align === 'rtl' ? margin : width - margin;
    const line = (
        value: string,
        x: number,
        y: number,
        size: number,
        fill: string,
        weight: number,
        direction: Direction = align,
        side = 'start'
    ) => {
        const anchor = (side === 'start') === (direction === align) ? 'start' : 'end';
        return `<text x="${x}" y="${y.toFixed(1)}" font-size="${size}" font-weight="${weight}" fill="${fill}" direction="${direction}" text-anchor="${anchor}">${escapeXml(value)}</text>`;
    };

    const question = qaQuestion(reply, locale);
    const logo = logoHeight(frame.logo);
    const blocks = qaBlocks({
        frame,
        question,
        answer: reply.answer,
        top: frame.top + logo + pad,
        bottom: frame.bottom,
        width: { question: usable - pad * 2, answer: usable - pad * 2 },
        chrome: pad * 2 + label + labelGap,
        wrap: (_kind, text, size, room) => wrapCardText(text, room / size).map((value) => ({ value }))
    });
    const parts: string[] = [];
    const section = (
        block: (typeof blocks)['question'],
        title: string,
        weight: number,
        direction: Direction
    ) => {
        const x = align === 'rtl' ? start - pad : start + pad;
        // Text starts on its own paragraph's side, as the page does with dir="auto".
        const textX = direction === 'rtl' ? width - margin - pad : margin + pad;
        let y = block.y + pad;
        parts.push(line(title, x, y + label * 0.8, label, accent, 650));
        y += label + labelGap;
        for (const text of block.lines) {
            parts.push(
                line(
                    text.value,
                    textX,
                    y + block.step * 0.5 + block.size * 0.35,
                    block.size,
                    ink,
                    weight,
                    direction,
                    direction === align ? 'start' : 'end'
                )
            );
            y += block.step;
        }
    };
    section(
        blocks.question,
        reply.promptQuestion ? t.replySharing.structuredQuestion : t.reply.question,
        720,
        cardDirection(question, align)
    );
    section(
        blocks.answer,
        qaAnswerLabel(t.reply.answeredBy, authorName(reply.profile)),
        500,
        cardDirection(reply.answer, align)
    );
    const logoX = align === 'rtl' ? width - margin - frame.logo : margin;
    const panel = blocks.answer;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">
        <rect width="${width}" height="${height}" fill="${background}"/>
        <image x="${logoX}" y="${frame.top}" width="${frame.logo}" height="${logo}" xlink:href="${await socialLogo(background)}"/>
        <rect x="${margin}" y="${panel.y.toFixed(1)}" width="${usable}" height="${panel.height.toFixed(1)}" rx="${pad}" fill="${mix(background, accent, 0.16)}"/>
        <g font-family="Geist, Noto Sans Arabic, Noto Emoji">
            ${line(qaDomain(publicOrigin()), end, frame.top + logo / 2 + label * 0.35, label, mix(ink, background, 0.38), 500, 'ltr', 'end')}
            ${parts.join('')}
        </g>
    </svg>`;
}
