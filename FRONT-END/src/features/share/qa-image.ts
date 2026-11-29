import { createHash } from 'node:crypto';
import type { PublicReply } from '@/lib/api';
import { mix, palettes } from '@/features/replies/card-templates';
import { cardDirection, escapeXml, wrapCardText } from '@/features/studio/card';
import { publicOrigin } from '@/lib/site';
import { socialLogo } from './social-image';
import { authorName, qaQuestion } from './qa-share';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export type QaFormat = 'social' | 'story';
type Direction = 'ltr' | 'rtl';
type Fit = { max: number; min: number; lines: number; height: number; leading: number };

// Content stays between `top` and `bottom`; the band below `bottom` is left free for platform overlays.
const layouts = {
    social: {
        width: 1200,
        height: 630,
        margin: 84,
        header: 58,
        logo: 200,
        small: 24,
        top: 128,
        bottom: 540,
        question: { max: 62, min: 34, lines: 3, height: 230, leading: 1.2 },
        answer: { max: 34, min: 26, lines: 4, height: 999, leading: 1.34 }
    },
    story: {
        width: 1080,
        height: 1920,
        margin: 96,
        header: 250,
        logo: 300,
        small: 34,
        top: 400,
        bottom: 1600,
        question: { max: 92, min: 52, lines: 7, height: 680, leading: 1.2 },
        answer: { max: 54, min: 36, lines: 10, height: 999, leading: 1.36 }
    }
} as const;

export function qaImageVersion(reply: PublicReply, locale: string) {
    const { displayName, username } = reply.profile;
    return createHash('sha256')
        .update(JSON.stringify([locale, qaQuestion(reply, locale), reply.answer, displayName, username]))
        .digest('base64url')
        .slice(0, 12);
}

/** Picks the largest font size whose wrapped lines fit; truncates at the minimum size. */
function fit(text: string, width: number, spec: Fit, height = spec.height) {
    const allowed = (size: number) =>
        Math.max(1, Math.min(spec.lines, Math.floor(height / (size * spec.leading))));
    for (let size = spec.max; size >= spec.min; size -= 2) {
        const lines = wrapCardText(text, width / size);
        if (lines.length <= allowed(size)) return { size, lines };
    }
    const size = spec.min;
    const lines = wrapCardText(text, width / size);
    const keep = allowed(size);
    const rest = lines.slice(keep - 1).join(' ');
    const last = wrapCardText(rest, width / size - 1.2)[0].replace(/[\s.,،:;!?؟-]+$/u, '');
    return { size, lines: [...lines.slice(0, keep - 1), last + '…'] };
}

export async function qaImageSvg(reply: PublicReply, locale: string, format: QaFormat) {
    const layout = layouts[format];
    const { width, height, margin } = layout;
    const t = locale === 'ar' ? ar : en;
    const align: Direction = locale === 'ar' ? 'rtl' : 'ltr';
    const { background, accent, ink } = palettes.burgundy;
    const muted = mix(ink, background, 0.38);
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
    const questionLabel = reply.promptQuestion ? t.replySharing.structuredQuestion : t.reply.question;
    const answerLabel = t.reply.answeredBy.replace('{name}', authorName(reply.profile));
    const label = layout.small;
    const gap = label * 0.7;
    const panel = layout.small * 1.2;
    // Keep room for at least two answer lines before sizing the question.
    const answerMinimum = panel * 3 + label + gap + 2 * layout.answer.min * layout.answer.leading;
    const questionRoom = layout.bottom - layout.top - label - gap - answerMinimum;
    const q = fit(question, usable, layout.question, Math.min(layout.question.height, questionRoom));
    const questionHeight = label + gap + q.lines.length * q.size * layout.question.leading;
    const answerRoom = layout.bottom - layout.top - questionHeight - panel * 3 - label - gap;
    const a = fit(reply.answer, usable - panel * 2, layout.answer, answerRoom);
    const answerHeight = panel * 2 + label + gap + a.lines.length * a.size * layout.answer.leading;
    let y = layout.top + (layout.bottom - layout.top - questionHeight - panel - answerHeight) / 2;

    // Lines share their paragraph's direction, as the page does with dir="auto".
    const questionDirection = cardDirection(question, align);
    const answerDirection = cardDirection(reply.answer, align);
    const parts: string[] = [];
    parts.push(line(questionLabel, start, y + label, label, accent, 650));
    y += label + gap;
    for (const text of q.lines) {
        y += q.size * layout.question.leading;
        parts.push(line(text, start, y - q.size * 0.22, q.size, ink, 700, questionDirection));
    }
    y += panel;
    const panelTop = y;
    y += panel;
    const inner = align === 'rtl' ? start - panel : start + panel;
    parts.push(line(answerLabel, inner, y + label, label, accent, 650));
    y += label + gap;
    for (const text of a.lines) {
        y += a.size * layout.answer.leading;
        parts.push(line(text, inner, y - a.size * 0.26, a.size, ink, 500, answerDirection));
    }
    const logoHeight = (layout.logo * 40) / 181;
    const logoX = align === 'rtl' ? width - margin - layout.logo : margin;
    const domain = new URL(publicOrigin()).host;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${width}" height="${height}">
        <rect width="${width}" height="${height}" fill="${background}"/>
        <image x="${logoX}" y="${layout.header - logoHeight / 2}" width="${layout.logo}" height="${logoHeight}" xlink:href="${await socialLogo(background)}"/>
        <rect x="${margin}" y="${panelTop.toFixed(1)}" width="${usable}" height="${(y + panel - panelTop).toFixed(1)}" rx="${panel}" fill="${mix(background, accent, 0.16)}"/>
        <g font-family="Geist, Noto Sans Arabic, Noto Emoji">
            ${line(domain, end, layout.header + layout.small * 0.35, layout.small, muted, 500, 'ltr', 'end')}
            ${parts.join('')}
        </g>
    </svg>`;
}
