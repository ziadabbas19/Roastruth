import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicProfileFeed } from '@/features/replies/public-feed';
import { RecordVisit } from '@/features/visits/record-visit';
import { publicFeed, publicProfile } from '@/lib/public-data';
import { isLocale } from '@/i18n/locales';
import { brandSocialImage } from '@/lib/brand-assets';
import { profilePath } from '@/lib/links';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { hasSession } from '@/lib/site';

type Props = { params: Promise<{ locale: string; linkId: string }> };

/** Page metadata for a public profile; its canonical address is /u/{username}. */
export async function profileMetadata(locale: string, linkId: string | undefined): Promise<Metadata> {
    const t = locale === 'ar' ? ar : en;
    const data = isLocale(locale) && linkId ? await publicProfile(linkId) : null;
    const title = data ? data.profile.displayName || data.profile.username : t.send.profileTitle;
    const alternates = data ? { canonical: profilePath(data.profile.username) } : undefined;
    return {
        title,
        alternates,
        robots: { index: false, follow: false },
        openGraph: alternates
            ? { title, type: 'website', url: alternates.canonical, images: [brandSocialImage(locale)] }
            : null
    };
}
export async function ProfileContent({ params }: Props) {
    const { linkId, locale } = await params;
    if (!isLocale(locale)) notFound();
    const [data, feed, jar] = await Promise.all([publicProfile(linkId), publicFeed(linkId), cookies()]);
    const mayOwn = hasSession(jar);
    if (!data || !feed) notFound();
    return (
        <div className="container social-flow">
            <PublicIdentity locale={locale} profile={data.profile} linkId={linkId} mayOwn={mayOwn} />
            <PublicProfileFeed initial={feed} profile={{ ...data.profile, publicLinkId: linkId }} />
            <RecordVisit link={{ profile: linkId }} />
        </div>
    );
}
