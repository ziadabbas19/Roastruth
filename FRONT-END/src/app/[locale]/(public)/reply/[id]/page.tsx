import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { publicReply } from '@/lib/public-data';
import { localizedAlternates } from '@/lib/site';
import { isLocale } from '@/i18n/locales';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicAnswerCard } from '@/features/replies/public-answer';
import { socialMetadata } from '@/features/share/social-metadata';
import { authorName, clip, qaImagePath, qaQuestion, qaRoute } from '@/features/share/qa-share';
import { qaImageVersion } from '@/features/share/qa-image';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; id: string }> };
const robots = { index: false, follow: false };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, id } = await params;
    const t = (locale === 'ar' ? ar : en).reply;
    const data = isLocale(locale) && (await publicReply(id));
    if (!data) return { title: t.unavailable, robots, openGraph: null, twitter: null, description: null };
    const { reply } = data;
    const question = qaQuestion(reply, locale);
    const title = clip(question, 80);
    const author = authorName(reply.profile);
    const description = clip(reply.answer, 150) + ' — ' + author;
    const alternates = localizedAlternates(locale, qaRoute(id));
    return {
        ...socialMetadata({
            title,
            description,
            url: alternates.canonical,
            article: reply.publishedAt,
            image: {
                url: qaImagePath(locale, id) + '?v=' + qaImageVersion(reply, locale),
                width: 1200,
                height: 630,
                alt: t.imageAlt.replace('{name}', author).replace('{question}', clip(question, 200))
            }
        }),
        alternates,
        robots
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
