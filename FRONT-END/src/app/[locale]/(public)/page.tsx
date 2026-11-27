import Link from 'next/link';
import type { Metadata, ResolvingMetadata } from 'next';
import {
    ArrowDown,
    ArrowUpRight,
    Inbox,
    Link2,
    LockKeyhole,
    MessageSquare,
    ShieldCheck,
    SlidersHorizontal
} from 'lucide-react';
import { notFound } from 'next/navigation';
import { Appearance } from '@/components/preferences';
import { brandSocialImage } from '@/lib/brand-assets';
import { isLocale } from '@/i18n/locales';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export async function generateMetadata(_props: unknown, parent: ResolvingMetadata): Promise<Metadata> {
    return { openGraph: { ...(await parent).openGraph, images: [brandSocialImage] } };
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
    return (
        <>
            <section className="hero container">
                <div className="hero-copy">
                    <p className="eyebrow">
                        <span className="signal-dot" />
                        {t.kicker}
                    </p>
                    <h1>
                        {t.line1}
                        <br />
                        <em>{t.line2}</em>
                    </h1>
                    <p className="hero-description">{t.intro}</p>
                    <div className="button-row">
                        <Link className="button primary" href={`/${locale}/register`}>
                            {t.cta}
                            <ArrowUpRight className="directional" size={19} />
                        </Link>
                        <a className="button secondary" href="#workflow">
                            {t.how}
                            <ArrowDown size={17} />
                        </a>
                    </div>
                </div>
                <div className="hero-visual">
                    <div className="inbox-preview">
                        <div className="preview-header">
                            <span className="preview-icon">
                                <Inbox size={21} />
                            </span>
                            <div>
                                <span className="eyebrow">{t.sample}</span>
                                <strong>{messages.nav.inbox}</strong>
                            </div>
                            <LockKeyhole className="preview-lock" size={19} />
                        </div>
                        <figure className="preview-message">
                            <MessageSquare className="preview-chat" size={17} />
                            <blockquote dir="auto">{t.sampleText}</blockquote>
                            <figcaption>{t.sampleTime}</figcaption>
                        </figure>
                        <figure className="preview-message second">
                            <MessageSquare className="preview-chat" size={17} />
                            <blockquote dir="auto">{t.sampleTwo}</blockquote>
                        </figure>
                        <p className="preview-caption">{t.sampleCaption}</p>
                    </div>
                </div>
            </section>
            <section className="container section" id="workflow">
                <div className="section-heading">
                    <h2>{t.workflow}</h2>
                    <p>{t.workflowIntro}</p>
                </div>
                <div className="steps">
                    {steps.map(([Icon, title, copy]) => (
                        <article key={title}>
                            <span className="line-icon">
                                <Icon size={24} />
                            </span>
                            <h3>{title}</h3>
                            <p>{copy}</p>
                        </article>
                    ))}
                </div>
            </section>
            <section className="feature-band">
                <div className="container feature-inner">
                    <div className="section-heading">
                        <SlidersHorizontal size={27} />
                        <h2>{t.feature}</h2>
                        <p>{t.featureBody}</p>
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
                <Appearance cards />
            </section>
            <section className="container section faq">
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
        </>
    );
}
