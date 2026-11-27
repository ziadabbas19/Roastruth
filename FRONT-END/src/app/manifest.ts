import type { MetadataRoute } from 'next';
import { brandIcons } from '@/lib/brand-assets';

export default function manifest(): MetadataRoute.Manifest {
    return {
        name: 'Roastruth',
        short_name: 'Roastruth',
        start_url: '/',
        display: 'standalone',
        background_color: '#F5F7FA',
        theme_color: '#2563EB',
        icons: [
            { src: brandIcons.app, sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
            { src: brandIcons.small, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: brandIcons.large, sizes: '512x512', type: 'image/png', purpose: 'any' }
        ]
    };
}
