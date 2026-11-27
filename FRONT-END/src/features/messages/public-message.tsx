'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { useQuery, useMutation } from '@tanstack/react-query';
import { MessageSquare, Send, ShieldCheck, Check } from 'lucide-react';
import { getPublicProfile, submitMessage, httpStatus, errorKey } from '@/lib/api';
import { Failure, Loading } from '@/components/feedback';

export default function PublicMessage({ id, profileOnly = false }: { id: string; profileOnly?: boolean }) {
    const t = useTranslations('send');
    const common = useTranslations('common');
    const locale = useLocale();
    const format = useFormatter();
    const [content, setContent] = useState('');
    const [invalid, setInvalid] = useState(false);
    const profile = useQuery({
        queryKey: ['public', 'profile', id],
        queryFn: ({ signal }) => getPublicProfile(id, signal)
    });
    const message = useMutation({ mutationFn: (value: string) => submitMessage(id, value) });
    const paused = profile.data?.receiveMessages === false;
    const count = Array.from(content.trim()).length;
    const path = `/${locale}/send/${id}`;

    if (profileOnly && (profile.isPending || profile.isError)) {
        return (
            <div className="container centered">
                {profile.isPending ? (
                    <Loading block />
                ) : (
                    <Failure
                        error={profile.error}
                        retry={httpStatus(profile.error) !== 404 ? () => void profile.refetch() : undefined}
                    />
                )}
            </div>
        );
    }
    return (
        <div className="container centered">
            <section className="content-panel send-panel">
                <span className="line-icon">
                    <MessageSquare size={23} />
                </span>
                <p className="eyebrow">{t('kicker')}</p>
                <h1 dir="auto">
                    {profile.data ? profile.data.displayName || profile.data.username : t('title')}
                </h1>
                {profileOnly && profile.data ? (
                    <>
                        <p dir="auto" className="message-content">
                            {profile.data.bio}
                        </p>
                        {paused ? (
                            <p className="notice">{t('paused')}</p>
                        ) : (
                            <Link className="button primary" href={path}>
                                {t('submit')}
                            </Link>
                        )}
                    </>
                ) : message.isSuccess ? (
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
                        {profile.data && (
                            <Link href={`/${locale}/profile/${id}`} className="text-link">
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
                                <button type="submit" className="button primary" disabled={message.isPending}>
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
