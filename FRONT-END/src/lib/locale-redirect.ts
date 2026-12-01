import { NextRequest, NextResponse } from 'next/server';
import { localeCookie, preferredLocale } from '@/i18n/locales';

/** Sends a link without a language to the visitor's language: /send/{id}, /profile/{id}. */
export function localeRedirect(request: NextRequest, path: string) {
    const locale = preferredLocale(
        request.cookies.get(localeCookie)?.value,
        request.headers.get('accept-language')
    );
    return new NextResponse(null, {
        status: 307,
        headers: { Location: '/' + locale + path, 'Cache-Control': 'private, no-store' }
    });
}
