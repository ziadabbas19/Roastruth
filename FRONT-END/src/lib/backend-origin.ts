export function backendOrigin() {
    const api = process.env.BACKEND_API_URL;
    if (!api) return process.env.NODE_ENV === 'production' ? undefined : 'http://127.0.0.1:9000';
    const url = new URL(api);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== api) {
        throw new Error('BACKEND_API_URL must be an HTTP(S) origin.');
    }
    return url.origin;
}
