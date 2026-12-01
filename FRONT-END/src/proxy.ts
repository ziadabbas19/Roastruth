import { NextRequest, NextResponse } from 'next/server';
import { isLocale, localeCookie, preferredLocale } from '@/i18n/locales';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { adminHostHeader, adminHostMark, adminOrigin, isAdminHost, markedForAdminHost } from '@/lib/site';

// Sonner inserts an empty style element before adding its exact stylesheet.
const emptyStyle = "'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU='";
const toastStyles = "'sha256-StEaX+se6YS7pqjzrzMIA0KaX9zF/8zAhvQXZAe5epY='";

/** single: no admin host configured; main or admin: which of the two hosts this request is for. */
type Host = 'single' | 'main' | 'admin';
const hostOf = (request: NextRequest): Host =>
    !adminOrigin() ? 'single' : isAdminHost(request.headers.get('host')) ? 'admin' : 'main';

const privateHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
/** The admin host serves the console, sign-in and only the APIs they call. */
const adminApi =
    /^\/api\/(?:admin(?:\/|$)|auth\/(?:options|login|refresh|logout|email\/(?:otp|reset)(?:\/complete)?)$)/i;

function apiAllowed({ method, nextUrl: { pathname } }: NextRequest, host: Host) {
    if (host === 'single') return true;
    if (host === 'main') return !/^\/api\/admin(?:\/|$)/i.test(pathname);
    // The session refresh checks access through the profile.
    return adminApi.test(pathname) || (method === 'GET' && pathname === '/api/me/profile');
}

const visitorLocale = (request: NextRequest) =>
    preferredLocale(request.cookies.get(localeCookie)?.value, request.headers.get('accept-language'));

/** Redirects within the admin host; the proxy needs an absolute location. */
function adminRedirect(path: string) {
    return NextResponse.redirect(new URL(path, adminOrigin()), { status: 307, headers: privateHeaders });
}

function apiProxy(request: NextRequest, host: Host) {
    if (!apiAllowed(request, host))
        return NextResponse.json({ error: 'Route not found.' }, { status: 404, headers: privateHeaders });
    const headers = new Headers(request.headers);
    const proof = headers.get('x-roastruth-ingress-proof') || '';
    const secret = process.env.TRUSTED_INGRESS_SECRET;
    const connecting = headers.get('cf-connecting-ip') || '';
    const ip =
        secret &&
        Buffer.byteLength(proof) === Buffer.byteLength(secret) &&
        timingSafeEqual(Buffer.from(proof), Buffer.from(secret)) &&
        isIP(connecting)
            ? connecting
            : '-';
    for (const key of [
        'x-roastruth-edge-ip',
        'x-roastruth-edge-time',
        'x-roastruth-edge-proof',
        'x-roastruth-ingress-proof'
    ])
        headers.delete(key);
    const proxySecret = process.env.TRUSTED_PROXY_SECRET;
    if (proxySecret) {
        const time = String(Date.now());
        const signature = createHmac('sha256', Buffer.from(proxySecret, 'base64url'))
            .update([request.method, request.nextUrl.pathname, ip, time].join('\n'))
            .digest('base64url');
        headers.set('x-roastruth-edge-ip', ip);
        headers.set('x-roastruth-edge-time', time);
        headers.set('x-roastruth-edge-proof', signature);
    }
    const response = NextResponse.next({ request: { headers } });
    if (host === 'admin') response.headers.set('X-Robots-Tag', privateHeaders['X-Robots-Tag']);
    return response;
}

export function proxy(request: NextRequest) {
    const host = hostOf(request);
    const { pathname } = request.nextUrl;
    const [, first, ...segments] = pathname.split('/');
    if (first === 'api') return apiProxy(request, host);
    // A rewrite Next.js serves as a second request: the first pass already handled it.
    if (markedForAdminHost(request.headers)) return NextResponse.next();
    let rewrite: URL | undefined;
    if (host === 'admin') {
        // Not the installable app, and never indexed.
        if (pathname === '/robots.txt')
            return new NextResponse('User-agent: *\nDisallow: /\n', {
                headers: { 'Content-Type': 'text/plain', ...privateHeaders }
            });
        if (first.includes('.')) return new NextResponse(null, { status: 404, headers: privateHeaders });
        if (!isLocale(first))
            return adminRedirect(
                '/' + visitorLocale(request) + (first ? pathname : '') + request.nextUrl.search
            );
        // Clean paths: /en/users is the console page /en/admin/users.
        if (segments[0] === 'admin') return adminRedirect(['', first, ...segments.slice(1)].join('/'));
        if (segments[0] !== 'login') {
            rewrite = new URL(request.url);
            rewrite.pathname = ['', first, 'admin', ...segments].join('/').replace(/\/$/, '');
        }
    } else if (!isLocale(first)) {
        if (
            !first ||
            /^(?:api|_next|send|profile|covers|brands|licenses|static|auth|admin|app|socket)$/i.test(first) ||
            first.includes('.')
        )
            return NextResponse.next();
        const lang = visitorLocale(request);
        rewrite = new URL(request.url);
        // /u/{username} is the profile. Usernames have at least three characters, so none is "u".
        rewrite.pathname =
            first === 'duo' || first === 'u'
                ? '/' + lang + '/' + first + '/' + segments.join('/')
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
        'frame-src https://challenges.cloudflare.com',
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'"
    ].join('; ');
    const headers = new Headers(request.headers);
    headers.delete('x-roastruth-return');
    headers.delete(adminHostHeader);
    if (host === 'admin') headers.set(adminHostHeader, adminHostMark());
    if (/^\/(en|ar)\/app\/(studio|duo|explore)$/.test(request.nextUrl.pathname)) {
        headers.set('x-roastruth-return', request.nextUrl.pathname + request.nextUrl.search.slice(0, 512));
    }
    headers.set('x-roastruth-nonce', nonce);
    headers.set('Content-Security-Policy', policy);
    const response = rewrite
        ? NextResponse.rewrite(rewrite, { request: { headers } })
        : NextResponse.next({ request: { headers } });
    if (rewrite || host === 'admin') {
        for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
        if (host !== 'admin') response.headers.set('Referrer-Policy', 'no-referrer');
    }
    response.headers.set('Content-Security-Policy', policy);
    // Browsing /ar or /en saves that language, so short links such as /{handle} keep it.
    // Pages only: image and card responses stay free of cookies, so they remain cacheable.
    if (
        host !== 'admin' &&
        isLocale(first) &&
        request.headers.get('accept')?.includes('text/html') &&
        request.cookies.get(localeCookie)?.value !== first
    )
        response.cookies.set(localeCookie, first, {
            path: '/',
            sameSite: 'lax',
            maxAge: 31536000,
            secure: request.nextUrl.protocol === 'https:'
        });
    return response;
}

export const config = {
    matcher: [
        '/api/((?!realtime).*)',
        '/((?!_next/|api/|.*\\..*).*)',
        // Every localized page, dotted paths included, so the admin host header cannot be forged.
        '/:locale(en|ar)/:path*',
        // Served differently on the admin host.
        '/(robots.txt|sw.js|manifest.webmanifest)'
    ]
};
