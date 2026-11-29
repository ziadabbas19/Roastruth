'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useTranslations, useFormatter } from 'next-intl';
import { useQuery, useMutation } from '@tanstack/react-query';
import { MessageSquare, Send, ShieldCheck, Check } from 'lucide-react';
import { Challenge } from '@/components/challenge';
import { authOptions } from '@/lib/account-api';
import { getPublicProfile, submitMessage, httpStatus, errorKey } from '@/lib/api';

export default function PublicMessage({ id, embedded = false }: { id: string; embedded?: boolean }) {
    const t = useTranslations('send');
    const common = useTranslations('common');
    const format = useFormatter();
    const [content, setContent] = useState('');
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const { data: options } = useQuery(authOptions);
    const [invalid, setInvalid] = useState(false);
    const profile = useQuery({
        queryKey: ['public', 'profile', id],
        queryFn: ({ signal }) => getPublicProfile(id, signal)
    });
    const message = useMutation({
        mutationFn: (value: string) => submitMessage(id, value, challenge),
        onSettled: () => {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    });
    const paused = profile.data?.receiveMessages === false;
    const count = Array.from(content.trim()).length;

    const Heading = embedded ? 'h2' : 'h1';
    return (
        <div className={embedded ? 'embedded-message' : 'container centered'}>
            <section className="content-panel send-panel">
                <span className="line-icon">
                    <MessageSquare size={23} />
                </span>
                <p className="eyebrow">{t('kicker')}</p>
                <Heading dir="auto">
                    {embedded
                        ? t('kicker')
                        : profile.data
                          ? profile.data.displayName || profile.data.username
                          : t('title')}
                </Heading>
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
                        <p>{t('intro')}</p>
                        {!embedded && profile.data && (
                            <Link
                                href={`/${encodeURIComponent(profile.data.publicHandle)}`}
                                className="text-link"
                            >
                                {t('profile')}
                            </Link>
                        )}
                        {paused ? (
                            <p className="notice">{t('paused')}</p>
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
                                    message.mutate(trimmed);
                                }}
                                noValidate
                            >
                                <div className="field">
                                    <label htmlFor="message">{t('label')}</label>
                                    <textarea
                                        id="message"
                                        dir="auto"
                                        rows={7}
                                        maxLength={4000}
                                        value={content}
                                        placeholder={t('placeholder')}
                                        aria-invalid={invalid}
                                        aria-describedby="message-help"
                                        onChange={(event) => {
                                            setContent(event.target.value);
                                            setInvalid(false);
                                        }}
                                    />
                                    <div className="field-note" id="message-help">
                                        {invalid && <small className="field-error">{t('invalid')}</small>}
                                        <small>{t('limit', { count: format.number(count) })}</small>
                                    </div>
                                </div>
                                {message.isError && (
                                    <div role="alert" className="notice error-notice">
                                        {httpStatus(message.error) === 404
                                            ? t('missing')
                                            : common(errorKey(message.error))}
                                    </div>
                                )}
                                <Challenge action="anonymous" attempt={attempt} onToken={setChallenge} />
                                <button
                                    type="submit"
                                    className="button primary"
                                    disabled={
                                        message.isPending || Boolean(options?.captchaSiteKey && !challenge)
                                    }
                                >
                                    {message.isPending ? common('loading') : t('submit')}
                                    <Send size={17} className="directional" />
                                </button>
                            </form>
                        )}
                        <p className="fine-print">
                            <ShieldCheck size={17} />
                            {t('rules')}
                        </p>
                    </>
                )}
            </section>
        </div>
    );
}
