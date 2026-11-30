'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { getAudit, type AuditFilters } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';

const empty: AuditFilters = { actor: '', action: '', target: '', outcome: '' };
export const changes = (value: Record<string, unknown> | null) =>
    value
        ? Object.entries(value)
              .map(([key, item]) => key + ': ' + JSON.stringify(item))
              .join(', ')
        : '';

export default function AdminAudit() {
    const t = useTranslations('admin');
    const [draft, setDraft] = useState(empty);
    const [filters, setFilters] = useState(empty);
    const audit = useInfiniteQuery({
        queryKey: ['private', 'admin', 'audit', filters],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getAudit(filters, pageParam, signal),
        getNextPageParam: (page) => page.nextCursor
    });
    const entries = audit.data?.pages.flatMap((page) => page.entries) ?? [];
    const field = (name: keyof AuditFilters, labelKey: string, placeholder?: string) => (
        <label className="field">
            {t(labelKey)}
            <input
                dir="ltr"
                value={draft[name]}
                placeholder={placeholder}
                onChange={(event) => setDraft({ ...draft, [name]: event.target.value })}
            />
        </label>
    );
    return (
        <div className="app-flow">
            <header className="page-heading">
                <h1>{t('audit')}</h1>
                <p>{t('auditIntro')}</p>
            </header>
            <form
                className="admin-filters"
                role="search"
                onSubmit={(event) => {
                    event.preventDefault();
                    setFilters({
                        actor: draft.actor.trim(),
                        action: draft.action.trim().toLowerCase(),
                        target: draft.target.trim(),
                        outcome: draft.outcome
                    });
                }}
            >
                {field('actor', 'actor')}
                {field('action', 'actionFilter', 'user.')}
                {field('target', 'target', 'user:…')}
                <label className="field">
                    {t('outcome')}
                    <select
                        value={draft.outcome}
                        onChange={(event) =>
                            setDraft({ ...draft, outcome: event.target.value as AuditFilters['outcome'] })
                        }
                    >
                        <option value="">{t('anyOutcome')}</option>
                        {(['success', 'rejected', 'failed'] as const).map((key) => (
                            <option key={key} value={key}>
                                {t('outcomes.' + key)}
                            </option>
                        ))}
                    </select>
                </label>
                <button className="button secondary">{t('search')}</button>
            </form>
            {audit.isPending ? (
                <Loading block />
            ) : audit.isError && !audit.data ? (
                <Failure error={audit.error} retry={() => void audit.refetch()} />
            ) : entries.length ? (
                <div className="panel admin-table-wrap">
                    <table className="admin-table admin-cards">
                        <thead>
                            <tr>
                                <th scope="col">{t('time')}</th>
                                <th scope="col">{t('actor')}</th>
                                <th scope="col">{t('actionFilter')}</th>
                                <th scope="col">{t('target')}</th>
                                <th scope="col">{t('reason')}</th>
                                <th scope="col">{t('outcome')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {entries.map((entry) => (
                                <tr key={entry.id}>
                                    <td>
                                        <LocalTime value={entry.createdAt} />
                                    </td>
                                    <td data-label={t('actor')}>
                                        <bdi>{entry.actor ?? t('systemActor')}</bdi>
                                    </td>
                                    <td data-label={t('actionFilter')}>
                                        <code dir="ltr">{entry.action}</code>
                                        {(entry.before || entry.after) && (
                                            <small dir="ltr" className="admin-change">
                                                {changes(entry.before)} → {changes(entry.after)}
                                            </small>
                                        )}
                                    </td>
                                    <td data-label={t('target')}>
                                        <code dir="ltr">{entry.target ?? '—'}</code>
                                    </td>
                                    <td data-label={t('reason')} dir="auto">
                                        {entry.reason ?? '—'}
                                    </td>
                                    <td data-label={t('outcome')}>
                                        <span className={'badge ' + entry.outcome}>
                                            {t('outcomes.' + entry.outcome)}
                                        </span>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="panel empty">{t('noEntries')}</p>
            )}
            {audit.hasNextPage && (
                <button
                    type="button"
                    className="button secondary load-more"
                    disabled={audit.isFetchingNextPage}
                    onClick={() => void audit.fetchNextPage()}
                >
                    {t('more')}
                </button>
            )}
        </div>
    );
}
