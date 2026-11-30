import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
    return {
        rules: {
            userAgent: '*',
            allow: '/',
            disallow: [
                '/api/',
                '/duo/',
                '/en/duo/',
                '/ar/duo/',
                '/en/app',
                '/ar/app',
                '/en/admin',
                '/ar/admin',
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
