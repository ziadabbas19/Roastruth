import { NextRequest, NextResponse } from 'next/server';
import { isLocale } from '@/i18n/locales';

// Sonner inserts an empty style element before adding its exact stylesheet.
const emptyStyle = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";
const toastStyles = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

export function proxy(request: NextRequest) {
    const [, first, ...segments] = request.nextUrl.pathname.split('/');
    let rewrite: URL | undefined;
    if (!isLocale(first)) {
        if (
            !first ||
            /^(?:api|_next|send|covers|brands|licenses|static|auth|admin|app|socket)$/i.test(first) ||
            first.includes('.')
        )
            return NextResponse.next();
        const preferred = request.cookies.get('roastruth_locale')?.value;
        const lang =
            preferred === 'ar' ||
            (!preferred && request.headers.get('accept-language')?.toLowerCase().startsWith('ar'))
                ? 'ar'
                : 'en';
        rewrite = new URL(request.url);
        rewrite.pathname =
            first === 'duo'
                ? '/' + lang + '/duo/' + segments.join('/')
                : '/' + lang + '/people/' + [first, ...segments].join('/');
    }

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
    headers.delete('x-roastruth-return');
    if (/^\/(en|ar)\/app\/(studio|duo|explore)$/.test(request.nextUrl.pathname)) {
        headers.set('x-roastruth-return', request.nextUrl.pathname + request.nextUrl.search.slice(0, 512));
    }
    headers.set('x-roastruth-nonce', nonce);
    headers.set('Content-Security-Policy', policy);
    const response = rewrite
        ? NextResponse.rewrite(rewrite, { request: { headers } })
        : NextResponse.next({ request: { headers } });
    if (rewrite) {
        response.headers.set('Cache-Control', 'private, no-store');
        response.headers.set('Referrer-Policy', 'no-referrer');
        response.headers.set('X-Robots-Tag', 'noindex, nofollow');
    }
    response.headers.set('Content-Security-Policy', policy);
    return response;
}

export const config = {
    matcher: ['/((?!_next/|api/|.*\\..*).*)']
};
