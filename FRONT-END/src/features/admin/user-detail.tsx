'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Avatar } from '@/components/avatar';
import { Failure, Loading } from '@/components/feedback';
import { httpStatus } from '@/lib/api';
import { getUser, runUserAction, type UserAction, type UserDetail } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';
import { ActionDialog } from './access';
import { useAdmin } from './shell';

type Pending = { action: UserAction; key: string; danger?: boolean };

export default function AdminUser({ id }: { id: string }) {
    const t = useTranslations('admin');
    const moderation = useTranslations('moderation');
    const locale = useLocale();
    const format = useFormatter();
    const admin = useAdmin();
    const client = useQueryClient();
    const [pending, setPending] = useState<Pending>();
    const [days, setDays] = useState<number | null>(7);
    const [email, setEmail] = useState<string>();
    const key = ['private', 'admin', 'user', id];
    const user = useQuery({ queryKey: key, queryFn: ({ signal }) => getUser(id, signal) });
    if (user.isPending) return <Loading block />;
    if (user.isError)
        return httpStatus(user.error) === 404 ? (
            <p className="panel empty">{t('userMissing')}</p>
        ) : (
            <Failure error={user.error} retry={() => void user.refetch()} />
        );
    const data: UserDetail = user.data;
    const self = data.username === admin.username;
    const ask = (action: UserAction, name: string, danger = false) =>
        setPending({ action, key: name, danger });
    const action =
        pending && (pending.action.kind === 'suspend' ? { ...pending.action, days } : pending.action);
    return (
        <div className="app-flow">
            <Link className="text-link" href={'/' + locale + '/admin/users'}>
                <ArrowLeft size={16} className="directional" />
                {t('users')}
            </Link>
            <header className="panel admin-user-head">
                <Avatar
                    name={data.displayName || data.username}
                    avatarKey={data.avatarKey}
                    linkId={data.publicLinkId ?? undefined}
                />
                <div>
                    <h1 dir="auto">{data.displayName || data.username}</h1>
                    <bdi className="profile-handle">@{data.username}</bdi>
                </div>
                <span className={'badge ' + data.status}>{t('accountStatus.' + data.status)}</span>
                {data.role && <span className="badge">{t('role.' + data.role)}</span>}
            </header>
            <section className="panel admin-section">
                <h2>{t('account')}</h2>
                <dl className="admin-facts">
                    <dt>{t('joined')}</dt>
                    <dd>
                        <LocalTime value={data.createdAt} />
                    </dd>
                    <dt>{t('email')}</dt>
                    <dd dir="ltr">
                        {email ?? data.email ?? '—'} {data.emailVerified ? '✓' : ''}
                    </dd>
                    {data.status === 'suspended' && (
                        <>
                            <dt>{t('suspendedUntil')}</dt>
                            <dd>
                                {data.suspendedUntil ? (
                                    <LocalTime value={data.suspendedUntil} />
                                ) : (
                                    t('indefinitely')
                                )}
                            </dd>
                        </>
                    )}
                    <dt>{t('profileVisibility')}</dt>
                    <dd>{t(data.profilePublic ? 'public' : 'hidden')}</dd>
                    <dt>{t('messaging')}</dt>
                    <dd>
                        {t(
                            data.messagingLocked
                                ? 'messagingLocked'
                                : data.receiveMessages
                                  ? 'open'
                                  : 'paused'
                        )}
                    </dd>
                </dl>
                <dl className="owner-stats">
                    {(Object.keys(data.counts) as (keyof UserDetail['counts'])[]).map((name) => (
                        <div key={name}>
                            <dt>{t('count.' + name)}</dt>
                            <dd>{format.number(data.counts[name])}</dd>
                        </div>
                    ))}
                </dl>
                {data.bio && (
                    <>
                        <h3>{t('bio')}</h3>
                        <p className="message-content" dir="auto">
                            {data.bio}
                        </p>
                    </>
                )}
                {!data.profilePublic && <p className="fine-print">{t('privateProfile')}</p>}
            </section>
            {!self && (
                <section className="panel admin-section">
                    <h2>{t('actions')}</h2>
                    <div className="button-row">
                        {admin.can('users.email') && !email && (
                            <button
                                type="button"
                                className="button secondary"
                                onClick={() => ask({ kind: 'email' }, 'revealEmail')}
                            >
                                {t('revealEmail')}
                            </button>
                        )}
                        {admin.can('users.manage') && !data.role && (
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
                        {admin.can('users.manage') && (
                            <>
                                <button
                                    type="button"
                                    className="button secondary"
                                    onClick={() => ask({ kind: 'sessions/revoke' }, 'revokeSessions', true)}
                                >
                                    {t('revokeSessions')}
                                </button>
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
                            </>
                        )}
                        {admin.can('users.content') &&
                            (['avatar', 'cover', 'bio'] as const)
                                .filter(
                                    (field) =>
                                        data[
                                            field === 'avatar'
                                                ? 'hasAvatar'
                                                : field === 'cover'
                                                  ? 'hasCover'
                                                  : 'hasBio'
                                        ]
                                )
                                .map((field) => (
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
            <section className="panel admin-section">
                <h2>{t('reportsAbout')}</h2>
                {data.reports.length ? (
                    <ul className="admin-list">
                        {data.reports.map((report) => (
                            <li key={report.id}>
                                <Link
                                    className="text-link"
                                    href={`/${locale}/admin/reports?report=${report.id}`}
                                >
                                    {moderation(report.category)}
                                </Link>
                                <span className="badge">{moderation(report.status)}</span>
                                <LocalTime value={report.createdAt} />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p>{t('noReports')}</p>
                )}
            </section>
            {pending && action && (
                <ActionDialog
                    title={t(pending.key)}
                    body={t('confirm.' + pending.key.split('.')[0])}
                    action={t(pending.key)}
                    danger={pending.danger}
                    run={(reason) => runUserAction(id, action, reason)}
                    onDone={(result) => {
                        if (pending.action.kind === 'email') setEmail((result as { email: string }).email);
                        void client.invalidateQueries({ queryKey: key });
                    }}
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
