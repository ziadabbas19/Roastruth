import { NextRequest, NextResponse } from 'next/server';
import { hasSession } from '@/lib/site';
import { localeCookie, preferredLocale } from '@/i18n/locales';

export function GET(request: NextRequest) {
    const locale = preferredLocale(
        request.cookies.get(localeCookie)?.value,
        request.headers.get('accept-language')
    );
    return new NextResponse(null, {
        status: 307,
        headers: {
            Location: '/' + locale + (hasSession(request.cookies) ? '/app' : ''),
            'Cache-Control': 'private, no-store'
        }
    });
}
