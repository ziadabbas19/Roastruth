import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: '*',
            allow: '/',
            disallow: [
                '/api/',
                '/en/app',
                '/ar/app',
                '/en/login',
                '/ar/login',
                '/en/register',
                '/ar/register',
                '/en/send/',
                '/ar/send/'
            ]
        }
    };
}
