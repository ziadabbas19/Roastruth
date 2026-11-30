'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import { getSystem } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';

export default function AdminSystem() {
    const t = useTranslations('admin');
    const format = useFormatter();
    const system = useQuery({
        queryKey: ['private', 'admin', 'system'],
        queryFn: ({ signal }) => getSystem(signal),
        refetchInterval: 60000
    });
    if (system.isPending) return <Loading block />;
    if (system.isError) return <Failure error={system.error} retry={() => void system.refetch()} />;
    const data = system.data;
    const pending = data.migrations.pending.length;
    return (
        <div className="app-flow">
            <header className="page-heading">
                <h1>{t('system')}</h1>
                <p>{t('systemIntro')}</p>
            </header>
            <section className="panel admin-section">
                <h2>{t('application')}</h2>
                <dl className="admin-facts">
                    <dt>{t('version')}</dt>
                    <dd dir="ltr">
                        {data.version}
                        {data.commit && ' · ' + data.commit}
                    </dd>
                    <dt>{t('runtime')}</dt>
                    <dd dir="ltr">{data.node}</dd>
                    <dt>{t('started')}</dt>
                    <dd>
                        <LocalTime value={data.startedAt} />
                    </dd>
                </dl>
            </section>
            <section className="panel admin-section">
                <h2>{t('migrations')}</h2>
                <p className={pending ? 'notice error-notice' : 'notice'}>
                    {pending ? (
                        <AlertTriangle size={18} aria-hidden="true" />
                    ) : (
                        <CheckCircle2 size={18} aria-hidden="true" />
                    )}
                    {pending
                        ? t('migrationsPending', { count: pending })
                        : t('migrationsCurrent', { count: data.migrations.applied })}
                </p>
                {pending > 0 && (
                    <ul dir="ltr">
                        {data.migrations.pending.map((name) => (
                            <li key={name}>
                                <code>{name}</code>
                            </li>
                        ))}
                    </ul>
                )}
                {data.migrations.latest && (
                    <p className="fine-print" dir="ltr">
                        {data.migrations.latest}
                    </p>
                )}
            </section>
            <section className="panel admin-section">
                <h2>{t('delivery')}</h2>
                <div className="admin-table-wrap">
                    <table className="admin-table admin-cards">
                        <thead>
                            <tr>
                                <th scope="col">{t('channel')}</th>
                                <th scope="col">{t('failed24h')}</th>
                                <th scope="col">{t('failed7d')}</th>
                                <th scope="col">{t('queued')}</th>
                                <th scope="col">{t('expired')}</th>
                                <th scope="col">{t('oldestQueued')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {data.delivery.map((row) => (
                                <tr key={row.channel}>
                                    <td>
                                        {t('channels.' + row.channel)}
                                        {!row.configured && (
                                            <span className="badge">{t('notConfigured')}</span>
                                        )}
                                    </td>
                                    <td data-label={t('failed24h')}>
                                        {row.failed24h > 0 && <AlertTriangle size={14} aria-hidden="true" />}{' '}
                                        {format.number(row.failed24h)}
                                    </td>
                                    <td data-label={t('failed7d')}>{format.number(row.failed7d)}</td>
                                    <td data-label={t('queued')}>{format.number(row.pending)}</td>
                                    <td data-label={t('expired')}>{format.number(row.expired)}</td>
                                    <td data-label={t('oldestQueued')}>
                                        {row.oldestPending ? <LocalTime value={row.oldestPending} /> : '—'}
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
}
