import { notFound, redirect } from 'next/navigation';
import PublicQuestion from '@/features/studio/answer';
import { RecordVisit } from '@/features/visits/record-visit';
import { publicAddress, publicPrompt } from '@/lib/public-data';
import { label } from '@/features/library/types';
import { socialMetadata } from '@/features/share/social-metadata';
type Props = { params: Promise<{ locale: string; handle: string; prompt: string[] }> };
export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: Props) {
    const { locale, handle, prompt } = await params;
    const p = await publicPrompt(handle, prompt.join('/'));
    if (!p) return { robots: { index: false }, openGraph: null, twitter: null };
    const url = '/' + encodeURIComponent(p.handle) + '/' + p.path;
    const title = label(p.snapshot.question, locale);
    return {
        ...socialMetadata({
            title,
            description: label(p.snapshot.category, locale),
            url,
            image: {
                url: '/' + locale + '/card' + url + '?format=social',
                width: 1200,
                height: 630,
                alt: title
            }
        }),
        alternates: { canonical: url }
    };
}
export default async function Page({ params }: Props) {
    const { handle, prompt } = await params;
    const p = await publicPrompt(handle, prompt.join('/'));
    if (!p) notFound();
    if (handle !== p.handle) redirect('/' + encodeURIComponent(p.handle) + '/' + p.path);
    const profile = p.design.username ? await publicAddress(p.handle) : null;
    return (
        <div className="container section">
            <PublicQuestion
                q={p.snapshot}
                author={profile?.profilePublic ? p.handle : undefined}
                endpoint={'/studio/p/' + encodeURIComponent(p.handle) + '/' + p.path}
                canonicalPath={'/' + encodeURIComponent(p.handle) + '/' + p.path}
            />
            <RecordVisit link={{ handle: p.handle, prompt: p.path }} />
        </div>
    );
}
