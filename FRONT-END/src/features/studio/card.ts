import { imageSizes, contrastingInk, luminance, mix } from '@/features/replies/card-templates';
import { cardDecoration } from './styles';
import { label, type Question } from '@/features/library/types';
export type Format = 'story' | 'square' | 'landscape';
export type Design = {
    palette: string;
    color: string;
    gradient: boolean;
    font: string;
    align: string;
    size: string;
    layout: string;
    avatar: boolean;
    username: boolean;
    choices: boolean;
};
export const colors: Record<string, string> = {
    wine: '#512326',
    sand: '#e6d7c3',
    forest: '#243a34',
    ink: '#242022'
};
export const initialDesign: Design = {
    palette: 'wine',
    color: colors.wine,
    gradient: true,
    font: 'sans',
    align: 'start',
    size: 'medium',
    layout: 'signature',
    avatar: false,
    username: true,
    choices: true
};
export interface Prompt {
    id: string;
    path: string;
    snapshot: Question;
    design: Design;
    handle: string;
    backgroundId: string | null;
    avatarKey?: string | null;
    avatarLink?: string | null;
    disabled?: boolean;
}
export const escapeXml = (s: string) =>
    s
        .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
        .replace(
            /[<>&"']/g,
            (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!
        );
export const logoFile = (color: string) =>
    luminance(color) > 0.24 ? 'logo-navbar-light.svg' : 'logo-navbar-dark.svg';
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function glyphWidth(glyph: string) {
    if (/^\s$/u.test(glyph)) return 0.34;
    if (/^[ilI.,:;!|’'\x60]$/u.test(glyph)) return 0.34;
    if (/^[WM@%&]$/u.test(glyph)) return 1.08;
    if (/^[A-Z]$/u.test(glyph)) return 0.76;
    if (/^[a-z0-9]$/u.test(glyph)) return 0.63;
    if (/^[صضسشطمك]$/u.test(glyph)) return 1.02;
    if (/\p{Script=Arabic}/u.test(glyph)) return 0.74;
    return 1.18;
}

export function wrapCardText(value: string, width: number) {
    const lines: string[] = [];
    let line = '';
    let used = 0;
    for (const word of value.trim().split(/\s+/u)) {
        const glyphs = [...graphemes.segment(word)].map((part) => part.segment);
        const wordWidth = glyphs.reduce((sum, glyph) => sum + glyphWidth(glyph), 0);
        if (line && used + wordWidth + 0.34 > width) {
            lines.push(line);
            line = '';
            used = 0;
        }
        if (line) {
            line += ' ';
            used += 0.34;
        }
        for (const glyph of glyphs) {
            const next = glyphWidth(glyph);
            if (line && used + next > width) {
                lines.push(line);
                line = '';
                used = 0;
            }
            line += glyph;
            used += next;
        }
    }
    if (line) lines.push(line);
    return lines;
}

export function cardSvg({
    question,
    design,
    format,
    locale,
    url,
    handle,
    logo,
    background,
    avatar
}: {
    question: Question;
    design: Design;
    format: Format;
    locale: string;
    url: string;
    handle: string;
    logo: string;
    background?: string;
    avatar?: string;
}) {
    const [w, h] = imageSizes[format];
    const rtl = locale === 'ar';
    const margin = Math.round(w * 0.075);
    const usable = w - margin * 2;
    const ink = contrastingInk(design.color, luminance(design.color) > 0.24 ? '#21191a' : '#f5ede3');
    const font = { sans: 'sans-serif', serif: 'serif', mono: 'monospace' }[design.font] || 'sans-serif';
    const center = design.align === 'center';
    const right = !center && (rtl ? design.align !== 'end' : design.align === 'end');
    const x = center ? w / 2 : right ? w - margin : margin;
    const dir = rtl ? 'rtl' : 'ltr';
    const anchor = center ? 'middle' : right !== rtl ? 'end' : 'start';
    const choiceValues = design.choices ? question.options.map((o) => label(o.label, locale)) : [];
    const twoColumns = choiceValues.length > 3 && format !== 'story';
    const columns = twoColumns ? 2 : 1;
    const gap = w * 0.022;
    const cell = (usable - gap * (columns - 1)) / columns;
    const story = format === 'story';
    const upper = h * (design.layout === 'photo' ? 0.3 : 0.231);
    const lower = h * (story ? 0.77 : 0.84);
    const fontScale = design.font === 'mono' ? 1.09 : 1;
    const prompt = label(question.question, locale);
    let size =
        (format === 'landscape' ? 55 : format === 'story' ? 86 : 74) *
        (design.size === 'large' ? 1.16 : design.size === 'small' ? 0.86 : 1) *
        (design.layout === 'bold' ? 1.11 : 1);
    function measure(point: number) {
        const qSize = point;
        const aSize = Math.max(14, Math.min(format === 'story' ? 49 : 38, point * 0.59));
        const body = wrapCardText(prompt, usable / (qSize * fontScale));
        const choices = choiceValues.map((value) => wrapCardText(value, (cell - 52) / (aSize * fontScale)));
        const rowHeights: number[] = [];
        for (let i = 0; i < choices.length; i += columns) {
            rowHeights.push(
                Math.max(...choices.slice(i, i + columns).map((lines) => lines.length)) * aSize * 1.32 + 18
            );
        }
        return {
            qSize,
            aSize,
            body,
            choices,
            rowHeights,
            space:
                body.length * qSize * 1.21 +
                (choices.length ? Math.max(18, point * 0.38) : 0) +
                rowHeights.reduce((sum, n) => sum + n + 7, 0)
        };
    }
    let layout = measure(size);
    while (layout.space > lower - upper && size > 14) {
        layout = measure(--size);
    }
    let top = upper + Math.max(0, (lower - upper - layout.space) * 0.4);
    const text = (
        value: string,
        px: number,
        py: number,
        pt: number,
        align = 'start',
        direction = 'ltr',
        weight = 500
    ) =>
        `<text x="${px}" y="${py}" font-size="${pt}" font-weight="${weight}" text-anchor="${align}" direction="${direction}" unicode-bidi="plaintext">${escapeXml(value)}</text>`;
    const body = layout.body
        .map((line, i) => text(line, x, top + layout.qSize * (1 + i * 1.21), layout.qSize, anchor, dir, 650))
        .join('');
    top += layout.body.length * layout.qSize * 1.21 + Math.max(18, layout.qSize * 0.38);
    const choices = layout.choices
        .map((lines, i) => {
            const row = Math.floor(i / columns);
            const col = rtl ? columns - 1 - (i % columns) : i % columns;
            const left = margin + col * (cell + gap);
            const y = top + layout.rowHeights.slice(0, row).reduce((sum, n) => sum + n + 7, 0);
            return (
                `<rect x="${left}" y="${y}" width="${cell}" height="${layout.rowHeights[row]}" rx="12" fill="${ink}" opacity=".075"/><circle cx="${rtl ? left + cell - 20 : left + 20}" cy="${y + 10 + layout.aSize * 0.57}" r="3.4" fill="${ink}" opacity=".65"/>` +
                lines
                    .map((line, j) =>
                        text(
                            line,
                            rtl ? left + cell - 35 : left + 35,
                            y + 9 + layout.aSize * (1 + j * 1.32),
                            layout.aSize,
                            'start',
                            dir
                        )
                    )
                    .join('')
            );
        })
        .join('');
    const logoW = Math.round(w * 0.29);
    const gradient = mix(design.color, luminance(design.color) > 0.24 ? '#ede0ce' : '#1d1416', 0.62);
    const category = label(question.category, locale);
    const categoryY = h * (format === 'square' ? 0.183 : 0.208);
    const displayUrl = url.replace(/^https?:\/\//, '');
    const urlFont = Math.min(
        27,
        usable /
            Math.max(
                1,
                [...displayUrl].reduce((sum, glyph) => sum + glyphWidth(glyph), 0)
            )
    );
    const photoOpacity = design.layout === 'photo' ? 0.35 : 0.13;
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
 <defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${design.color}"/><stop offset="1" stop-color="${design.gradient ? gradient : design.color}"/></linearGradient><radialGradient id="halo" cx=".85" cy=".28"><stop stop-color="${ink}" stop-opacity=".15"/><stop offset="1" stop-color="${ink}" stop-opacity="0"/></radialGradient></defs>
 <rect width="${w}" height="${h}" fill="url(#g)"/>
 ${background ? `<image xlink:href="${background}" width="${w}" height="${h}" preserveAspectRatio="xMidYMid slice" opacity="${photoOpacity}"/>` : ''}
 ${cardDecoration(design.layout, w, h, ink)}
 <image x="${rtl ? w - margin - logoW : margin}" y="${h * (story ? 0.14 : 0.045)}" width="${logoW}" height="${(logoW * 40) / 181}" xlink:href="${logo}"/>
 ${design.avatar && avatar ? `<image x="${rtl ? margin : w - margin - 62}" y="${h * (story ? 0.14 : 0.05)}" width="62" height="62" xlink:href="${avatar}"/>` : ''}
 <g fill="${ink}" font-family="${font}">${text(category, rtl ? w - margin : margin, categoryY, Math.min(30, w * 0.027), 'start', dir, 600)}
 ${body}${choices}
 ${design.username ? text(handle, rtl ? w - margin : margin, h * (story ? 0.799 : 0.889), 25, rtl ? 'end' : 'start') : ''}${text(displayUrl, rtl ? w - margin : margin, h * (story ? 0.827 : 0.942), urlFont, rtl ? 'end' : 'start')}</g></svg>`;
}
