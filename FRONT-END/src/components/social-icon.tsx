import { Globe } from 'lucide-react';
import type { SocialField } from '@/lib/api';

export const platforms = {
    facebookUrl: { title: 'Facebook', asset: 'facebook' },
    xUrl: { title: 'X', asset: 'x-twitter' },
    instagramUrl: { title: 'Instagram', asset: 'instagram' },
    snapchatUrl: { title: 'Snapchat', asset: 'snapchat' }
} as const;

export function SocialIcon({ field }: { field: SocialField | 'whatsapp' }) {
    if (field === 'websiteUrl') return <Globe size={19} aria-hidden="true" />;
    const asset = field === 'whatsapp' ? field : platforms[field].asset;
    return (
        // Preserve the original local brand artwork and license notice.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="social-icon" src={`/brands/${asset}.svg`} alt="" width={19} height={19} />
    );
}
