import Link from 'next/link';
import type { Metadata, ResolvingMetadata } from 'next';
import { ArrowRight, HeartHandshake, Inbox, Link2, MessageSquare } from 'lucide-react';
import { notFound } from 'next/navigation';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { ProfileCover } from '@/components/profile-cover';
import { brandSocialImage } from '@/lib/brand-assets';
import { CategoryShelf } from '@/features/library/category-shelf';
import { ConversationArt } from '@/features/landing/conversation-art';
import { hasSession, localizedAlternates } from '@/lib/site';
import { cookies } from 'next/headers';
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
    const signedIn = hasSession(await cookies());
    const t = messages.home;
    const steps = [
        [Link2, t.step1, t.step1Body],
        [MessageSquare, t.step2, t.step2Body],
        [Inbox, t.step3, t.step3Body]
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
                        {/* Signed-in visitors go straight to their app. */}
                        <Link className="button primary" href={`/${locale}/${signedIn ? 'app' : 'register'}`}>
                            {signedIn ? messages.nav.openApp : t.cta}
                            <ArrowRight className="directional" size={18} />
                        </Link>
                        <Link className="button secondary" href={`/${locale}/explore`}>
                            {t.explore}
                        </Link>
                    </div>
                </div>
                <CategoryShelf locale={locale} />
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
