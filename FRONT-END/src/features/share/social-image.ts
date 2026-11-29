import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { backendOrigin } from '@/lib/backend-origin';
import { logoFile, type CardFormat } from '@/features/studio/card';

export const imageHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export function imageFormat(request: Request): CardFormat | null {
    const format = new URL(request.url).searchParams.get('format') ?? 'landscape';
    return format === 'story' || format === 'square' || format === 'landscape' || format === 'social'
        ? format
        : null;
}

export async function socialLogo(color: string) {
    return (
        'data:image/svg+xml;base64,' +
        (await readFile(join(process.cwd(), 'public', logoFile(color)), 'base64'))
    );
}

export async function publicCardMedia(path: string) {
    const response = await fetch(new URL('/api/' + path, backendOrigin()), {
        cache: 'no-store',
        signal: AbortSignal.timeout(6500)
    });
    return response.ok
        ? 'data:image/webp;base64,' + Buffer.from(await response.arrayBuffer()).toString('base64')
        : undefined;
}

export async function pngResponse(svg: string) {
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    return new Response(new Uint8Array(png), { headers: { ...imageHeaders, 'Content-Type': 'image/png' } });
}
