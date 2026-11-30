'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import type { ReportStatus } from '@/lib/api';
import { getAdminReport, getReports, runReportAction, type ReportAction } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';
import { ActionDialog } from './access';
import { useAdminPaths } from './paths';

type Decision = Extract<ReportAction, { kind: 'decision' }>['decision'] | 'restore';

function ReportDetail({ id, onDecided }: { id: string; onDecided: () => void }) {
    const t = useTranslations('admin');
    const moderation = useTranslations('moderation');
    const common = useTranslations('common');
    const locale = useLocale();
    const { base, site } = useAdminPaths();
    const client = useQueryClient();
    const [note, setNote] = useState('');
    const [decision, setDecision] = useState<Decision>();
    const report = useQuery({
        queryKey: ['private', 'admin', 'report', id],
        queryFn: ({ signal }) => getAdminReport(id, signal)
    });
    const refresh = () => client.invalidateQueries({ queryKey: ['private', 'admin', 'report'] });
    const quick = useMutation({
        mutationFn: (action: ReportAction) => runReportAction(id, action),
        onSuccess: async () => {
            setNote('');
            await refresh();
        }
    });
    if (report.isPending) return <Loading />;
    if (report.isError) return <Failure error={report.error} retry={() => void report.refetch()} />;
    const data = report.data;
    const pending = data.status === 'pending';
    return (
        <div className="admin-report">
            <h3>{t(data.target === 'publicReply' ? 'reportedQuestion' : 'reportedMessage')}</h3>
            <p className="message-content" dir="auto">
                {data.content}
            </p>
            {data.replySnapshot && (
                <>
                    <h3>{moderation('reportedReply')}</h3>
                    <p className="message-content" dir="auto">
                        {data.replySnapshot}
                    </p>
                </>
            )}
            {data.description && (
                <>
                    <h3>{moderation('descriptionLabel')}</h3>
                    <p className="message-content" dir="auto">
                        {data.description}
                    </p>
                </>
            )}
            <dl className="admin-facts">
                {data.owner && (
                    <>
                        <dt>{t('contentOwner')}</dt>
                        <dd>
                            <Link className="text-link" href={`${base}/users/${data.ownerId}`}>
                                <bdi>{data.owner}</bdi>
                            </Link>
                        </dd>
                    </>
                )}
                <dt>{t('assignee')}</dt>
                <dd>{data.assignee ? <bdi>{data.assignee}</bdi> : t('unassigned')}</dd>
                {data.target === 'publicReply' && (
                    <>
                        <dt>{t('publicState')}</dt>
                        <dd>
                            {data.restricted ? t('hiddenByStaff') : data.slug ? t('live') : t('notPublic')}
                            {data.slug && (
                                <Link
                                    className="text-link"
                                    href={`${site}/${locale}/r/${data.slug}`}
                                    target="_blank"
                                >
                                    <ExternalLink size={14} />
                                </Link>
                            )}
                        </dd>
                    </>
                )}
            </dl>
            <div className="button-row">
                <button
                    type="button"
                    className="button secondary small"
                    disabled={quick.isPending}
                    onClick={() => quick.mutate({ kind: 'assign', assignee: data.assignee ? null : 'me' })}
                >
                    {t(data.assignee ? 'unassign' : 'assignMe')}
                </button>
                {pending && (
                    <>
                        <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setDecision('reviewed')}
                        >
                            {moderation('review')}
                        </button>
                        <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setDecision('dismissed')}
                        >
                            {moderation('dismiss')}
                        </button>
                        {data.target === 'publicReply' && (
                            <button
                                type="button"
                                className="button danger small"
                                onClick={() => setDecision('restricted')}
                            >
                                {t('hideContent')}
                            </button>
                        )}
                    </>
                )}
                {data.restricted && (
                    <button
                        type="button"
                        className="button secondary small"
                        onClick={() => setDecision('restore')}
                    >
                        {t('restoreContent')}
                    </button>
                )}
            </div>
            {quick.isError && <Failure error={quick.error} />}
            <h3>{t('notes')}</h3>
            {data.notes.length ? (
                <ul className="admin-list">
                    {data.notes.map((item) => (
                        <li key={item.id}>
                            <p className="message-content" dir="auto">
                                {item.note}
                            </p>
                            <small>
                                <bdi>{item.author ?? '—'}</bdi> · <LocalTime value={item.createdAt} />
                            </small>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="fine-print">{t('noNotes')}</p>
            )}
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    quick.mutate({ kind: 'notes', note: note.trim() });
                }}
            >
                <label className="field">
                    {t('addNote')}
                    <textarea
                        dir="auto"
                        rows={2}
                        maxLength={1000}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                    />
                </label>
                <button className="button secondary small" disabled={!note.trim() || quick.isPending}>
                    {quick.isPending ? common('loading') : t('saveNote')}
                </button>
            </form>
            {data.history.length > 0 && (
                <>
                    <h3>{t('history')}</h3>
                    <ul className="admin-list">
                        {data.history.map((entry) => (
                            <li key={entry.id}>
                                <span>{t('action.' + entry.action.replace(/\./g, '_'))}</span>
                                <small>
                                    <bdi>{entry.actor ?? t('systemActor')}</bdi> ·{' '}
                                    <LocalTime value={entry.createdAt} />
                                    {entry.reason && <> · {entry.reason}</>}
                                </small>
                            </li>
                        ))}
                    </ul>
                </>
            )}
            {decision && (
                <ActionDialog
                    title={t('decision.' + decision)}
                    body={t('decisionBody.' + decision)}
                    action={t('decision.' + decision)}
                    danger={decision === 'restricted'}
                    reason={decision === 'restricted' || decision === 'restore'}
                    run={(reason) =>
                        runReportAction(
                            id,
                            decision === 'restore'
                                ? { kind: 'restore', reason }
                                : { kind: 'decision', decision, ...(reason && { reason }) }
                        )
                    }
                    onDone={() => {
                        if (decision !== 'restore') onDecided();
                        void client.invalidateQueries({ queryKey: ['private', 'admin'] });
                    }}
                    onClose={() => setDecision(undefined)}
                />
            )}
        </div>
    );
}

export default function AdminReports() {
    const t = useTranslations('admin');
    const moderation = useTranslations('moderation');
    const initial = useSearchParams().get('report');
    const [status, setStatus] = useState<ReportStatus | 'all'>(initial ? 'all' : 'pending');
    const [assigned, setAssigned] = useState<'all' | 'me' | 'unassigned'>('all');
    const [selection, setSelection] = useState<string | undefined>(initial ?? undefined);
    const reports = useInfiniteQuery({
        queryKey: ['private', 'admin', 'reports', status, assigned],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getReports({ status, assigned }, pageParam, signal),
        getNextPageParam: (page) => page.nextCursor
    });
    const items = reports.data?.pages.flatMap((page) => page.reports) ?? [];
    return (
        <div className="app-flow">
            <header className="page-heading">
                <h1>{t('reports')}</h1>
                <p>{t('reportsIntro')}</p>
            </header>
            <div className="admin-filters">
                <label className="field">
                    {moderation('status')}
                    <select
                        value={status}
                        onChange={(event) => setStatus(event.target.value as ReportStatus | 'all')}
                    >
                        {(['pending', 'reviewed', 'dismissed', 'all'] as const).map((key) => (
                            <option key={key} value={key}>
                                {moderation(key)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('assignee')}
                    <select
                        value={assigned}
                        onChange={(event) => setAssigned(event.target.value as 'all' | 'me' | 'unassigned')}
                    >
                        {(['all', 'me', 'unassigned'] as const).map((key) => (
                            <option key={key} value={key}>
                                {t('assigned.' + key)}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {reports.isPending ? (
                <Loading block />
            ) : reports.isError && !reports.data ? (
                <Failure error={reports.error} retry={() => void reports.refetch()} />
            ) : items.length || selection ? (
                <ul className="message-list">
                    {selection && !items.some((item) => item.id === selection) && (
                        <li className="panel message-card">
                            <ReportDetail id={selection} onDecided={() => setSelection(undefined)} />
                        </li>
                    )}
                    {items.map((report) => (
                        <li className="panel message-card" key={report.id}>
                            <header>
                                <div>
                                    {report.target === 'publicReply' && <>{moderation('publicTarget')} · </>}
                                    <strong>{moderation(report.category)}</strong> ·{' '}
                                    {moderation(report.status)}
                                    {report.assignee && (
                                        <>
                                            {' · '}
                                            <bdi>{report.assignee}</bdi>
                                        </>
                                    )}
                                    {report.notes > 0 && <> · {t('noteCount', { count: report.notes })}</>}
                                </div>
                                <LocalTime value={report.createdAt} />
                            </header>
                            <button
                                className="text-link"
                                type="button"
                                aria-expanded={selection === report.id}
                                onClick={() => setSelection(selection === report.id ? undefined : report.id)}
                            >
                                {moderation('view')}
                            </button>
                            {selection === report.id && (
                                <ReportDetail id={report.id} onDecided={() => setSelection(undefined)} />
                            )}
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="panel empty">{moderation('empty')}</p>
            )}
            {reports.hasNextPage && (
                <button
                    type="button"
                    className="button secondary load-more"
                    disabled={reports.isFetchingNextPage}
                    onClick={() => void reports.fetchNextPage()}
                >
                    {moderation('more')}
                </button>
            )}
        </div>
    );
}
