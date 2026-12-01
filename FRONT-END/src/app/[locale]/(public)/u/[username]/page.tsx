import { notFound, redirect } from 'next/navigation';
import { ProfileContent, profileMetadata } from '@/features/replies/profile-content';
import { profileByName } from '@/lib/public-data';
import { profilePath } from '@/lib/links';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; username: string }> };

export async function generateMetadata({ params }: Props) {
    const { locale, username } = await params;
    return profileMetadata(locale, (await profileByName(decodeURIComponent(username)))?.publicLinkId);
}

/** The short profile link, /u/{username}. Other spellings and earlier names go to the current one. */
export default async function ShortProfile({ params }: Props) {
    const { locale, username } = await params;
    const found = await profileByName(decodeURIComponent(username));
    if (!found) notFound();
    if (decodeURIComponent(username) !== found.username) redirect(profilePath(found.username));
    return <ProfileContent params={Promise.resolve({ locale, linkId: found.publicLinkId })} />;
}
