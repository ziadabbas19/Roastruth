import type { NextConfig } from 'next';

const api = process.env.BACKEND_API_URL;
if (api) {
    const url = new URL(api);
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== api) {
        throw new Error('BACKEND_API_URL must be an HTTP(S) origin.');
    }
}

const config: NextConfig = {
    distDir: process.env.ROASTRUTH_E2E_BUILD === '1' ? 'build/playwright/next' : '.next',
    poweredByHeader: false,
    devIndicators: false,
    typedRoutes: false,
    async rewrites() {
        if (!api && process.env.NODE_ENV === 'production') return [];
        return [{ source: '/api/:path*', destination: (api || 'http://127.0.0.1:9000') + '/api/:path*' }];
    },
    async headers() {
        const privateHeaders = [
            { key: 'Cache-Control', value: 'private, no-store' },
            { key: 'X-Robots-Tag', value: 'noindex, nofollow' }
        ];
        return [
            {
                source: '/:path*',
                headers: [
                    { key: 'X-Frame-Options', value: 'DENY' },
                    { key: 'X-Content-Type-Options', value: 'nosniff' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
                ]
            },
            ...['app/:path*', 'login', 'register'].map((path) => ({
                source: '/:locale/' + path,
                headers: privateHeaders
            })),
            ...['profile/:path*', 'reply/:path*'].map((path) => ({
                source: '/:locale/' + path,
                headers: privateHeaders
            })),
            { source: '/api/:path*', headers: [{ key: 'Cache-Control', value: 'private, no-store' }] }
        ];
    }
};

export default config;
