function httpOrigin(value: string, name: string) {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== url.href.slice(0, -1)) {
        throw new Error(name + ' must be an HTTP(S) origin.');
    }
    return url.origin;
}

export function publicOrigin() {
    return httpOrigin(
        process.env.ROASTRUTH_PUBLIC_ORIGIN ||
            (process.env.NODE_ENV === 'production' ? 'https://roastruth.com' : 'http://localhost:3000'),
        'ROASTRUTH_PUBLIC_ORIGIN'
    );
}

/** The separate admin console origin. Unset keeps the console at /{locale}/admin. */
export function adminOrigin() {
    const value = process.env.ADMIN_ORIGIN;
    return value ? httpOrigin(value, 'ADMIN_ORIGIN') : undefined;
}

/** Whether a request's Host header names the admin host. Only the proxy sees the browser's Host. */
export function isAdminHost(host: string | null) {
    const admin = adminOrigin();
    return Boolean(admin && host === new URL(admin).host);
}

/** Set by the proxy on admin host requests. Its value is random per process, so clients can't forge it. */
export const adminHostHeader = 'x-roastruth-admin-host';
const markKey = Symbol.for('roastruth.adminHostMark');
export function adminHostMark() {
    const store = globalThis as typeof globalThis & { [markKey]?: string };
    return (store[markKey] ??= crypto.randomUUID());
}
export const markedForAdminHost = (headers: { get(name: string): string | null }) =>
    headers.get(adminHostHeader) === adminHostMark();

export function localizedAlternates(locale: string, path = '') {
    return {
        canonical: `/${locale}${path}`,
        languages: { en: `/en${path}`, ar: `/ar${path}`, 'x-default': `/en${path}` }
    };
}

/**
 * Whether the request carries a session cookie. It only picks what to show, such as "Open app"
 * instead of sign-in; the API still checks every request.
 */
export const hasSession = (cookies: { has(name: string): boolean }) =>
    cookies.has('__Host-rt_refresh') || cookies.has('rt_refresh');
