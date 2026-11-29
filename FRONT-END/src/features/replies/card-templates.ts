export const imageSizes = {
    story: [1080, 1920],
    portrait: [1080, 1350],
    square: [1080, 1080],
    landscape: [1200, 675]
} as const;

export const palettes = {
    burgundy: { background: '#301218', accent: '#ea929a', ink: '#fff6f6' },
    paper: { background: '#f6eee0', accent: '#934044', ink: '#302224' },
    citrus: { background: '#f8f4de', accent: '#e7ab43', ink: '#292611' },
    mint: { background: '#071e21', accent: '#67e6c4', ink: '#edfff9' },
    peach: { background: '#f8e2d7', accent: '#a04f44', ink: '#432928' },
    lilac: { background: '#21183e', accent: '#ac91f3', ink: '#f9f5ff' },
    noir: { background: '#000000', accent: '#f0a4a4', ink: '#ffffff' },
    graphite: { background: '#f6f4ef', accent: '#585858', ink: '#202020' }
} as const;

export const templates = {
    signature: { palette: 'burgundy', line: 1.42, questionWeight: 550, answerWeight: 740 },
    editorial: { palette: 'paper', line: 1.47, questionWeight: 400, answerWeight: 700 },
    split: { palette: 'citrus', line: 1.44, questionWeight: 590, answerWeight: 700 },
    midnight: { palette: 'mint', line: 1.5, questionWeight: 460, answerWeight: 690 },
    postcard: { palette: 'peach', line: 1.44, questionWeight: 520, answerWeight: 665 },
    horizon: { palette: 'lilac', line: 1.43, questionWeight: 520, answerWeight: 720 },
    cinematic: { palette: 'burgundy', line: 1.36, questionWeight: 530, answerWeight: 690 },
    clean: { palette: 'paper', line: 1.46, questionWeight: 460, answerWeight: 630 },
    vintage: { palette: 'peach', line: 1.47, questionWeight: 450, answerWeight: 690 },
    glass: { palette: 'graphite', line: 1.43, questionWeight: 500, answerWeight: 680 },
    abstract: { palette: 'lilac', line: 1.43, questionWeight: 500, answerWeight: 680 },
    mono: { palette: 'noir', line: 1.42, questionWeight: 500, answerWeight: 700 },
    photo: { palette: 'burgundy', line: 1.44, questionWeight: 500, answerWeight: 690 },
    bold: { palette: 'burgundy', line: 1.26, questionWeight: 720, answerWeight: 850 },
    duo: { palette: 'noir', line: 1.42, questionWeight: 530, answerWeight: 710 }
} as const;

export type ImageSize = keyof typeof imageSizes;
export type CardTemplate = keyof typeof templates;
export type PaletteName = keyof typeof palettes;
export type CardColors = Record<keyof (typeof palettes)['burgundy'], string>;

function channels(color: string) {
    return [1, 3, 5].map((offset) => parseInt(color.slice(offset, offset + 2), 16));
}

export function mix(a: string, b: string, amount: number) {
    const end = channels(b);
    return (
        '#' +
        channels(a)
            .map((value, index) =>
                Math.round(value + (end[index] - value) * amount)
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('')
    );
}

export function luminance(color: string) {
    const [r, g, b] = channels(color).map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return r * 0.2126 + g * 0.7152 + b * 0.0722;
}

export function contrast(a: string, b: string) {
    const first = luminance(a);
    const second = luminance(b);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

export function contrastingInk(background: string, ink: string) {
    if (contrast(background, ink) >= 4.5) return ink;
    return luminance(background) > 0.179 ? '#000000' : '#ffffff';
}

export function surfaces(template: CardTemplate, { background, accent }: CardColors) {
    return {
        question:
            template === 'postcard'
                ? mix(background, luminance(background) > 0.179 ? '#ffffff' : '#000000', 0.31)
                : background,
        answer:
            template === 'signature'
                ? mix(background, accent, 0.48)
                : template === 'split'
                  ? mix(background, accent, 0.7)
                  : template === 'postcard'
                    ? mix(background, accent, 0.16)
                    : template === 'horizon'
                      ? mix(background, accent, 0.13)
                      : background
    };
}
