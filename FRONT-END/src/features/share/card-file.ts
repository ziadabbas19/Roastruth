'use client';

import { useEffect, useRef, useState } from 'react';
import { imageSizes } from '@/features/replies/card-templates';
import type { CardArtwork, Format } from '@/features/studio/card';
import { cardCanvasFamily, loadCardFonts } from './card-fonts';
import type { ShareImage } from './share-actions';

export async function imageDataUrl(url: string) {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('Image unavailable');
    const blob = await response.blob();
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

async function draftPng({ svg, lines, font, ink }: CardArtwork, format: Format) {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await Promise.all([image.decode(), loadCardFonts(font, lines.map((line) => line.value).join(''))]);
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = imageSizes[format];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG unavailable');
    context.drawImage(image, 0, 0);
    context.fillStyle = ink;
    for (const line of lines) {
        context.direction = line.direction;
        context.textAlign = line.anchor === 'middle' ? 'center' : line.anchor;
        context.font = `${line.weight} ${line.size}px ${cardCanvasFamily(font)}`;
        context.fillText(line.value, line.x, line.y);
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG unavailable');
    return blob;
}

export function useCardFile(
    source: string | undefined,
    artwork: CardArtwork | undefined,
    format: Format,
    revision?: string
) {
    const [result, setResult] = useState<{ key: string; image?: ShareImage }>();
    const activeUrl = useRef<string>(undefined);
    const draft = artwork && JSON.stringify(artwork);
    const key = source ? source + ':' + (revision ?? '') : (draft ?? '');
    useEffect(
        () => () => {
            if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
        },
        []
    );
    useEffect(() => {
        if (!source && !draft) return;
        const abort = new AbortController();
        async function load() {
            try {
                const blob = source
                    ? await fetch(source, {
                          cache: 'no-store',
                          credentials: 'omit',
                          signal: abort.signal
                      }).then((response) => {
                          if (!response.ok || response.headers.get('content-type') !== 'image/png')
                              throw new Error('PNG unavailable');
                          return response.blob();
                      })
                    : await draftPng(JSON.parse(draft!) as CardArtwork, format);
                if (abort.signal.aborted) return;
                const file = new File([blob], 'roastruth-' + format + '.png', { type: 'image/png' });
                const objectUrl = URL.createObjectURL(file);
                if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
                activeUrl.current = objectUrl;
                setResult({ key, image: { file, url: objectUrl } });
            } catch {
                if (!abort.signal.aborted) setResult({ key });
            }
        }
        void load();
        return () => abort.abort();
    }, [source, draft, key, format]);
    const current = result?.key === key ? result : undefined;
    return { image: current?.image, failed: Boolean(current && !current.image) };
}
