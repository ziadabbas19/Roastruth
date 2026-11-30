'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useFormatter } from 'next-intl';
import { useQuery, useMutation } from '@tanstack/react-query';
import { Send, ShieldCheck, Check, Info } from 'lucide-react';
import { useChallenge } from '@/components/challenge';
import { getPublicProfile, submitMessage, httpStatus, errorKey } from '@/lib/api';

/**
 * Anonymous composer for a profile link, or for a follow-up in a public Q&A thread when `thread` is set.
 * The badge choice decides whether a later follow-up from this browser may show "Original asker".
 */
export default function PublicMessage({
    id,
    embedded = false,
    thread
}: {
    id: string;
    embedded?: boolean;
    thread?: { owner: string; paused: boolean };
}) {
    const t = useTranslations(thread ? 'followUp' : 'send');
    const common = useTranslations('common');
    const format = useFormatter();
    const [content, setContent] = useState('');
    const challenge = useChallenge('anonymous');
    const [invalid, setInvalid] = useState(false);
    const [badge, setBadge] = useState(true);
    const [badgeInfo, setBadgeInfo] = useState(false);
    const profile = useQuery({
        queryKey: ['public', 'profile', id],
        queryFn: ({ signal }) => getPublicProfile(id, signal),
        enabled: !thread
    });
    const message = useMutation({
        mutationFn: ({ value, token }: { value: string; token?: string }) =>
            submitMessage(thread ? { thread: id } : { link: id }, { content: value, badge }, token),
        onSettled: challenge.reset
    });
    const busy = message.isPending || challenge.checking;
    const paused = thread ? thread.paused : profile.data?.receiveMessages === false;
    const status = httpStatus(message.error);
    const count = Array.from(content.trim()).length;

    const name = profile.data ? profile.data.displayName || profile.data.username : t('title');
    return (
        <div className={embedded ? 'embedded-message' : 'container centered'}>
            <section className="content-panel send-panel" aria-label={t('kicker')}>
                {/* One heading per page: a profile page already names the person above the composer. */}
                {!embedded && <h1 dir="auto">{name}</h1>}
                {thread && <h2>{t('kicker')}</h2>}
                {message.isSuccess ? (
                    <div role="status" className="notice success-notice">
                        <Check size={22} />
                        <div>
                            <strong>{t('success')}</strong>
                            <p>{t('successBody')}</p>
                            <button
                                type="button"
                                className="button secondary small"
                                onClick={() => {
                                    setContent('');
                                    message.reset();
                                }}
                            >
                                {t('again')}
                            </button>
                        </div>
                    </div>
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
                                        rows={4}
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
                        {!embedded && profile.data && (
                            <Link
                                href={`/${encodeURIComponent(profile.data.publicHandle)}`}
                                className="text-link"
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
