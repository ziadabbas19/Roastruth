import QRCode from 'qrcode';
import { brandColor, navbarBrandLogo } from '@/lib/brand-assets';
import { cardDecoration } from '@/features/studio/styles';
import { cardCanvasFamily, loadCardFonts } from '@/features/share/card-fonts';
import { logoHeight, qaBlocks, qaFrames, qaSpacing } from '@/features/share/qa-layout';
import {
    contrast,
    contrastingInk,
    luminance,
    mix,
    surfaces,
    templates,
    type CardColors,
    type CardTemplate,
    type ImageSize
} from './card-templates';

type Direction = 'rtl' | 'ltr';
type Line = { value: string; direction: Direction };
type Kind = 'question' | 'answer';
type Rect = { x: number; y: number; width: number; height: number };
type Slot = { kind: Kind; area: Rect };

export type ImageOptions = CardColors & {
    size: ImageSize;
    template: CardTemplate;
    question: string;
    answer: string;
    questionLabel: string;
    answerLabel: string;
    avatar?: string;
    displayName?: string;
    hideBrand?: boolean;
    username?: string;
    /** Printed as the site domain only; full links and IDs stay off the image. */
    domain?: string;
    qrUrl?: string;
    direction: Direction;
};

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function lineTokens(paragraph: string) {
    const tokens: string[] = [];
    let opening = '';
    for (const { segment } of words.segment(paragraph)) {
        if (/^[\p{Ps}\p{Pi}]+$/u.test(segment)) {
            opening += segment;
        } else if (!opening && /^[\p{Pe}\p{Pf}\p{Po}]+$/u.test(segment) && tokens.at(-1)?.trim()) {
            tokens[tokens.length - 1] += segment;
        } else {
            tokens.push(opening + segment);
            opening = '';
        }
    }
    if (opening) tokens.push(opening);
    return tokens;
}

function wrap(
    ctx: CanvasRenderingContext2D,
    probe: HTMLElement,
    text: string,
    width: number,
    fallback: Direction
) {
    const result: Line[] = [];
    for (const paragraph of text.split(/\r\n|\r|\n/u)) {
        probe.textContent = paragraph;
        const direction = /\p{Letter}/u.test(paragraph)
            ? (getComputedStyle(probe).direction as Direction)
            : fallback;
        ctx.direction = direction;
        let value = '';
        for (const segment of lineTokens(paragraph)) {
            if (ctx.measureText(value + segment).width <= width) {
                value += segment;
                continue;
            }
            if (value.trim()) result.push({ value: value.trimEnd(), direction });
            value = '';
            if (ctx.measureText(segment).width <= width) {
                if (segment.trim()) value = segment;
                continue;
            }
            for (const { segment: grapheme } of graphemes.segment(segment)) {
                if (value && ctx.measureText(value + grapheme).width > width) {
                    result.push({ value, direction });
                    value = '';
                }
                value += grapheme;
            }
        }
        result.push({ value: value.trimEnd(), direction });
    }
    return result;
}

async function loadImage(url: string) {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
}

function rectangle(ctx: CanvasRenderingContext2D, area: Rect, color: string, radius = 0) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(area.x, area.y, area.width, area.height, radius);
    ctx.fill();
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
}

function paintBackground(
    ctx: CanvasRenderingContext2D,
    options: ImageOptions,
    width: number,
    height: number
) {
    const { template, background, accent } = options;
    const light = luminance(background) > 0.179;
    const leading = options.direction === 'rtl' ? width : 0;
    const trailing = width - leading;
    rectangle(ctx, { x: 0, y: 0, width, height }, background);
    if (template === 'signature') {
        ctx.fillStyle = mix(background, accent, 0.2);
        ctx.beginPath();
        ctx.moveTo(trailing, 0);
        ctx.lineTo(trailing, height * 0.74);
        ctx.lineTo(trailing + (leading - trailing) * 0.44, 0);
        ctx.fill();
    }
    if (template === 'editorial') {
        rectangle(ctx, { x: 0, y: 0, width, height: 10 }, accent);
        rectangle(ctx, { x: 0, y: height - 10, width, height: 10 }, accent);
    }
    if (template === 'split') {
        rectangle(ctx, { x: 0, y: 0, width, height: 12 }, accent);
    }
    if (template === 'midnight') {
        const outer = mix(background, accent, 0.1);
        ctx.strokeStyle = outer;
        ctx.lineWidth = 2;
        for (let ring = 1; ring <= 5; ring++) {
            ctx.beginPath();
            ctx.ellipse(
                width / 2,
                height * 0.56,
                width * (0.5 + 0.045 * ring),
                height * (0.42 + 0.03 * ring),
                0,
                0,
                Math.PI * 2
            );
            ctx.stroke();
        }
        rectangle(ctx, { x: width / 2 - 29, y: height - 30, width: 58, height: 5 }, accent, 2.5);
    }
    if (template === 'postcard') {
        const edge = mix(background, accent, 0.25);
        rectangle(ctx, { x: 0, y: height - 20, width, height: 20 }, edge);
        for (let x = 18; x < width; x += 30) ellipse(ctx, x, height - 10, 2.5, 2.5, accent);
    }
    if (template === 'cinematic') {
        const glow = ctx.createRadialGradient(
            width * 0.78,
            height * 0.14,
            0,
            width * 0.78,
            height * 0.14,
            width * 0.72
        );
        glow.addColorStop(0, mix(background, accent, 0.34));
        glow.addColorStop(1, background);
        ctx.fillStyle = glow;
        ctx.fillRect(0, 0, width, height);
    }
    if (template === 'vintage') {
        ctx.strokeStyle = mix(background, accent, 0.6);
        ctx.lineWidth = 2;
        ctx.strokeRect(18, 18, width - 36, height - 36);
        ctx.strokeRect(26, 26, width - 52, height - 52);
    }
    if (template === 'clean') rectangle(ctx, { x: 24, y: 22, width: 58, height: 3 }, accent);
    if (template === 'bold')
        rectangle(ctx, { x: 23, y: height * 0.2, width: 10, height: height * 0.62 }, accent);
    if (template === 'glass')
        rectangle(
            ctx,
            { x: 20, y: height * 0.16, width: width - 40, height: height * 0.7 },
            mix(background, accent, 0.095),
            30
        );
    if (template === 'duo') {
        ellipse(ctx, width * 0.14, height * 0.24, width * 0.25, height * 0.24, mix(background, accent, 0.06));
        ellipse(ctx, width * 0.86, height * 0.74, width * 0.25, height * 0.24, mix(background, accent, 0.11));
    }
    if (template === 'horizon') {
        const halo = ctx.createRadialGradient(
            trailing,
            height * 0.93,
            0,
            trailing,
            height * 0.93,
            width * 0.9
        );
        halo.addColorStop(0, mix(background, accent, light ? 0.38 : 0.44));
        halo.addColorStop(1, background);
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, width, height);
        ellipse(ctx, leading, height * 0.88, width * 0.32, height * 0.32, mix(background, accent, 0.15));
    }
}

function paintSection(ctx: CanvasRenderingContext2D, slot: Slot, options: ImageOptions, surface: string) {
    const { area, kind } = slot;
    const { template, accent, background } = options;
    const rtl = options.direction === 'rtl';
    const start = rtl ? area.x + area.width : area.x;
    if (template === 'signature' && kind === 'answer') {
        rectangle(ctx, area, surface, 30);
        rectangle(
            ctx,
            { x: rtl ? start - 55 : start + 24, y: area.y + 19, width: 31, height: 5 },
            accent,
            2.5
        );
    }
    if (template === 'editorial') {
        rectangle(
            ctx,
            { x: area.x, y: area.y, width: area.width, height: kind === 'answer' ? 3 : 1 },
            mix(background, accent, kind === 'answer' ? 0.8 : 0.36)
        );
    }
    if (template === 'split') {
        rectangle(ctx, area, surface);
        rectangle(ctx, { x: rtl ? start - 8 : start, y: area.y, width: 8, height: area.height }, accent);
    }
    if (template === 'midnight' && kind === 'answer') {
        rectangle(
            ctx,
            { x: area.x + area.width * 0.44, y: area.y, width: area.width * 0.12, height: 3 },
            accent,
            1.5
        );
    }
    if (template === 'postcard') {
        rectangle(
            ctx,
            { ...area, y: area.y + (kind === 'question' ? -3 : 4) },
            surface,
            kind === 'question' ? 13 : 30
        );
        if (kind === 'answer') {
            for (let x = area.x + 24; x < area.x + area.width - 16; x += 20)
                ellipse(ctx, x, area.y + 5, 2, 2, accent);
        }
    }
    if (template === 'horizon') {
        rectangle(ctx, area, surface, area.height > 280 ? 47 : 29);
        ellipse(
            ctx,
            rtl ? start - 20 : start + 20,
            area.y + area.height / 2,
            4,
            kind === 'answer' ? 20 : 8,
            accent
        );
    }
}

export async function renderCard(options: ImageOptions, scale = 1) {
    const frame = qaFrames[options.size];
    const { width, height, margin, top, label } = frame;
    const { pad, labelGap, gap } = qaSpacing(frame);
    const inner = width - margin * 2;
    const rtl = options.direction === 'rtl';
    const style = templates[options.template];
    const colors = surfaces(options.template, options);
    const centered = ['midnight', 'duo', 'cinematic'].includes(options.template);
    const family =
        options.template === 'mono'
            ? 'mono'
            : ['editorial', 'vintage'].includes(options.template)
              ? 'serif'
              : 'sans';
    const sans = cardCanvasFamily('sans');
    const display = cardCanvasFamily(family);
    const font = (weight: number, size: number, cssFamily = sans) => `${weight} ${size}px ${cssFamily}`;
    const dark = luminance(options.background) <= 0.179;
    const qr = options.qrUrl ? document.createElement('canvas') : null;
    const decorationSvg = ['abstract', 'mono', 'photo'].includes(options.template)
        ? cardDecoration(options.template, width, height, contrastingInk(options.background, options.ink))
        : '';
    const [logo, avatar, decoration] = await Promise.all([
        options.hideBrand ? null : loadImage(dark ? navbarBrandLogo.dark : navbarBrandLogo.light),
        options.avatar ? loadImage(options.avatar).catch(() => null) : null,
        decorationSvg
            ? loadImage(
                  'data:image/svg+xml,' +
                      encodeURIComponent(
                          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${decorationSvg}</svg>`
                      )
              )
            : null,
        qr && options.qrUrl
            ? QRCode.toCanvas(qr, options.qrUrl, { width: 184, margin: 3, color: { dark: brandColor } })
            : null,
        Promise.all([
            loadCardFonts('sans', options.question + options.answer + (options.displayName ?? '')),
            loadCardFonts(family)
        ])
    ]);

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    const probe = document.createElement('bdi');
    probe.hidden = true;
    probe.dir = 'auto';
    document.body.appendChild(probe);
    try {
        return await draw();
    } finally {
        probe.remove();
    }

    async function draw() {
        const logoWidth = logo ? frame.logo : 0;
        const logoTall = logoHeight(logoWidth);
        const avatarSize = Math.round(label * 2.4);
        const identityStep = Math.round(label * 1.3);
        const identityWidth = inner - logoWidth - label * 2 - (avatar ? avatarSize + 14 : 0);
        ctx.font = font(610, label);
        const identity = [options.displayName, options.username ? '@' + options.username : '']
            .filter((text): text is string => Boolean(text))
            .flatMap((text) => wrap(ctx, probe, text, identityWidth, options.direction));
        const headerHeight = Math.max(logoTall, identity.length * identityStep, avatar ? avatarSize : 0);
        const qrSize = qr ? Math.round(label * 3.6) : 0;
        const footerHeight = Math.max(qrSize, options.domain ? label : 0);
        const footerTop = frame.bottom - footerHeight;
        const weights = { question: style.questionWeight, answer: style.answerWeight };
        const blocks = qaBlocks({
            frame,
            question: options.question,
            answer: options.answer,
            top: top + headerHeight + pad,
            bottom: footerHeight ? footerTop - gap : frame.bottom,
            width: { question: inner - pad * 2, answer: inner - pad * 2 },
            chrome: pad * 2 + label + labelGap,
            wrap: (kind, text, size, room) => {
                ctx.font = font(weights[kind], size, display);
                return wrap(ctx, probe, text, room, options.direction);
            }
        });

        const initialInk = contrastingInk(options.background, options.ink);
        const write = (
            line: Line,
            left: number,
            right: number,
            y: number,
            ink: string,
            align?: 'left' | 'right' | 'center'
        ) => {
            ctx.fillStyle = ink;
            ctx.direction = line.direction;
            ctx.textAlign = align ?? (line.direction === 'rtl' ? 'right' : 'left');
            ctx.textBaseline = 'middle';
            ctx.fillText(
                line.value,
                ctx.textAlign === 'center' ? (left + right) / 2 : ctx.textAlign === 'left' ? left : right,
                y
            );
        };

        paintBackground(ctx, options, width, height);
        if (decoration) ctx.drawImage(decoration, 0, 0, width, height);
        const logoX = rtl ? width - margin - logoWidth : margin;
        const logoY = top + (headerHeight - logoTall) / 2;
        if (logo && contrast(options.background, dark ? '#f0a4a4' : brandColor) < 2.8) {
            rectangle(
                ctx,
                { x: logoX - 8, y: logoY - 6, width: logoWidth + 16, height: logoTall + 12 },
                dark ? '#0a1122' : '#f7f8fc',
                6
            );
        }
        if (logo) ctx.drawImage(logo, logoX, logoY, logoWidth, logoTall);
        const avatarX = rtl ? margin : width - margin - avatarSize;
        if (avatar) {
            const y = top + (headerHeight - avatarSize) / 2;
            ctx.save();
            ctx.beginPath();
            ctx.arc(avatarX + avatarSize / 2, y + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
            ctx.clip();
            ctx.drawImage(avatar, avatarX, y, avatarSize, avatarSize);
            ctx.restore();
        }
        const identityEdge = (avatar ? avatarSize + 14 : 0) + margin;
        const brandEdge = margin + logoWidth + label * 1.5;
        ctx.font = font(610, label);
        identity.forEach((line, i) =>
            write(
                line,
                rtl ? identityEdge : brandEdge,
                rtl ? width - brandEdge : width - identityEdge,
                top + (headerHeight - identity.length * identityStep) / 2 + identityStep * (i + 0.5),
                initialInk,
                rtl ? 'left' : 'right'
            )
        );

        for (const kind of ['question', 'answer'] as const) {
            const block = blocks[kind];
            const area = { x: margin, y: block.y, width: inner, height: block.height };
            const surface = colors[kind];
            paintSection(ctx, { kind, area }, options, surface);
            const ink = contrastingInk(surface, options.ink);
            const left = area.x + pad;
            const right = area.x + area.width - pad;
            const align = centered ? 'center' : undefined;
            const y = area.y + pad;
            ctx.font = font(710, label);
            write(
                {
                    value: options[kind === 'question' ? 'questionLabel' : 'answerLabel'],
                    direction: options.direction
                },
                left,
                right,
                y + label / 2,
                contrast(surface, options.accent) >= 4.5 ? options.accent : ink,
                align
            );
            ctx.font = font(weights[kind], block.size, display);
            block.lines.forEach((line, i) =>
                write(line, left, right, y + label + labelGap + block.step * (i + 0.5), ink, align)
            );
        }

        if (qr) ctx.drawImage(qr, rtl ? margin : width - margin - qrSize, footerTop, qrSize, qrSize);
        if (options.domain) {
            ctx.font = font(560, label);
            write(
                { value: options.domain, direction: 'ltr' },
                margin,
                width - margin,
                frame.bottom - label / 2,
                initialInk,
                rtl ? 'right' : 'left'
            );
        }

        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Canvas export failed.');
        return new File([blob], `roastruth-${options.size}.png`, { type: 'image/png' });
    }
}
