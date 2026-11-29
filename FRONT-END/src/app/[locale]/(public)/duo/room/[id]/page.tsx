import { DuoRoom } from '@/features/studio/duo';
export const metadata = { title: 'Roastruth Duo', robots: { index: false, follow: false }, openGraph: null };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    return (
        <div className="container section">
            <DuoRoom id={(await params).id} guest />
        </div>
    );
}
