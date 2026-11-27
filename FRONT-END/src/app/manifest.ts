import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Roastruth',
        short_name: 'Roastruth',
        start_url: '/',
        display: 'standalone',
        background_color: '#F5F7FA',
        theme_color: '#2563EB',
        icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }]
    };
}
