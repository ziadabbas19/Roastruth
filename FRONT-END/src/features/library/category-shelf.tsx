import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PackIcon, packOrder } from './pack-art';
import { publicCategories } from '@/lib/public-data';
export async function CategoryShelf({ locale }: { locale: 'en' | 'ar' }) {
    const data = await publicCategories().catch(() => null);
    const ar = locale === 'ar';
    return (
        <section className="pack-shelf">
            <header>
                <h2>{ar ? 'مجموعات الأسئلة' : 'Question packs'}</h2>
                <Link className="text-link" href={`/${locale}/explore`}>
                    {ar ? 'عرض الكل' : 'View all'} <ArrowRight size={16} className="directional" />
                </Link>
            </header>
            {data ? (
                <div className="pack-grid">
                    {packOrder
                        .flatMap((id) => data.categories.filter((c) => c.id === id))
                        .map((c) => {
                            return (
                                <Link
                                    className={'pack pack-' + c.id}
                                    href={`/${locale}/explore?category=${c.id}`}
                                    key={c.id}
                                >
                                    <PackIcon id={c.id} />
                                    <strong>{c.name[locale]}</strong>
                                    <small>
                                        {c.count} {ar ? 'سؤال' : 'questions'}
                                    </small>
                                </Link>
                            );
                        })}
                </div>
            ) : (
                <p>
                    {ar ? 'مش قادرين نحمّل المجموعات دلوقتي.' : 'Question packs are temporarily unavailable.'}
                </p>
            )}
        </section>
    );
}
