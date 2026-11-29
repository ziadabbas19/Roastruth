export function publicOrigin() {
    const url = new URL(
        process.env.ROASTRUTH_PUBLIC_ORIGIN ||
            (process.env.NODE_ENV === 'production' ? 'https://roastruth.com' : 'http://localhost:3000')
    );
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== url.href.slice(0, -1)) {
        throw new Error('ROASTRUTH_PUBLIC_ORIGIN must be an HTTP(S) origin.');
    }
    return url.origin;
}

export function localizedAlternates(locale: string, path = '') {
    return {
        canonical: `/${locale}${path}`,
        languages: { en: `/en${path}`, ar: `/ar${path}`, 'x-default': `/en${path}` }
    };
}
