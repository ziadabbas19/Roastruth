import type { Metadata } from 'next';
import { ProfileContent } from '@/features/replies/profile-content';
import { publicProfile } from '@/lib/public-data';
import { brandSocialImage } from '@/lib/brand-assets';
import { isLocale } from '@/i18n/locales';
import { profilePath } from '@/lib/links';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; linkId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, linkId } = await params;
    const t = locale === 'ar' ? ar : en;
    const data = isLocale(locale) && (await publicProfile(linkId));
    const title = data ? data.profile.displayName || data.profile.username : t.send.profileTitle;
    const alternates = data ? { canonical: profilePath(linkId) } : undefined;
    return {
        title,
        alternates,
        robots: { index: false, follow: false },
        openGraph: alternates
            ? { title, type: 'website', url: alternates.canonical, images: [brandSocialImage(locale)] }
            : null
    };
}

export default function ProfilePage(props: Props) {
    return <ProfileContent {...props} />;
}
