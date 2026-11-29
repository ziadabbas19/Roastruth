import type { Metadata } from 'next';
import Explore from '@/features/library/explore';
import { publicCategories, publicQuestions } from '@/lib/public-data';
import { localizedAlternates } from '@/lib/site';

type Props = {
    params: Promise<{ locale: string }>;
    searchParams: Promise<{ category?: string | string[] }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale } = await params;
    return {
        title: locale === 'ar' ? 'استكشف الأسئلة' : 'Explore questions',
        alternates: localizedAlternates(locale, '/explore')
    };
}

export default async function Page({ searchParams }: Props) {
    const { category } = await searchParams;
    // The first page is rendered on the server; the client takes over for filters and paging.
    const initial = await Promise.all([
        publicCategories(),
        publicQuestions(typeof category === 'string' ? category.slice(0, 80) : undefined)
    ])
        .then(([categories, questions]) =>
            categories && questions ? { categories: categories.categories, questions } : undefined
        )
        .catch(() => undefined);
    return <Explore initial={initial} />;
}
