import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicProfileFeed } from '@/features/replies/public-feed';
import { publicFeed, publicProfile } from '@/lib/public-data';
import { brandSocialImage } from '@/lib/brand-assets';
import { isLocale } from '@/i18n/locales';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; linkId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, linkId } = await params;
    const t = locale === 'ar' ? ar : en;
    const data = isLocale(locale) && (await publicProfile(linkId));
    const title = data ? data.profile.displayName || data.profile.username : t.send.profileTitle;
    return {
        title,
        robots: { index: false, follow: false },
        openGraph: data ? { title, type: 'website', images: [brandSocialImage] } : null
    };
}

export default async function ProfilePage({ params }: Props) {
    const { linkId, locale } = await params;
    if (!isLocale(locale)) notFound();
    const [data, feed, jar] = await Promise.all([publicProfile(linkId), publicFeed(linkId), cookies()]);
    const mayOwn = jar.has('rt_refresh') || jar.has('__Host-rt_refresh');
    if (!data || !feed) notFound();
    return (
        <div className="container social-flow">
            <PublicIdentity locale={locale} profile={data.profile} linkId={linkId} mayOwn={mayOwn} />
            <PublicProfileFeed initial={feed} profile={{ ...data.profile, publicLinkId: linkId }} />
        </div>
    );
}
