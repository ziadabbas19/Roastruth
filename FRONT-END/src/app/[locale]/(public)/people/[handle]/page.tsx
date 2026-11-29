import { brandSocialImage } from '@/lib/brand-assets';
import { anonymousCard } from '@/features/share/personal-card';
import { socialMetadata } from '@/features/share/social-metadata';
import { label } from '@/features/library/types';
import { notFound, redirect } from 'next/navigation';
import { publicAddress } from '@/lib/public-data';
import PublicMessage from '@/features/messages/public-message';
import { ProfileContent } from '@/features/replies/profile-content';
type Props = { params: Promise<{ locale: string; handle: string }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
    const { locale, handle } = await params;
    const addr = await publicAddress(handle);
    const robots = { index: false, follow: false };
    if (!addr) return { robots, openGraph: null, twitter: null };
    const url = '/' + encodeURIComponent(addr.publicHandle);
    const title = label(anonymousCard.category, locale);
    const description = label(anonymousCard.question, locale);
    return {
        ...(addr.receiveMessages
            ? socialMetadata({
                  title,
                  description,
                  url,
                  image: {
                      url: '/' + locale + '/card' + url + '?format=social',
                      width: 1200,
                      height: 630,
                      alt: description
                  }
              })
            : { openGraph: { url, images: [brandSocialImage(locale)] } }),
        alternates: { canonical: url },
        robots
    };
}
export default async function PublicAddress({ params }: Props) {
    const { handle, locale } = await params;
    const addr = await publicAddress(handle);
    if (!addr) notFound();
    if (handle !== addr.publicHandle) redirect('/' + encodeURIComponent(addr.publicHandle));
    const composer = (
        <div id="send-message">
            <PublicMessage id={addr.publicLinkId} embedded={addr.profilePublic} />
        </div>
    );
    return addr.profilePublic ? (
        <ProfileContent params={Promise.resolve({ locale, linkId: addr.publicLinkId })} composer={composer} />
    ) : (
        composer
    );
}
