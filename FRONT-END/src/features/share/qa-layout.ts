/**
 * Layout rules shared by every Q&A image: the server link preview and the browser share card.
 * Content stays between a frame's `top` and `bottom`; the band below `bottom` stays clear for
 * platform overlays (the link domain X draws on landscape cards, story reply bars).
 */
import { imageSizes } from '@/features/replies/card-templates';

export type QaFrameName = 'social' | 'landscape' | 'square' | 'portrait' | 'story';
export type Fit = { max: number; min: number; leading: number };
export type QaFrame = {
    width: number;
    height: number;
    margin: number;
    /** Top edge of the logo row. */
    top: number;
    /** Lowest edge of drawn content. */
    bottom: number;
    logo: number;
    label: number;
    question: Fit;
    answer: Fit;
};

const box = (name: keyof typeof imageSizes) => ({ width: imageSizes[name][0], height: imageSizes[name][1] });
const wide = {
    margin: 84,
    top: 36,
    logo: 200,
    label: 24,
    question: { max: 60, min: 32, leading: 1.2 },
    answer: { max: 40, min: 24, leading: 1.34 }
};

export const qaFrames: Record<QaFrameName, QaFrame> = {
    social: { ...wide, width: 1200, height: 630, bottom: 540 },
    landscape: { ...wide, ...box('landscape'), bottom: imageSizes.landscape[1] - 90 },
    square: {
        ...box('square'),
        margin: 56,
        top: 50,
        bottom: 1024,
        logo: 166,
        label: 26,
        question: { max: 76, min: 38, leading: 1.2 },
        answer: { max: 52, min: 28, leading: 1.36 }
    },
    portrait: {
        ...box('portrait'),
        margin: 62,
        top: 67,
        bottom: 1280,
        logo: 166,
        label: 28,
        question: { max: 82, min: 42, leading: 1.2 },
        answer: { max: 56, min: 30, leading: 1.36 }
    },
    story: {
        ...box('story'),
        margin: 88,
        top: 250,
        bottom: 1600,
        logo: 240,
        label: 34,
        question: { max: 92, min: 50, leading: 1.2 },
        answer: { max: 62, min: 36, leading: 1.36 }
    }
};

export const logoHeight = (width: number) => (width * 40) / 181;

/** Spacing derived from the label size: section padding, label gap and the gap between sections. */
export const qaSpacing = (frame: QaFrame) => ({
    pad: Math.round(frame.label * 1.2),
    labelGap: Math.round(frame.label * 0.7),
    gap: Math.round(frame.label * 0.8)
});

/** "{name} answered" with the name kept in one direction, so "@user" never splits inside Arabic text. */
export const qaAnswerLabel = (template: string, name: string) =>
    template.replace('{name}', '\u200e' + name + '\u200e');

export const qaDomain = (origin: string) => new URL(origin).host;

type Text = { value: string };
export type Wrap<L extends Text> = (
    kind: 'question' | 'answer',
    text: string,
    size: number,
    width: number
) => L[];

/** Picks the largest size whose wrapped lines fit `room`; at the minimum size it truncates with an ellipsis. */
function fit<L extends Text>(
    kind: 'question' | 'answer',
    text: string,
    width: number,
    spec: Fit,
    room: number,
    wrap: Wrap<L>,
    ceiling = spec.max
) {
    const allowed = (size: number) => Math.max(1, Math.floor(room / (size * spec.leading)));
    const start = Math.max(spec.min, Math.min(spec.max, Math.floor(ceiling)));
    for (let size = start; size > spec.min; size -= 2) {
        const lines = wrap(kind, text, size, width);
        if (lines.length <= allowed(size)) return { size, lines };
    }
    const size = spec.min;
    const lines = wrap(kind, text, size, width);
    const keep = allowed(size);
    if (lines.length <= keep) return { size, lines };
    const rest = lines
        .slice(keep - 1)
        .map((line) => line.value)
        .join(' ');
    const last = wrap(kind, rest, size, width - size * 1.2)[0];
    const value = last.value.replace(/[\s.,،:;!?؟-]+$/u, '') + '…';
    return { size, lines: [...lines.slice(0, keep - 1), { ...last, value }] };
}

/**
 * Sizes the question and answer inside `[top, bottom]` and centers them as one group. The question
 * keeps at least two answer lines of room, may take at most 55% of the box, and is always set larger
 * than the answer.
 */
export function qaBlocks<L extends Text>({
    frame,
    question,
    answer,
    top,
    bottom,
    width,
    chrome,
    wrap
}: {
    frame: QaFrame;
    question: string;
    answer: string;
    top: number;
    bottom: number;
    width: { question: number; answer: number };
    /** Vertical space each section needs besides its text lines. */
    chrome: number;
    wrap: Wrap<L>;
}) {
    const { gap } = qaSpacing(frame);
    const room = bottom - top;
    const answerFloor = chrome + 2 * frame.answer.min * frame.answer.leading;
    const q = fit(
        'question',
        question,
        width.question,
        frame.question,
        Math.min(room * 0.55, room - gap - answerFloor) - chrome,
        wrap
    );
    const qHeight = chrome + q.lines.length * q.size * frame.question.leading;
    const a = fit(
        'answer',
        answer,
        width.answer,
        frame.answer,
        room - qHeight - gap - chrome,
        wrap,
        q.size * 0.8
    );
    const aHeight = chrome + a.lines.length * a.size * frame.answer.leading;
    const y = top + Math.max(0, (room - qHeight - gap - aHeight) / 2);
    return {
        question: { ...q, y, height: qHeight, step: q.size * frame.question.leading },
        answer: { ...a, y: y + qHeight + gap, height: aHeight, step: a.size * frame.answer.leading }
    };
}
