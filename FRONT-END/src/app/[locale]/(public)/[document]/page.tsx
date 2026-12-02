import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { localizedAlternates } from '@/lib/site';

type Props = { params: Promise<{ locale: string; document: string }> };
async function resolve(params: Props['params']) {
    const { locale, document } = await params;
    const t = (locale === 'ar' ? ar : en).info;
    switch (document) {
        case 'about':
            return { title: t.about, copy: [t.about1, t.about2], draft: null };
        case 'privacy':
            return {
                title: t.privacy,
                copy: [t.privacy1, t.privacy2, t.privacy3, t.privacy5, t.privacy4],
                draft: t.draft
            };
        case 'guidelines':
            return { title: t.guidelines, copy: [t.guidelines1, t.guidelines2], draft: t.draft };
        default:
            notFound();
    }
}
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const page = await resolve(params);
    const { locale, document } = await params;
    return {
        title: page.title,
        description: page.copy[0],
        alternates: localizedAlternates(locale, `/${document}`)
    };
}
export default async function Document({ params }: Props) {
    const page = await resolve(params);
    return (
        <div className="container reading section">
            {page.draft && <p className="eyebrow">{page.draft}</p>}
            <h1>{page.title}</h1>
            {page.copy.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
            ))}
        </div>
    );
}
