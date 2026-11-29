import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cardSvg, type Format } from '@/features/studio/card';
import { luminance } from '@/features/replies/card-templates';
import { publicPrompt } from '@/lib/public-data';
import { publicOrigin } from '@/lib/site';
import { backendOrigin } from '@/lib/backend-origin';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
async function media(path: string) {
    const res = await fetch(new URL('/api/' + path, backendOrigin()), { cache: 'no-store' });
    return res.ok
        ? 'data:image/webp;base64,' + Buffer.from(await res.arrayBuffer()).toString('base64')
        : undefined;
}
export async function GET(
    request: Request,
    { params }: { params: Promise<{ locale: string; handle: string; prompt: string[] }> }
) {
    const { locale, handle, prompt } = await params;
    const p = await publicPrompt(handle, prompt.join('/'));
    if (!p) return new Response(null, { status: 404, headers });
    const raw = new URL(request.url).searchParams.get('format') || 'landscape';
    if (!['story', 'square', 'landscape'].includes(raw)) return new Response(null, { status: 400, headers });
    const file = luminance(p.design.color) > 0.24 ? 'logo-navbar-light.svg' : 'logo-navbar-dark.svg';
    const logo =
        'data:image/svg+xml;base64,' + (await readFile(join(process.cwd(), 'public', file), 'base64'));
    const background = p.backgroundId
        ? await media('studio/p/' + encodeURIComponent(p.handle) + '/' + p.path + '/background')
        : undefined;
    const avatar =
        p.avatarKey && p.avatarLink
            ? await media('users/' + p.avatarLink + '/avatar/' + p.avatarKey)
            : undefined;
    const svg = cardSvg({
        question: p.snapshot,
        design: p.design,
        format: raw as Format,
        locale,
        url: publicOrigin() + '/' + encodeURIComponent(p.handle) + '/' + p.path,
        handle: p.handle,
        logo,
        background,
        avatar
    });
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    return new Response(new Uint8Array(png), { headers: { ...headers, 'Content-Type': 'image/png' } });
}
