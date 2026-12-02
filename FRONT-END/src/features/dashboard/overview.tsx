'use client';

import Link from 'next/link';
import { ArrowUpRight, Eye, Inbox, Radio, type LucideIcon } from 'lucide-react';
import { usePublicOrigin } from '@/components/providers';
import { VerificationBanner } from '@/features/auth/verification-banner';
import { LinkTools, ProfileLink } from '@/features/share/link-tools';
import { messagePath, profilePath } from '@/lib/links';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { LocalTime } from '@/components/local-time';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { profileQuery, recentQuery, unreadQuery, visitCountQuery } from '@/lib/queries';
import { useSettled } from '@/lib/settled';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { Failure, Loading } from '@/components/feedback';

function CountCard({
    href,
    prefetch,
    Icon,
    title,
    count
}: {
    href: string;
    prefetch?: boolean;
    Icon: LucideIcon;
    title: string;
    count: UseQueryResult<number>;
}) {
    const format = useFormatter();
    return (
        <Link className="panel overview-stat" href={href} prefetch={prefetch}>
            <Icon size={22} aria-hidden="true" />
            <span>{title}</span>
            {count.isError ? (
                <Failure error={count.error} retry={() => void count.refetch()} />
            ) : (
                <strong className="metric">{count.isPending ? '–' : format.number(count.data)}</strong>
            )}
        </Link>
    );
}

export default function Overview() {
    const base = `/${useLocale()}/app`;
    const t = useTranslations('dashboard');
    const nav = useTranslations('nav');
    const origin = usePublicOrigin();
    const account = useQuery(profileQuery);
    const unread = useQuery(unreadQuery);
    const visits = useQuery(visitCountQuery('today'));
    const recent = useQuery(recentQuery);
    const settled = useSettled();
    if (!account.data) return <Loading block />;
    const name = account.data.displayName || account.data.username;
    const url = new URL(messagePath(account.data.publicHandle), origin).href;
    return (
        <div className="app-flow overview">
            <h1 className="greeting">{t.rich('welcome', { name: '\u2068' + name + '\u2069' })}</h1>
            <section className="panel share-panel overview-share" aria-labelledby="overview-share">
                <h2 id="overview-share">{nav('share')}</h2>
                <LinkTools key={url} url={url} />
                <ProfileLink
                    url={new URL(profilePath(account.data.username), origin).href}
                    hidden={!account.data.profilePublic}
                />
                <Link className="text-link" href={base + '/share'}>
                    {t('moreWays')}
                    <ArrowUpRight className="directional" size={16} />
                </Link>
            </section>
            {!account.data.emailVerified && <VerificationBanner />}
            <div className="overview-grid">
                <CountCard href={base + '/inbox'} Icon={Inbox} title={t('unread')} count={unread} />
                <CountCard
                    href={base + '/visits'}
                    prefetch={settled}
                    Icon={Eye}
                    title={t('visitsToday')}
                    count={visits}
                />
                <Link className="panel overview-stat" href={base + '/settings#privacy'}>
                    <Radio size={22} aria-hidden="true" />
                    <span>{t('receive')}</span>
                    <strong>{t(account.data.receiveMessages ? 'on' : 'off')}</strong>
                </Link>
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
                                    <LocalTime value={message.createdAt} />
                                </div>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{t('empty')}</p>
                )}
            </section>
        </div>
    );
}
