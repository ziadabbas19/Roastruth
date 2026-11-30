import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { publicReply } from '@/lib/public-data';
import { localizedAlternates } from '@/lib/site';
import { isLocale } from '@/i18n/locales';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicAnswerCard } from '@/features/replies/public-answer';
import { FollowUps } from '@/features/replies/follow-ups';
import PublicMessage from '@/features/messages/public-message';
import { socialMetadata } from '@/features/share/social-metadata';
import { authorName, clip, qaImagePath, qaPath, qaQuestion, qaRoute } from '@/features/share/qa-share';
import { qaImageVersion } from '@/features/share/qa-image';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export const dynamic = 'force-dynamic';
type Props = { params: Promise<{ locale: string; slug: string }> };
const robots = { index: false, follow: false };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    const { locale, slug } = await params;
    const t = (locale === 'ar' ? ar : en).reply;
    const data = isLocale(locale) && (await publicReply(slug));
    if (!data) return { title: t.unavailable, robots, openGraph: null, twitter: null, description: null };
    const { reply } = data;
    const question = qaQuestion(reply, locale);
    const title = clip(question, 200);
    const author = authorName(reply.profile);
    const description = clip(reply.answer, 150) + ' — ' + author;
    const alternates = localizedAlternates(locale, qaRoute(reply.slug));
    return {
        ...socialMetadata({
            title,
            description,
            url: alternates.canonical,
            article: reply.publishedAt,
            image: {
                url: qaImagePath(locale, reply.slug) + '?v=' + qaImageVersion(reply, locale),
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
    const { slug, locale } = await params;
    if (!isLocale(locale)) notFound();
    const data = await publicReply(slug);
    if (!data) notFound();
    const { profile, parent, followUps, originalAsker, ...answer } = data.reply;
    const t = (locale === 'ar' ? ar : en).followUp;
    return (
        <div className="container social-flow">
            <PublicIdentity locale={locale} profile={profile} linkId={profile.publicLinkId} showProfileLink />
            {parent && (
                <p className="thread-parent">
                    {t.partOf}{' '}
                    <Link href={qaPath(locale, parent.slug)} dir="auto" prefetch={false}>
                        {clip(qaQuestion(parent, locale), 120)}
                    </Link>
                </p>
            )}
            <PublicAnswerCard
                answer={answer}
                profile={profile}
                asker={parent ? (originalAsker ? 'original' : 'anonymous') : undefined}
                standalone
            />
            {followUps && followUps.length > 0 && (
                <FollowUps items={followUps} profile={profile} title={t.title} more={t.showMore} />
            )}
            <section id="follow-up">
                <PublicMessage
                    id={slug}
                    embedded
                    thread={{ owner: authorName(profile), paused: !profile.receiveMessages }}
                />
            </section>
        </div>
    );
}
