import { brandSocialImage } from '@/lib/brand-assets';
import { notFound, redirect } from 'next/navigation';
import { publicAddress } from '@/lib/public-data';
import PublicMessage from '@/features/messages/public-message';
import { ProfileContent } from '@/features/replies/profile-content';
type Props = { params: Promise<{ locale: string; handle: string }> };
export async function generateMetadata({ params }: Props) {
    const { handle } = await params;
    const addr = await publicAddress(handle);
    return {
        openGraph: addr
            ? { url: '/' + encodeURIComponent(addr.publicHandle), images: [brandSocialImage] }
            : null,
        alternates: addr ? { canonical: '/' + encodeURIComponent(addr.publicHandle) } : undefined,
        robots: { index: false, follow: false }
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
