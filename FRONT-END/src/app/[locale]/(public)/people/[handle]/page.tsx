import { brandSocialImage } from '@/lib/brand-assets';
import { anonymousCard } from '@/features/share/personal-card';
import { socialMetadata } from '@/features/share/social-metadata';
import { label } from '@/features/library/types';
import { notFound, redirect } from 'next/navigation';
import { preload } from 'react-dom';
import { avatarPath } from '@/lib/api';
import { publicAddress } from '@/lib/public-data';
import PublicMessage from '@/features/messages/public-message';
import { RecordVisit } from '@/features/visits/record-visit';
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
/** A message link: send-only. The profile is a separate page, linked when it is public. */
export default async function MessageLink({ params }: Props) {
    const { handle } = await params;
    const addr = await publicAddress(handle);
    if (!addr) notFound();
    if (handle !== addr.publicHandle) redirect('/' + encodeURIComponent(addr.publicHandle));
    // The avatar starts with the page instead of after the scripts.
    if (addr.avatarKey)
        preload(avatarPath(addr.avatarKey, addr.publicLinkId), { as: 'image', fetchPriority: 'high' });
    return (
        <>
            <PublicMessage address={addr} />
            <RecordVisit link={{ handle: addr.publicHandle }} />
        </>
    );
}
