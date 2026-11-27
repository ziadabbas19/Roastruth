import { NextRequest, NextResponse } from 'next/server';
import { isLocale } from '@/i18n/locales';

// Sonner inserts an empty style element before adding its exact stylesheet.
const emptyStyle = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";
const toastStyles = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

export function proxy(request: NextRequest) {
    const locale = request.nextUrl.pathname.split('/')[1];
    if (!isLocale(locale)) return NextResponse.next();

    const nonce = btoa(crypto.randomUUID());
    const policy = [
        "default-src 'self'",
        "script-src 'self' 'nonce-" +
            nonce +
            "' 'strict-dynamic'" +
            (process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''),
        "style-src 'self' 'nonce-" + nonce + "' " + emptyStyle + ' ' + toastStyles,
        "img-src 'self' data: blob:",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'"
    ].join('; ');
    const headers = new Headers(request.headers);
    headers.set('x-roastruth-nonce', nonce);
    headers.set('Content-Security-Policy', policy);
    const response = NextResponse.next({ request: { headers } });
    response.headers.set('Content-Security-Policy', policy);
    return response;
}

export const config = {
    matcher: ['/en/:path*', '/ar/:path*']
};
