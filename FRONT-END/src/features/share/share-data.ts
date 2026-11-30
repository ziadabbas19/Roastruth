const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

function xWeight(text: string) {
    return Array.from(text).reduce((weight, character) => {
        const point = character.codePointAt(0)!;
        const single =
            point <= 0x10ff ||
            (point >= 0x2000 && point <= 0x200d) ||
            (point >= 0x2010 && point <= 0x201f) ||
            (point >= 0x2032 && point <= 0x2037);
        return weight + (single ? 1 : 2);
    }, 0);
}

// Count the canonical URL as a t.co link. Counting embedded URLs and multi-code-point emoji
// individually is conservative and keeps the generated post within X's limit.
export function xCaption(text: string) {
    const available = 280 - 23 - 1;
    const caption = text.trim();
    if (xWeight(caption) <= available) return caption;
    let used = 0;
    let result = '';
    for (const { segment } of graphemes.segment(caption)) {
        const weight = xWeight(segment);
        if (used + weight + 2 > available) break;
        used += weight;
        result += segment;
    }
    return result.trimEnd() + '…';
}

/** Share text everywhere: the caption (for Q&As, the question) then the link, never the answer. */
export const withLink = (text: string, url?: string) => (url ? text.trim() + '\n' + url : text.trim());

export function xIntent(caption: string, url: string) {
    return 'https://x.com/intent/tweet?' + new URLSearchParams({ text: caption, url });
}

export function canShareImage(file: File, caption?: string) {
    try {
        return (
            typeof navigator.share === 'function' &&
            Boolean(navigator.canShare?.({ files: [file], ...(caption ? { text: caption } : {}) }))
        );
    } catch {
        return false;
    }
}

export async function shareImageFile(file: File, caption?: string) {
    const data: ShareData = { files: [file], ...(caption ? { text: caption } : {}) };
    try {
        if (!canShareImage(file, caption)) return 'unsupported';
        await navigator.share(data);
        return 'shared';
    } catch (error) {
        return error instanceof Error && error.name === 'AbortError' ? 'cancelled' : 'failed';
    }
}

export async function sharePublicLink(
    data: { url: string; text: string },
    fallback: () => void | Promise<void>
) {
    try {
        if (navigator.share && (!navigator.canShare || navigator.canShare(data))) {
            await navigator.share(data);
            return;
        }
    } catch (error) {
        if (error instanceof Error && error.name === 'AbortError') return;
    }
    await fallback();
}
