'use client';

import type { CardFont } from '@/features/studio/card';

const families = { sans: 'Roastruth Card Sans', mono: 'Roastruth Card Mono', serif: 'Roastruth Card Serif' };
const emoji = 'Roastruth Card Emoji';
const arabic = 'Roastruth Card Arabic';

export function cardCanvasFamily(font: CardFont) {
    return `"${families[font]}", "${arabic}", "${families.sans}", "${emoji}", sans-serif`;
}

const loads = new Map<CardFont, Promise<unknown>>();

export async function loadCardFonts(font: CardFont, text = '') {
    let load = loads.get(font);
    if (!load) {
        load = Promise.all([
            document.fonts.load(`500 32px "${families[font]}"`, 'Roastruth'),
            document.fonts.load(`650 32px "${families[font]}"`, 'Roastruth'),
            document.fonts.load(`650 32px "${arabic}"`, 'إزيّك يا روستروث؟'),
            document.fonts.load(`650 32px "${families.sans}"`, 'Roastruth')
        ])
            .then((faces) => {
                if (faces.some((matches) => !matches.length)) throw new Error('Card font unavailable');
            })
            .catch((error: unknown) => {
                loads.delete(font);
                throw error;
            });
        loads.set(font, load);
    }
    await load;
    if (/\p{Emoji_Presentation}|\uFE0F/u.test(text)) {
        const faces = await document.fonts.load(`500 32px "${emoji}"`, '😀');
        if (!faces.length) throw new Error('Card emoji font unavailable');
    }
}
