import QRCode from 'qrcode';
import { brandColor, brandLogo } from '@/lib/brand-assets';
import { cardDecoration } from '@/features/studio/styles';
import {
    contrast,
    contrastingInk,
    imageSizes,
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
type Block = { kind: Kind; lines: Line[]; size: number; step: number; continued?: boolean };
type Slot = Block & { area: Rect };

export type ImageOptions = CardColors & {
    size: ImageSize;
    template: CardTemplate;
    question: string;
    answer: string;
    questionLabel: string;
    answerLabel: string;
    continuedLabel: string;
    avatar?: string;
    displayName?: string;
    hideBrand?: boolean;
    username?: string;
    messagingUrl?: string;
    publicUrl?: string;
    qrUrl?: string;
    direction: Direction;
};

const words = new Intl.Segmenter(undefined, { granularity: 'word' });
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const limits = {
    story: { question: 83, answer: 117, floor: 39, margin: 80, top: 260 },
    portrait: { question: 71, answer: 91, floor: 36, margin: 62, top: 67 },
    square: { question: 64, answer: 81, floor: 34, margin: 56, top: 50 },
    landscape: { question: 57, answer: 67, floor: 36, margin: 48, top: 40 }
};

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

export async function renderCard(options: ImageOptions, requestedPage: number, scale = 1) {
    const [width, height] = imageSizes[options.size];
    const style = templates[options.template];
    const settings = limits[options.size];
    const { margin, top } = settings;
    const inner = width - margin * 2;
    const rtl = options.direction === 'rtl';
    const colors = surfaces(options.template, options);
    const centered = ['midnight', 'duo', 'cinematic'].includes(options.template);
    const pad = options.template === 'editorial' ? 28 : 43;
    const headerLabel = 31;
    const labelGap = 19;
    const verticalPad = options.size === 'landscape' ? 21 : 30;
    const decorationHeight = 2 * verticalPad + headerLabel + labelGap;

    const geist = getComputedStyle(document.documentElement)
        .getPropertyValue('--font-geist-sans')
        .split(',')[0]
        .trim();
    const alexandria = '"Alexandria Variable"';
    const faces = (rtl ? [alexandria, geist] : [geist, alexandria]).filter(Boolean);
    const sans = [...faces, 'system-ui', 'sans-serif'].join(', ');
    const display = rtl
        ? sans
        : options.template === 'mono'
          ? `monospace, ${sans}`
          : ['editorial', 'vintage'].includes(options.template)
            ? `Georgia, ${sans}`
            : sans;
    const font = (weight: number, size: number, family = sans) => `${weight} ${size}px ${family}`;
    const dark = luminance(options.background) <= 0.179;
    const sample =
        options.question +
        options.answer +
        options.questionLabel +
        options.answerLabel +
        options.continuedLabel +
        (options.displayName ?? '') +
        (options.username ?? '');
    const qr = options.qrUrl ? document.createElement('canvas') : null;
    const decorationSvg = ['abstract', 'mono', 'photo'].includes(options.template)
        ? cardDecoration(options.template, width, height, contrastingInk(options.background, options.ink))
        : '';
    const [logo, avatar, decoration] = await Promise.all([
        options.hideBrand ? null : loadImage(dark ? brandLogo.dark : brandLogo.light),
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
            ? QRCode.toCanvas(qr, options.qrUrl, { width: 92, margin: 3, color: { dark: brandColor } })
            : null,
        // One missing font face should not prevent exporting a card.
        Promise.allSettled(faces.map((face) => document.fonts.load(`650 48px ${face}`, sample)))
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
        const logoWidth = !logo ? 0 : options.size === 'landscape' ? 135 : 166;
        const logoHeight = (logoWidth * brandLogo.height) / brandLogo.width;
        const avatarSize = 62;
        const identityWidth = inner - logoWidth - 72 - (avatar ? avatarSize + 14 : 0);
        ctx.font = font(610, 26);
        const identity = [options.displayName, options.username ? '@' + options.username : '']
            .filter((text): text is string => Boolean(text))
            .flatMap((text) => wrap(ctx, probe, text, identityWidth, options.direction));
        const headerHeight = Math.max(logoHeight, identity.length * 34, avatar ? avatarSize : 0);
        ctx.font = font(500, 21);
        const footerWidth = inner - (qr ? 116 : 0);
        const links = [options.publicUrl, options.messagingUrl].flatMap((url) =>
            url ? wrap(ctx, probe, url, footerWidth, 'ltr') : []
        );
        const footerHeight = Math.max(qr ? 92 : 0, links.length * 27) + (qr || links.length ? 26 : 0);
        const bottom = options.size === 'story' ? 350 : margin;
        const content = {
            x: margin,
            y: top + headerHeight + (options.size === 'landscape' ? 24 : 34),
            width: inner,
            height: 0
        };
        content.height = height - bottom - footerHeight - content.y;
        const gap = options.template === 'split' ? 9 : options.size === 'landscape' ? 16 : 24;

        const measured = (kind: Kind, available: number, factor: number): Block => {
            const min = kind === 'question' ? settings.floor - 3 : settings.floor;
            const size = Math.max(min, Math.round(settings[kind] * factor));
            ctx.font = font(kind === 'question' ? style.questionWeight : style.answerWeight, size, display);
            return {
                kind,
                size,
                step: Math.ceil(size * style.line),
                lines: wrap(ctx, probe, options[kind], available - pad * 2, options.direction)
            };
        };
        const minimum = (block: Block) => decorationHeight + block.lines.length * block.step;
        const factors = [1, 0.9, 0.81, 0.72, 0.64, 0.56, 0.48, 0.4];
        const pages: Slot[][] = [];
        const columnLayout = options.template === 'split' && options.size === 'landscape';
        if (columnLayout) {
            const ratio = Math.sqrt((options.question.length + 30) / (options.answer.length + 30));
            const share = Math.min(0.59, Math.max(0.35, ratio / (ratio + 1)));
            const qWidth = Math.round((inner - gap) * share);
            const aWidth = inner - gap - qWidth;
            for (const factor of factors) {
                const question = measured('question', qWidth, factor);
                const answer = measured('answer', aWidth, factor);
                if (Math.max(minimum(question), minimum(answer)) > content.height) continue;
                pages.push([
                    {
                        ...question,
                        area: { ...content, x: rtl ? margin + aWidth + gap : margin, width: qWidth }
                    },
                    {
                        ...answer,
                        area: { ...content, x: rtl ? margin : margin + qWidth + gap, width: aWidth }
                    }
                ]);
                break;
            }
        }

        if (!pages.length) {
            for (const factor of factors) {
                const question = measured('question', inner, factor);
                const answer = measured('answer', inner, factor);
                const slack = content.height - minimum(question) - minimum(answer) - gap;
                if (slack < 0) continue;
                const weight = Math.min(
                    0.49,
                    Math.max(0.32, minimum(question) / (minimum(question) + minimum(answer)))
                );
                const qHeight = minimum(question) + Math.round(slack * weight);
                pages.push([
                    { ...question, area: { ...content, height: qHeight } },
                    {
                        ...answer,
                        area: {
                            ...content,
                            y: content.y + qHeight + gap,
                            height: content.height - qHeight - gap
                        }
                    }
                ]);
                break;
            }
        }

        if (!pages.length && options.size === 'story') {
            // Give each slide both sections. Repeat a short excerpt if only one section continues.
            const question = measured('question', inner, 0.4);
            const answer = measured('answer', inner, 0.4);
            let qOffset = 0;
            let aOffset = 0;
            while (qOffset < question.lines.length || aOffset < answer.lines.length) {
                const room = content.height - gap - decorationHeight * 2;
                const qRemaining = question.lines.length - qOffset;
                const aRemaining = answer.lines.length - aOffset;
                const qBudget = Math.max(
                    question.step,
                    Math.min(
                        room - answer.step,
                        (qRemaining || 1) * question.step,
                        aRemaining ? room * 0.46 : room - answer.step
                    )
                );
                const qCount = Math.floor(qBudget / question.step);
                const aCount = Math.floor((room - qCount * question.step) / answer.step);
                const excerpt = (block: Block, offset: number, count: number): Block => ({
                    ...block,
                    lines:
                        offset < block.lines.length
                            ? block.lines.slice(offset, offset + count)
                            : block.lines.slice(0, 1),
                    continued: offset > 0 && offset < block.lines.length
                });
                const q = excerpt(question, qOffset, qCount);
                const a = excerpt(answer, aOffset, aCount);
                const qHeight = minimum(q) + (content.height - gap - minimum(q) - minimum(a)) * 0.45;
                pages.push([
                    { ...q, area: { ...content, height: qHeight } },
                    {
                        ...a,
                        area: {
                            ...content,
                            y: content.y + qHeight + gap,
                            height: content.height - gap - qHeight
                        }
                    }
                ]);
                qOffset += qCount;
                aOffset += aCount;
            }
        }

        if (!pages.length) {
            const splitPages: Block[][] = [[]];
            let remaining = content.height;
            for (const block of [measured('question', inner, 0.45), measured('answer', inner, 0.45)]) {
                let offset = 0;
                while (offset < block.lines.length) {
                    const capacity = Math.floor((remaining - decorationHeight) / block.step);
                    if (
                        capacity < 1 ||
                        (capacity === 1 && block.lines.length - offset > 1 && splitPages.at(-1)!.length)
                    ) {
                        if (!splitPages.at(-1)!.length)
                            throw new Error('The content area cannot hold a line.');
                        splitPages.push([]);
                        remaining = content.height;
                        continue;
                    }
                    const lines = block.lines.slice(offset, offset + capacity);
                    const section = { ...block, lines, continued: offset > 0 };
                    splitPages.at(-1)!.push(section);
                    remaining -= minimum(section) + gap;
                    offset += lines.length;
                }
            }
            for (const page of splitPages) {
                const free =
                    content.height -
                    page.reduce((sum, block) => sum + minimum(block), 0) -
                    gap * (page.length - 1);
                let y = content.y;
                pages.push(
                    page.map((block) => {
                        const height = minimum(block) + free / page.length;
                        const slot = { ...block, area: { ...content, y, height } };
                        y += height + gap;
                        return slot;
                    })
                );
            }
        }

        const index = Math.min(requestedPage, pages.length - 1);
        const page = pages[index];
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
        if (logo && contrast(options.background, dark ? '#f0a4a4' : brandColor) < 2.8) {
            rectangle(
                ctx,
                { x: logoX - 8, y: top - 6, width: logoWidth + 16, height: logoHeight + 12 },
                dark ? '#0a1122' : '#f7f8fc',
                6
            );
        }
        if (logo) ctx.drawImage(logo, logoX, top, logoWidth, logoHeight);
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
        const brandEdge = margin + logoWidth + 40;
        ctx.font = font(610, 26);
        identity.forEach((line, i) =>
            write(
                line,
                rtl ? identityEdge : brandEdge,
                rtl ? width - brandEdge : width - identityEdge,
                top + (headerHeight - identity.length * 34) / 2 + 17 + i * 34,
                initialInk,
                rtl ? 'left' : 'right'
            )
        );

        for (const slot of page) {
            const surface = colors[slot.kind];
            paintSection(ctx, slot, options, surface);
            const ink = contrastingInk(surface, options.ink);
            const { area, kind } = slot;
            const label =
                options[kind === 'question' ? 'questionLabel' : 'answerLabel'] +
                (slot.continued ? ' · ' + options.continuedLabel : '');
            const y = area.y + (area.height - minimum(slot)) / 2 + verticalPad;
            const left = area.x + pad;
            const right = area.x + area.width - pad;
            ctx.font = font(710, headerLabel - 4);
            const labelInk = contrast(surface, options.accent) >= 4.5 ? options.accent : ink;
            write(
                { value: label, direction: options.direction },
                left,
                right,
                y + headerLabel / 2,
                labelInk,
                centered ? 'center' : undefined
            );
            ctx.font = font(
                kind === 'question' ? style.questionWeight : style.answerWeight,
                slot.size,
                display
            );
            slot.lines.forEach((line, i) =>
                write(
                    line,
                    left,
                    right,
                    y + headerLabel + labelGap + slot.step * (i + 0.5),
                    ink,
                    centered ? 'center' : undefined
                )
            );
        }

        if (footerHeight) {
            const y = height - bottom - footerHeight + 16;
            const start = rtl && qr ? margin + 116 : margin;
            ctx.font = font(500, 21);
            const footerInk = contrastingInk(colors.answer, options.ink);
            if (options.template === 'horizon') {
                rectangle(
                    ctx,
                    { x: margin, y: y - 4, width: inner, height: footerHeight - 12 },
                    colors.answer,
                    9
                );
            }
            if (qr) ctx.drawImage(qr, rtl ? margin : width - margin - 92, y);
            links.forEach((line, i) =>
                write(
                    line,
                    start,
                    start + footerWidth,
                    y + 13 + i * 27,
                    options.template === 'horizon' ? footerInk : initialInk
                )
            );
        }
        if (pages.length > 1) {
            ctx.font = font(620, 22);
            write(
                { value: `${index + 1} / ${pages.length}`, direction: 'ltr' },
                margin,
                width - margin,
                height - bottom + (options.size === 'story' ? 19 : bottom * 0.57),
                initialInk,
                rtl ? 'left' : 'right'
            );
        }

        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Canvas export failed.');
        return {
            file: new File(
                [blob],
                `roastruth-${options.size}${pages.length > 1 ? '-' + (index + 1) : ''}.png`,
                { type: 'image/png' }
            ),
            index,
            total: pages.length
        };
    }
}
