import { NextRequest, NextResponse } from 'next/server';

export function GET(request: NextRequest) {
    const preferred = request.cookies.get('roastruth_locale')?.value;
    const browserLocale = request.headers.get('accept-language')?.split(',')[0]?.trim().toLowerCase();
    const locale = preferred === 'ar' || (!preferred && browserLocale?.startsWith('ar')) ? 'ar' : 'en';
    return new NextResponse(null, {
        status: 307,
        headers: { Location: '/' + locale, 'Cache-Control': 'private, no-store' }
    });
}
