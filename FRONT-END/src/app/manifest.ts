import type { MetadataRoute } from 'next';
import { brandColor, brandIcons } from '@/lib/brand-assets';

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Roastruth',
        short_name: 'Roastruth',
        id: '/',
        scope: '/',
        start_url: '/',
        display: 'standalone',
        background_color: '#F7F2E9',
        theme_color: brandColor,
        icons: [
            { src: brandIcons.app, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: brandIcons.small, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: brandIcons.large, sizes: '512x512', type: 'image/png', purpose: 'any' }
        ]
    };
}
