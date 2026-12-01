'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { useMutation } from '@tanstack/react-query';
import { Send, ShieldCheck, Info } from 'lucide-react';
import { SentState } from './sent-state';
import { Avatar } from '@/components/avatar';
import { useChallenge } from '@/components/challenge';
import { submitMessage, httpStatus, errorKey } from '@/lib/api';
import { profilePath } from '@/lib/links';
import type { PublicAddress } from '@/lib/public-data';

/**
 * The send-only page of a message link, or a follow-up composer in a public Q&A thread.
 * The badge choice decides whether a later follow-up from this browser may show "Original asker".
 */
export default function PublicMessage(
    props: { address: PublicAddress } | { thread: { key: string; owner: string; paused: boolean } }
) {
    const address = 'address' in props ? props.address : undefined;
    const thread = 'thread' in props ? props.thread : undefined;
    const locale = useLocale();
    const t = useTranslations(thread ? 'followUp' : 'send');
    const common = useTranslations('common');
    const format = useFormatter();
    const [content, setContent] = useState('');
    const challenge = useChallenge('anonymous');
    const [invalid, setInvalid] = useState(false);
    const [badge, setBadge] = useState(true);
    const [badgeInfo, setBadgeInfo] = useState(false);
    const message = useMutation({
        mutationFn: ({ value, token }: { value: string; token?: string }) =>
            submitMessage(
                thread ? { thread: thread.key } : { address: address!.publicHandle },
                { content: value, badge },
                token
            ),
        onSettled: challenge.reset
    });
    const busy = message.isPending || challenge.checking;
    const paused = thread ? thread.paused : !address!.receiveMessages;
    const status = httpStatus(message.error);
    const count = Array.from(content.trim()).length;

    const name = address ? address.displayName || address.username : '';
    return (
        <div className={thread ? 'embedded-message' : 'container centered send-page'}>
            <section className="content-panel send-panel" aria-label={t('kicker')}>
                {address ? (
                    <header className="send-recipient">
                        <Avatar name={name} avatarKey={address.avatarKey} linkId={address.publicLinkId} />
                        <h1 dir="auto">{name}</h1>
                    </header>
                ) : (
                    <h2>{t('kicker')}</h2>
                )}
                {message.isSuccess ? (
                    <SentState
                        title={t('success')}
                        body={t('successBody')}
                        again={t('again')}
                        onAgain={() => {
                            setContent('');
                            message.reset();
                        }}
                    />
                ) : (
                    <>
                        {thread && <p className="fine-print">{t('intro', { name: thread.owner })}</p>}
                        {paused || status === 409 ? (
                            <p className="notice">{t('paused', { name: thread?.owner ?? '' })}</p>
                        ) : (
                            <form
                                className="form-stack"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    const trimmed = content.trim();
                                    if (
                                        trimmed.length < 2 ||
                                        count > 2000 ||
                                        /[\u0000\uD800-\uDFFF]/u.test(trimmed)
                                    ) {
                                        setInvalid(true);
                                        return;
                                    }
                                    challenge.run((token) => message.mutate({ value: trimmed, token }));
                                }}
                                noValidate
                            >
                                <div className="field">
                                    <label htmlFor="message">{t('label')}</label>
                                    <textarea
                                        id="message"
                                        dir="auto"
                                        rows={thread ? 4 : 3}
                                        maxLength={4000}
                                        value={content}
                                        placeholder={t('placeholder')}
                                        aria-invalid={invalid}
                                        readOnly={busy}
                                        aria-describedby="message-help"
                                        onChange={(event) => {
                                            setContent(event.target.value);
                                            setInvalid(false);
                                        }}
                                    />
                                    <div className="field-note" id="message-help">
                                        {invalid && <small className="field-error">{t('invalid')}</small>}
                                        {count > 0 && (
                                            <small>{t('limit', { count: format.number(count) })}</small>
                                        )}
                                    </div>
                                </div>
                                <div className="badge-choice">
                                    <label className="check-field">
                                        <input
                                            type="checkbox"
                                            checked={badge}
                                            onChange={(event) => setBadge(event.target.checked)}
                                        />
                                        {t('badge')}
                                    </label>
                                    <button
                                        type="button"
                                        className="icon-button"
                                        aria-label={common('moreInfo')}
                                        aria-expanded={badgeInfo}
                                        aria-controls="badge-help"
                                        onClick={() => setBadgeInfo(!badgeInfo)}
                                    >
                                        <Info size={18} />
                                    </button>
                                </div>
                                <p className="fine-print" id="badge-help" hidden={!badgeInfo}>
                                    {t('badgeHelp')}
                                </p>
                                {message.isError && (
                                    <div role="alert" className="notice error-notice">
                                        {status === 404 ? t('missing') : common(errorKey(message.error))}
                                    </div>
                                )}
                                {challenge.widget}
                                <button
                                    type="submit"
                                    className="button primary"
                                    disabled={busy}
                                    aria-busy={busy}
                                >
                                    {challenge.checking
                                        ? common('checking')
                                        : message.isPending
                                          ? common('loading')
                                          : t('submit')}
                                    <Send size={17} className="directional" />
                                </button>
                            </form>
                        )}
                        <p className="fine-print">
                            <ShieldCheck size={17} />
                            {t('rules')}
                        </p>
                        {address?.profilePublic && (
                            <Link
                                href={profilePath(address.publicLinkId, locale)}
                                className="text-link"
                                prefetch={false}
                            >
                                {t('profile')}
                            </Link>
                        )}
                    </>
                )}
            </section>
        </div>
    );
}
