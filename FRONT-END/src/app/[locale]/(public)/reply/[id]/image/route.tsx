import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { publicReply } from '@/lib/public-data';
import { brandLogo } from '@/lib/brand-assets';
import { isLocale } from '@/i18n/locales';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const logoPath = join(process.cwd(), 'public', brandLogo.dark.slice(1));

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string; locale: string }> }
) {
    const { id, locale } = await params;
    if (!isLocale(locale) || !(await publicReply(id))) return new Response(null, { status: 404, headers });
    const logo = await readFile(logoPath, 'base64');
    const width = 610;
    const height = Math.round((width * brandLogo.height) / brandLogo.width);
    return new ImageResponse(
        <div
            style={{
                width: '100%',
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: '#141011'
            }}
        >
            {/* Satori draws the local vector directly into the PNG. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`data:image/svg+xml;base64,${logo}`} width={width} height={height} alt="Roastruth" />
        </div>,
        { width: 1200, height: 630, headers }
    );
}
