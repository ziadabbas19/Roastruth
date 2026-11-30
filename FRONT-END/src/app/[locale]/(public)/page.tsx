import Link from 'next/link';
import type { Metadata, ResolvingMetadata } from 'next';
import {
    ArrowRight,
    ArrowUpRight,
    HeartHandshake,
    Inbox,
    Link2,
    LockKeyhole,
    MessageSquare,
    Reply,
    Send,
    ShieldCheck,
    UserRound
} from 'lucide-react';
import { notFound } from 'next/navigation';
import { Appearance } from '@/components/preferences';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { ProfileCover } from '@/components/profile-cover';
import { brandSocialImage } from '@/lib/brand-assets';
import { CategoryShelf } from '@/features/library/category-shelf';
import { ConversationArt } from '@/features/landing/conversation-art';
import { localizedAlternates } from '@/lib/site';
import { isLocale } from '@/i18n/locales';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export async function generateMetadata(
    { params }: { params: Promise<{ locale: string }> },
    parent: ResolvingMetadata
): Promise<Metadata> {
    const { locale } = await params;
    const alternates = localizedAlternates(locale);
    return {
        alternates,
        openGraph: {
            ...(await parent).openGraph,
            url: alternates.canonical,
            images: [brandSocialImage(locale)]
        }
    };
}

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
    const { locale } = await params;
    if (!isLocale(locale)) notFound();
    const messages = locale === 'ar' ? ar : en;
    const t = messages.home;
    const steps = [
        [Link2, t.step1, t.step1Body],
        [MessageSquare, t.step2, t.step2Body],
        [Inbox, t.step3, t.step3Body]
    ] as const;
    const features = [
        [Send, t.messagesTitle, t.messagesBody],
        [Reply, t.answersTitle, t.answersBody],
        [UserRound, t.profileTitle, t.profileBody],
        [ShieldCheck, t.careTitle, t.careBody]
    ] as const;
    return (
        <div className="landing">
            <section className="landing-intro container" id="home">
                <div className="hero">
                    <div className="hero-copy">
                        <h1>
                            {t.headline}
                            <br />
                            <em>{t.accentLine}</em>
                        </h1>
                        <p className="hero-description">{t.intro}</p>
                    </div>
                    <ConversationArt />
                    <div className="button-row">
                        <Link className="button primary" href={`/${locale}/register`}>
                            {t.cta}
                            <ArrowRight className="directional" size={18} />
                        </Link>
                        <Link className="button secondary" href={`/${locale}/explore`}>
                            {t.explore}
                        </Link>
                    </div>
                </div>
                <CategoryShelf locale={locale} />
                <div className="landing-features" id="features">
                    {features.map(([Icon, title, copy]) => (
                        <article key={title}>
                            <span className="line-icon">
                                <Icon size={23} />
                            </span>
                            <h2>{title}</h2>
                            <p>{copy}</p>
                        </article>
                    ))}
                </div>
            </section>
            <section className="container section landing-workflow" id="workflow">
                <div className="section-heading">
                    <h2>{t.workflow}</h2>
                    <p>{t.workflowIntro}</p>
                </div>
                <div className="steps">
                    {steps.map(([Icon, title, copy]) => (
                        <article key={title}>
                            <span className="line-icon">
                                <Icon size={23} />
                            </span>
                            <h3>{title}</h3>
                            <p>{copy}</p>
                        </article>
                    ))}
                </div>
            </section>
            <section className="container section landing-showcase">
                <div className="section-heading">
                    <h2>{t.feature}</h2>
                    <p>{t.featureBody}</p>
                    <p>{t.profileExampleBody}</p>
                    <Link className="text-link" href={`/${locale}/register`}>
                        {t.cta}
                        <ArrowUpRight className="directional" size={16} />
                    </Link>
                </div>
                <div className="panel sample-profile">
                    <ProfileCover coverPreset="mountains" />
                    <div className="sample-profile-body">
                        <span className="profile-avatar">
                            <HeartHandshake size={26} />
                        </span>
                        <div>
                            <h3>{t.sampleProfileName}</h3>
                            <bdi>@roaststudio</bdi>
                        </div>
                        <div className="sample-qa">
                            <AnonymousAvatar />
                            <p>{t.sampleTwo}</p>
                        </div>
                        <p className="sample-answer">{t.sampleAnswer}</p>
                    </div>
                </div>
            </section>
            <section className="feature-band">
                <div className="container feature-inner">
                    <div className="section-heading">
                        <h2>{t.careTitle}</h2>
                        <p>{t.careBody}</p>
                    </div>
                    <div className="feature-list">
                        <article>
                            <LockKeyhole size={22} />
                            <div>
                                <h3>{t.privacy}</h3>
                                <p>{t.privacyBody}</p>
                                <Link className="text-link" href={`/${locale}/privacy`}>
                                    {messages.info.privacy}
                                    <ArrowUpRight className="directional" size={15} />
                                </Link>
                            </div>
                        </article>
                        <article>
                            <ShieldCheck size={22} />
                            <div>
                                <h3>{t.safety}</h3>
                                <p>{t.safetyBody}</p>
                                <Link className="text-link" href={`/${locale}/guidelines`}>
                                    {messages.info.guidelines}
                                    <ArrowUpRight className="directional" size={15} />
                                </Link>
                            </div>
                        </article>
                    </div>
                </div>
            </section>
            <section className="container section">
                <div className="section-heading">
                    <h2>{t.themes}</h2>
                    <p>{t.themesBody}</p>
                </div>
                <Appearance variant="cards" />
            </section>
            <section className="container section faq" id="faq">
                <h2>{t.faq}</h2>
                {[
                    [t.q1, t.a1],
                    [t.q2, t.a2],
                    [t.q3, t.a3]
                ].map(([question, answer]) => (
                    <details key={question}>
                        <summary>{question}</summary>
                        <p>{answer}</p>
                    </details>
                ))}
            </section>
        </div>
    );
}
