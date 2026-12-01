import type { NextConfig } from 'next';
import { backendOrigin } from './src/lib/backend-origin';

const api = backendOrigin();

const config: NextConfig = {
    distDir: process.env.ROASTRUTH_E2E_BUILD === '1' ? 'build/playwright/next' : '.next',
    poweredByHeader: false,
    devIndicators: false,
    typedRoutes: false,
    // Render social tags in the initial HTML for capable browsers and limited crawlers alike.
    htmlLimitedBots: /.*/,
    async rewrites() {
        return api ? [{ source: '/api/:path*', destination: api + '/api/:path*' }] : [];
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
                    { key: 'Permissions-Policy', value: 'web-share=(self)' },
                    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }
                ]
            },
            ...[
                'app/:path*',
                'admin/:path*',
                'duo/:path*',
                'people/:path*',
                'card/:path*',
                'login',
                'register'
            ].map((path) => ({
                source: '/:locale/' + path,
                headers: privateHeaders
            })),
            // Q&A images set their own revalidating cache headers.
            ...['profile/:path*', 'reply/:id', 'r/:slug'].map((path) => ({
                source: '/:locale/' + path,
                headers: privateHeaders
            })),
            ...['/duo/:path*', '/:locale/duo/:path*'].map((source) => ({
                source,
                headers: [...privateHeaders, { key: 'Referrer-Policy', value: 'no-referrer' }]
            })),
            { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
            // Profile images set their own private, revalidated caching; every other API answer is never stored.
            {
                source: '/api/:path((?!(?:users|me/profile|admin/users)/(?:[^/]+/)?(?:avatar|cover)/).*)',
                headers: [{ key: 'Cache-Control', value: 'private, no-store' }]
            }
        ];
    }
};

export default config;
