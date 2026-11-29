import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PublicMessage from '@/features/messages/public-message';
import { brandSocialImage } from '@/lib/brand-assets';
import { isPublicLink } from '@/lib/links';
import { publicProfile } from '@/lib/public-data';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

type Props = { params: Promise<{ locale: string; linkId: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, linkId } = await params;
    const t = locale === 'ar' ? ar.send : en.send;
    const visible = await publicProfile(linkId);
    const alternates = visible
        ? { canonical: '/' + encodeURIComponent(visible.profile.publicHandle) }
        : undefined;
    return {
        title: t.kicker,
        description: t.intro,
        alternates,
        robots: { index: false, follow: false },
        openGraph: alternates
            ? {
                  title: t.kicker,
                  description: t.intro,
                  type: 'website',
                  url: alternates.canonical,
                  images: [brandSocialImage(locale)]
              }
            : null
    };
}
export default async function SendPage({ params }: Props) {
    const { linkId } = await params;
    if (!isPublicLink(linkId)) notFound();
    return <PublicMessage id={linkId} />;
}
