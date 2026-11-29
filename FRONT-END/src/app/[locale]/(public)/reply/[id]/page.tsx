import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { publicReply } from '@/lib/public-data';
import { localizedAlternates } from '@/lib/site';
import { isLocale } from '@/i18n/locales';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicAnswerCard } from '@/features/replies/public-answer';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; id: string }> };
const robots = { index: false, follow: false };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, id } = await params;
    const t = (locale === 'ar' ? ar : en).reply;
    const data = isLocale(locale) && (await publicReply(id));
    if (!data) return { title: t.unavailable, robots, openGraph: null, description: null };
    const author = data.reply.profile;
    const title = `${author.displayName || author.username} · ${t.publishedTitle}`;
    const description = Array.from(data.reply.answer.replace(/\s+/gu, ' ')).slice(0, 170).join('');
    const alternates = localizedAlternates(locale, `/reply/${id}`);
    return {
        title,
        description,
        alternates,
        robots,
        openGraph: {
            type: 'article',
            title,
            description,
            url: alternates.canonical,
            publishedTime: data.reply.publishedAt,
            images: [
                { url: alternates.canonical + '/image', width: 1200, height: 630, alt: t.publishedTitle }
            ]
        }
    };
}

export default async function ReplyPage({ params }: Props) {
    const { id, locale } = await params;
    if (!isLocale(locale)) notFound();
    const data = await publicReply(id);
    if (!data) notFound();
    const { profile, ...answer } = data.reply;
    return (
        <div className="container social-flow">
            <PublicIdentity locale={locale} profile={profile} linkId={profile.publicLinkId} showProfileLink />
            <PublicAnswerCard answer={answer} profile={profile} standalone />
        </div>
    );
}
