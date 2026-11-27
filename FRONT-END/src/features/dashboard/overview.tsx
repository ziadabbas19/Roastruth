'use client';

import Link from 'next/link';
import { ArrowUpRight, Inbox, Link2, Radio, ShieldCheck } from 'lucide-react';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { getInbox } from '@/lib/api';
import { profileQuery, unreadQuery, inboxKey } from '@/lib/queries';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { Failure, Loading } from '@/components/feedback';

export default function Overview() {
    const base = `/${useLocale()}/app`;
    const t = useTranslations('dashboard');
    const nav = useTranslations('nav');
    const format = useFormatter();
    const account = useQuery(profileQuery);
    const unread = useQuery(unreadQuery);
    const recent = useQuery({
        queryKey: [...inboxKey, 'recent'],
        queryFn: ({ signal }) =>
            getInbox({ folder: 'inbox', status: 'all', reply: 'all', sort: 'newest' }, null, signal)
    });
    if (!account.data) return <Loading block />;
    const name = account.data.displayName || account.data.username;
    return (
        <div className="app-flow">
            <header className="page-heading overview-welcome">
                <p className="eyebrow">{t('overview')}</p>
                <h1>{t.rich('welcome', { name: '\u2068' + name + '\u2069' })}</h1>
                <p>{t('intro')}</p>
            </header>
            <div className="overview-grid">
                <section className="panel overview-stat">
                    <Inbox size={23} />
                    <h2>{t('unread')}</h2>
                    {unread.isPending ? (
                        <Loading />
                    ) : unread.isError ? (
                        <Failure error={unread.error} retry={() => void unread.refetch()} />
                    ) : (
                        <strong className="metric">{format.number(unread.data)}</strong>
                    )}
                    <Link className="text-link" href={base + '/inbox'}>
                        {t('view')}
                        <ArrowUpRight className="directional" size={16} />
                    </Link>
                </section>
                <section className="panel overview-stat">
                    <Radio size={23} />
                    <h2>{t('receive')}</h2>
                    <strong>{t(account.data.receiveMessages ? 'on' : 'off')}</strong>
                    <Link className="text-link" href={base + '/settings'}>
                        {t('settings')}
                        <ArrowUpRight className="directional" size={16} />
                    </Link>
                </section>
                <section className="panel overview-stat">
                    <Link2 size={23} />
                    <h2>{nav('share')}</h2>
                    <p className="truncated" dir="ltr">
                        /send/{account.data.publicLinkId}
                    </p>
                    <Link className="text-link" href={base + '/share'}>
                        {nav('share')}
                        <ArrowUpRight className="directional" size={16} />
                    </Link>
                </section>
            </div>
            <section className="panel recent-panel">
                <div className="panel-heading">
                    <h2>{t('recent')}</h2>
                    <Link className="text-link" href={base + '/inbox'}>
                        {t('view')}
                    </Link>
                </div>
                {recent.isPending ? (
                    <Loading />
                ) : recent.isError ? (
                    <Failure error={recent.error} retry={() => void recent.refetch()} />
                ) : recent.data.messages.length ? (
                    <ul className="recent-list">
                        {recent.data.messages.slice(0, 3).map((message) => (
                            <li key={message.id}>
                                <AnonymousAvatar />
                                <div>
                                    <p dir="auto" className="message-content">
                                        {message.content}
                                    </p>
                                    <time dateTime={message.createdAt}>
                                        {format.dateTime(new Date(message.createdAt), {
                                            dateStyle: 'medium',
                                            timeStyle: 'short',
                                            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                                        })}
                                    </time>
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{t('empty')}</p>
                )}
            </section>
            <p className="fine-print">
                <ShieldCheck size={17} />
                {t('unverified')}
            </p>
        </div>
    );
}
