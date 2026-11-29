'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { BadgeCheck, Download, Flag, Reply, Share2 } from 'lucide-react';
import { avatarPath, type PublicAnswer, type PublicAuthor } from '@/lib/api';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { ReportDialog } from '@/features/moderation/report-dialog';
import { ShareReply } from './share-reply';
import { qaImagePath, qaPath, qaQuestion } from '@/features/share/qa-share';

export function PublicAnswerCard({
    answer,
    profile,
    standalone,
    asker
}: {
    answer: PublicAnswer;
    profile: PublicAuthor;
    standalone?: boolean;
    /** Follow-ups name their asker: verified original asker, or just anonymous. */
    asker?: 'original' | 'anonymous';
}) {
    const t = useTranslations('reply');
    const thread = useTranslations('followUp');
    const moderation = useTranslations('moderation');
    const format = useFormatter();
    const locale = useLocale();
    const [share, setShare] = useState(false);
    const [report, setReport] = useState(false);
    return (
        <article className="panel qa-card">
            <div className="qa-question">
                <h2>
                    <AnonymousAvatar />
                    {asker === 'original' ? (
                        <span className="asker-badge">
                            <BadgeCheck size={16} aria-hidden="true" />
                            {thread('originalAsker')}
                        </span>
                    ) : (
                        t(asker ? 'anonymous' : 'question')
                    )}
                </h2>
                <p className="message-content" dir="auto">
                    {answer.question}
                </p>
            </div>
            <div className="qa-answer">
                <h2>
                    <Reply size={18} />
                    {t('answer')} <bdi className="profile-handle">@{profile.username}</bdi>
                </h2>
                <p className="message-content" dir="auto">
                    {answer.answer}
                </p>
            </div>
            <footer className="public-answer-footer">
                <time dateTime={answer.publishedAt}>
                    {format.dateTime(new Date(answer.publishedAt), {
                        dateStyle: 'medium',
                        timeStyle: 'short'
                    })}
                </time>
                <div className="button-row">
                    {!standalone && (
                        <Link className="quiet-button" href={qaPath(locale, answer.slug)} prefetch={false}>
                            {t('open')}
                        </Link>
                    )}
                    <button className="quiet-button" type="button" onClick={() => setShare(true)}>
                        <Share2 size={17} />
                        {t('share')}
                    </button>
                    <a
                        className="quiet-button"
                        href={qaImagePath(locale, answer.slug, 'story')}
                        download={`roastruth-${answer.slug}.png`}
                    >
                        <Download size={17} aria-hidden="true" />
                        {t('downloadImage')}
                    </a>
                    <button className="quiet-button" type="button" onClick={() => setReport(true)}>
                        <Flag size={16} />
                        {moderation('reportPublic')}
                    </button>
                </div>
            </footer>
            {share && (
                <ShareReply
                    question={qaQuestion(answer, locale)}
                    structured={Boolean(answer.promptQuestion)}
                    answer={answer.answer}
                    profile={profile}
                    avatar={
                        profile.avatarKey ? avatarPath(profile.avatarKey, profile.publicLinkId) : undefined
                    }
                    publicId={answer.slug}
                    onClose={() => setShare(false)}
                />
            )}
            {report && <ReportDialog publicReplyId={answer.publicReplyId} onClose={() => setReport(false)} />}
        </article>
    );
}
