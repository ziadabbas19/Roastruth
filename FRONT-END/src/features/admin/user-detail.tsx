'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Avatar } from '@/components/avatar';
import { ProfileCover } from '@/components/profile-cover';
import { Failure, Loading } from '@/components/feedback';
import { LocalTime } from '@/components/local-time';
import { httpStatus } from '@/lib/api';
import { dateOnlyStyle } from '@/lib/date-time';
import {
    adminImagePath,
    getUser,
    getUserActivity,
    getUserPublished,
    runUserAction,
    type ReportSummary,
    type UserAction,
    type UserDetail
} from '@/lib/admin-api';
import { ActionDialog } from './access';
import { changes } from './audit';
import { useAdminPaths } from './paths';
import { useAdmin } from './shell';
import { Stats, Trend } from './trend';
import { auditedQuery, EmailState } from './users';

type Pending = { action: UserAction; key: string; danger?: boolean };
type Fact = [label: string, value: React.ReactNode];
const sections = ['profile', 'account', 'sessions', 'activity', 'published', 'reports', 'timeline'] as const;

function Facts({ items }: { items: Fact[] }) {
    return (
        <dl className="admin-facts">
            {items.map(([label, value]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                </div>
            ))}
        </dl>
    );
}

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
    return (
        <section className="panel admin-section" id={id} aria-labelledby={id + '-title'}>
            <h2 id={id + '-title'}>{title}</h2>
            {children}
        </section>
    );
}

function Activity({ id }: { id: string }) {
    const t = useTranslations('admin');
    const [days, setDays] = useState(30);
    const activity = useQuery({
        queryKey: ['private', 'admin', 'user', id, 'activity', days],
        queryFn: ({ signal }) => getUserActivity(id, days, signal),
        placeholderData: keepPreviousData,
        staleTime: 60000
    });
    return (
        <>
            <label className="field admin-inline-field">
                {t('range')}
                <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                    {[7, 30, 90].map((value) => (
                        <option key={value} value={value}>
                            {t('days', { count: value })}
                        </option>
                    ))}
                </select>
            </label>
            {activity.isPending ? (
                <Loading />
            ) : activity.isError ? (
                <Failure error={activity.error} retry={() => void activity.refetch()} />
            ) : (
                <div className="admin-trends">
                    {(['received', 'answered', 'published', 'followUps'] as const).map((metric) => (
                        <Trend
                            key={metric}
                            label={t('count.' + metric)}
                            metric={metric}
                            daily={activity.data.daily}
                        />
                    ))}
                </div>
            )}
        </>
    );
}

function Published({ id }: { id: string }) {
    const t = useTranslations('admin');
    const locale = useLocale();
    const { site } = useAdminPaths();
    const published = useInfiniteQuery({
        queryKey: ['private', 'admin', 'user', id, 'published'],
        initialPageParam: 1,
        queryFn: ({ pageParam, signal }) => getUserPublished(id, pageParam, signal),
        getNextPageParam: (page, pages) => (page.hasMore ? pages.length + 1 : undefined)
    });
    if (published.isPending) return <Loading />;
    if (published.isError) return <Failure error={published.error} retry={() => void published.refetch()} />;
    const items = published.data.pages.flatMap((page) => page.items);
    return items.length ? (
        <>
            <ul className="admin-qa">
                {items.map((item) => (
                    <li key={item.slug}>
                        <p className="admin-qa-question" dir="auto">
                            {item.followUp && <span className="badge">{t('followUp')}</span>}
                            {item.question}
                        </p>
                        <p dir="auto">{item.answer}</p>
                        <small>
                            <LocalTime value={item.publishedAt} /> ·{' '}
                            <a
                                className="text-link"
                                href={`${site}/${locale}/r/${item.slug}`}
                                target="_blank"
                                rel="noreferrer"
                            >
                                {t('openPublic')}
                            </a>
                        </small>
                    </li>
                ))}
            </ul>
            {published.hasNextPage && (
                <button
                    type="button"
                    className="button secondary load-more"
                    disabled={published.isFetchingNextPage}
                    onClick={() => void published.fetchNextPage()}
                >
                    {t('more')}
                </button>
            )}
        </>
    ) : (
        <p>{t('noPublished')}</p>
    );
}

function Reports({ items, empty }: { items: ReportSummary[]; empty: string }) {
    const moderation = useTranslations('moderation');
    const { base } = useAdminPaths();
    return items.length ? (
        <ul className="admin-list">
            {items.map((report) => (
                <li key={report.id}>
                    <Link className="text-link" href={`${base}/reports?report=${report.id}`}>
                        {moderation(report.category)}
                    </Link>
                    <span className="badge">{moderation(report.status)}</span>
                    <LocalTime value={report.createdAt} />
                </li>
            ))}
        </ul>
    ) : (
        <p>{empty}</p>
    );
}

export default function AdminUser({ id }: { id: string }) {
    const t = useTranslations('admin');
    const sessionsT = useTranslations('activeSessions');
    const notify = useTranslations('notifications');
    const locale = useLocale();
    const { base, site } = useAdminPaths();
    const format = useFormatter();
    const admin = useAdmin();
    const client = useQueryClient();
    const [pending, setPending] = useState<Pending>();
    const [days, setDays] = useState<number | null>(7);
    const key = ['private', 'admin', 'user', id];
    const user = useQuery({ queryKey: key, queryFn: ({ signal }) => getUser(id, signal), ...auditedQuery });
    if (user.isPending) return <Loading block />;
    if (user.isError)
        return httpStatus(user.error) === 404 ? (
            <p className="panel empty">{t('userMissing')}</p>
        ) : (
            <Failure error={user.error} retry={() => void user.refetch()} />
        );
    const data: UserDetail = user.data;
    const self = data.username === admin.username;
    const na = t('notAvailable');
    const time = (value: string | null) => (value ? <LocalTime value={value} /> : na);
    const ask = (action: UserAction, name: string, danger = false) =>
        setPending({ action, key: name, danger });
    const action =
        pending && (pending.action.kind === 'suspend' ? { ...pending.action, days } : pending.action);
    const manage = admin.can('users.manage') && !self;
    const language = data.language
        ? (new Intl.DisplayNames(locale, { type: 'language' }).of(data.language) ?? data.language)
        : na;
    const links = Object.entries(data.links);
    const removable = (['avatar', 'cover', 'bio'] as const).filter(
        (field) => ({ avatar: data.avatarKey, cover: data.coverKey, bio: data.bio })[field]
    );
    const image = (kind: 'avatar' | 'cover') => (key: string) => adminImagePath(id, kind, key);

    return (
        <div className="app-flow admin-user">
            <Link className="text-link" href={base + '/users'}>
                <ArrowLeft size={16} className="directional" />
                {t('users')}
            </Link>
            <header className="panel admin-user-head">
                <ProfileCover coverKey={data.coverKey} coverPreset={data.coverPreset} path={image('cover')} />
                <div className="admin-user-title">
                    <Avatar
                        name={data.displayName || data.username}
                        avatarKey={data.avatarKey}
                        path={image('avatar')}
                    />
                    <div>
                        <h1 dir="auto">{data.displayName || data.username}</h1>
                        <bdi className="profile-handle">@{data.username}</bdi>
                    </div>
                    <span className={'badge ' + data.status}>{t('filter.status.' + data.status)}</span>
                    {data.role && <span className="badge">{t('role.' + data.role)}</span>}
                </div>
            </header>
            <nav className="admin-jump" aria-label={t('sections')}>
                {sections
                    .filter((name) => name !== 'timeline' || data.timeline)
                    .map((name) => (
                        <a key={name} href={'#' + name}>
                            {t('section.' + name)}
                        </a>
                    ))}
            </nav>

            <Section id="profile" title={t('section.profile')}>
                <Facts
                    items={[
                        [t('displayName'), data.displayName ? <bdi>{data.displayName}</bdi> : na],
                        [t('username'), <bdi key="u">@{data.username}</bdi>],
                        [
                            t('previousAddresses'),
                            data.previousAddresses.length ? (
                                <bdi dir="ltr">{data.previousAddresses.join(', ')}</bdi>
                            ) : (
                                na
                            )
                        ],
                        [t('usernameChanged'), time(data.usernameChangedAt)],
                        [
                            t('publicLink'),
                            data.profilePublic ? (
                                <a
                                    className="text-link"
                                    href={`${site}/${locale}/profile/${data.publicLinkId}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    dir="ltr"
                                >
                                    /{data.publicHandle}
                                </a>
                            ) : (
                                <bdi dir="ltr">/{data.publicHandle}</bdi>
                            )
                        ],
                        [t('profileVisibility'), t(data.profilePublic ? 'public' : 'hidden')],
                        [
                            t('messaging'),
                            t(
                                data.messagingLocked
                                    ? 'messagingLocked'
                                    : data.receiveMessages
                                      ? 'open'
                                      : 'paused'
                            )
                        ],
                        [
                            t('replyDefault'),
                            t(data.defaultReplyVisibility === 'public' ? 'public' : 'private')
                        ],
                        [t('language'), language],
                        [
                            t('links'),
                            links.length ? (
                                <span className="admin-links">
                                    {links.map(([name, url]) => (
                                        <a
                                            key={name}
                                            className="text-link"
                                            href={url}
                                            target="_blank"
                                            rel="noreferrer nofollow"
                                            dir="ltr"
                                        >
                                            {name}
                                        </a>
                                    ))}
                                </span>
                            ) : (
                                na
                            )
                        ],
                        [
                            t('notifications'),
                            data.notifications
                                ? Object.entries(data.notifications)
                                      .map(
                                          ([category, value]) =>
                                              `${notify(category)}: ${
                                                  [
                                                      value.inApp && notify('inApp'),
                                                      value.push && notify('push'),
                                                      value.email !== 'off' &&
                                                          notify('email') + ' (' + notify(value.email) + ')'
                                                  ]
                                                      .filter(Boolean)
                                                      .join(', ') || notify('off')
                                              }`
                                      )
                                      .join(' · ')
                                : na
                        ]
                    ]}
                />
                <h3>{t('bio')}</h3>
                {data.bio ? (
                    <p className="message-content" dir="auto">
                        {data.bio}
                    </p>
                ) : (
                    <p>{na}</p>
                )}
                {!data.profilePublic && <p className="fine-print">{t('privateProfile')}</p>}
            </Section>

            <Section id="account" title={t('account')}>
                <Facts
                    items={[
                        [t('joined'), time(data.createdAt)],
                        [t('lastActive'), time(data.lastActiveAt)],
                        [
                            t('signIn'),
                            data.signIn.length ? (
                                <span className="admin-links">
                                    {data.signIn.map((method) => {
                                        const since =
                                            method === 'password' ? undefined : data.connected?.[method];
                                        return (
                                            <span key={method}>
                                                {t('method.' + method)}
                                                {since && (
                                                    <>
                                                        {' ('}
                                                        <LocalTime value={since} style={dateOnlyStyle} />)
                                                    </>
                                                )}
                                            </span>
                                        );
                                    })}
                                </span>
                            ) : (
                                na
                            )
                        ],
                        [t('email'), <EmailState key="e" email={data.email} status={data.emailStatus} />],
                        [t('emailVerified'), time(data.emailVerifiedAt)],
                        ...(data.status === 'suspended'
                            ? [
                                  [
                                      t('suspendedUntil'),
                                      data.suspendedUntil ? time(data.suspendedUntil) : t('indefinitely')
                                  ] as Fact
                              ]
                            : []),
                        [t('staffRole'), data.role ? t('role.' + data.role) : t('no')],
                        [t('blockedSenders'), format.number(data.counts.blockedSenders)]
                    ]}
                />
            </Section>

            <Section id="sessions" title={t('section.sessions')}>
                {data.sessions.length ? (
                    <ul className="session-list">
                        {data.sessions.map((session) => (
                            <li className="session-item" key={session.id}>
                                <div className="session-title">
                                    <strong>{sessionsT(session.device?.type || 'unknown')}</strong>
                                </div>
                                <Facts
                                    items={[
                                        [sessionsT('browser'), session.device?.browser || na],
                                        [sessionsT('os'), session.device?.os || na],
                                        [sessionsT('created'), time(session.createdAt)],
                                        [sessionsT('activity'), time(session.lastActiveAt)],
                                        [sessionsT('expires'), time(session.expiresAt)]
                                    ]}
                                />
                                {manage && (
                                    <button
                                        type="button"
                                        className="button secondary small"
                                        onClick={() =>
                                            ask(
                                                { kind: 'sessions/revoke', session: session.id },
                                                'revokeSession',
                                                true
                                            )
                                        }
                                    >
                                        {sessionsT('revoke')}
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{t('noSessions')}</p>
                )}
                {manage && data.sessions.length > 1 && (
                    <button
                        type="button"
                        className="button secondary"
                        onClick={() => ask({ kind: 'sessions/revoke' }, 'revokeSessions', true)}
                    >
                        {t('revokeSessions')}
                    </button>
                )}
            </Section>

            <Section id="activity" title={t('section.activity')}>
                <Stats
                    items={(
                        [
                            'received',
                            'answered',
                            'published',
                            'followUps',
                            'blockedSenders',
                            'reportsAbout',
                            'reportsFiled',
                            'sessions'
                        ] as const
                    ).map((name) => [t('count.' + name), format.number(data.counts[name])])}
                />
                <Activity id={id} />
            </Section>

            <Section id="published" title={t('section.published')}>
                <Published id={id} />
            </Section>

            <Section id="reports" title={t('section.reports')}>
                <h3>{t('reportsAbout')}</h3>
                <Reports items={data.reports} empty={t('noReports')} />
                <h3>{t('reportsFiledBy')}</h3>
                <Reports items={data.reportsFiled} empty={t('noReportsFiled')} />
            </Section>

            {data.timeline && (
                <Section id="timeline" title={t('section.timeline')}>
                    {data.timeline.length ? (
                        <ol className="admin-list">
                            {data.timeline.map((entry) => (
                                <li key={entry.id}>
                                    <code dir="ltr">{entry.action}</code>
                                    <span className={'badge ' + entry.outcome}>
                                        {t('outcomes.' + entry.outcome)}
                                    </span>
                                    <bdi>{entry.actor ?? t('systemActor')}</bdi>
                                    <LocalTime value={entry.createdAt} />
                                    {entry.reason && <span dir="auto">“{entry.reason}”</span>}
                                    {(entry.before || entry.after) && (
                                        <small dir="ltr" className="admin-change">
                                            {changes(entry.before)} → {changes(entry.after)}
                                        </small>
                                    )}
                                </li>
                            ))}
                        </ol>
                    ) : (
                        <p>{t('noTimeline')}</p>
                    )}
                </Section>
            )}

            {!self && (admin.can('users.manage') || (admin.can('users.content') && removable.length > 0)) && (
                <section className="panel admin-section">
                    <h2>{t('actions')}</h2>
                    <div className="button-row">
                        {manage && !data.role && (
                            <button
                                type="button"
                                className={data.status === 'suspended' ? 'button secondary' : 'button danger'}
                                onClick={() =>
                                    data.status === 'suspended'
                                        ? ask({ kind: 'unsuspend' }, 'unsuspend')
                                        : ask({ kind: 'suspend', days }, 'suspend', true)
                                }
                            >
                                {t(data.status === 'suspended' ? 'unsuspend' : 'suspend')}
                            </button>
                        )}
                        {manage && (
                            <button
                                type="button"
                                className="button secondary"
                                onClick={() =>
                                    ask(
                                        { kind: 'messaging', locked: !data.messagingLocked },
                                        data.messagingLocked ? 'unlockMessaging' : 'lockMessaging',
                                        !data.messagingLocked
                                    )
                                }
                            >
                                {t(data.messagingLocked ? 'unlockMessaging' : 'lockMessaging')}
                            </button>
                        )}
                        {admin.can('users.content') &&
                            removable.map((field) => (
                                <button
                                    key={field}
                                    type="button"
                                    className="button secondary"
                                    onClick={() =>
                                        ask({ kind: 'content/remove', field }, 'remove.' + field, true)
                                    }
                                >
                                    {t('remove.' + field)}
                                </button>
                            ))}
                    </div>
                </section>
            )}
            {pending && action && (
                <ActionDialog
                    title={t(pending.key)}
                    body={t('confirm.' + pending.key.split('.')[0])}
                    action={t(pending.key)}
                    danger={pending.danger}
                    run={(reason) => runUserAction(id, action, reason)}
                    onDone={() => void client.invalidateQueries({ queryKey: key })}
                    onClose={() => setPending(undefined)}
                >
                    {pending.action.kind === 'suspend' && (
                        <label className="field">
                            {t('duration')}
                            <select
                                value={days ?? ''}
                                onChange={(event) =>
                                    setDays(event.target.value ? Number(event.target.value) : null)
                                }
                            >
                                {[1, 7, 30, 90].map((value) => (
                                    <option key={value} value={value}>
                                        {t('days', { count: value })}
                                    </option>
                                ))}
                                <option value="">{t('indefinitely')}</option>
                            </select>
                        </label>
                    )}
                </ActionDialog>
            )}
        </div>
    );
}
