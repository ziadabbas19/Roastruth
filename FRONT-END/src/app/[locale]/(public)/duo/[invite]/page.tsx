import { notFound } from 'next/navigation';
import { Invitation } from '@/features/studio/duo';
export const metadata = { title: 'Roastruth Duo', robots: { index: false, follow: false }, openGraph: null };
export default async function Page({ params }: { params: Promise<{ invite: string }> }) {
    const { invite } = await params;
    if (!/^[\w-]{43}$/.test(invite)) notFound();
    return (
        <div className="container section">
            <Invitation token={invite} />
        </div>
    );
}
