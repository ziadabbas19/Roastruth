import { ProfileContent, profileMetadata } from '@/features/replies/profile-content';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; linkId: string }> };

/** Older profile links by id keep working; their canonical address is /u/{username}. */
export async function generateMetadata({ params }: Props) {
    const { locale, linkId } = await params;
    return profileMetadata(locale, linkId);
}

export default function ProfilePage(props: Props) {
    return <ProfileContent {...props} />;
}
