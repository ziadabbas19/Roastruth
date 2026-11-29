'use client';

import { useEffect, useRef, useState } from 'react';
import { imageSizes } from '@/features/replies/card-templates';
import type { Format } from '@/features/studio/card';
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

async function draftPng(svg: string, format: Format) {
    const image = new Image();
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = imageSizes[format];
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG unavailable');
    context.drawImage(image, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('PNG unavailable');
    return blob;
}

export function useCardFile(
    source: string | undefined,
    svg: string | undefined,
    format: Format,
    revision?: string
) {
    const [result, setResult] = useState<{ key: string; image?: ShareImage }>();
    const activeUrl = useRef<string>(undefined);
    const key = source ? source + ':' + (revision ?? '') : (svg ?? '');
    useEffect(
        () => () => {
            if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
        },
        []
    );
    useEffect(() => {
        if (!source && !svg) return;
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
                    : await draftPng(svg!, format);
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
    }, [source, svg, key, format]);
    const current = result?.key === key ? result : undefined;
    return { image: current?.image, failed: Boolean(current && !current.image) };
}
