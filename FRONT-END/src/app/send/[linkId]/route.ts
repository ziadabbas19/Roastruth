import { NextRequest, NextResponse } from 'next/server';
import { localeCookie, preferredLocale } from '@/i18n/locales';

export async function GET(request: NextRequest, context: { params: Promise<{ linkId: string }> }) {
    const { linkId } = await context.params;
    const locale = preferredLocale(
        request.cookies.get(localeCookie)?.value,
        request.headers.get('accept-language')
    );
    return new NextResponse(null, {
        status: 307,
        headers: {
            Location: '/' + locale + '/send/' + encodeURIComponent(linkId),
            'Cache-Control': 'private, no-store'
        }
    });
}
