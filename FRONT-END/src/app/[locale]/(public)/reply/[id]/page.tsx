import { notFound, permanentRedirect } from 'next/navigation';
import { publicReply } from '@/lib/public-data';
import { isLocale } from '@/i18n/locales';
import { qaPath } from '@/features/share/qa-share';

type Props = { params: Promise<{ locale: string; id: string }> };

// Links shared before short slugs keep working.
export default async function LegacyReply({ params }: Props) {
    const { locale, id } = await params;
    const data = isLocale(locale) && (await publicReply(id));
    if (!data) notFound();
    permanentRedirect(qaPath(locale, data.reply.slug));
}
