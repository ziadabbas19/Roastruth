'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import { Confirm } from '@/components/confirm';
import {
    decideReport,
    getReport,
    getReportQueue,
    httpStatus,
    type ReportDecision,
    type ReportStatus
} from '@/lib/api';

export default function ModerationQueue() {
    const t = useTranslations('moderation');
    const common = useTranslations('common');
    const format = useFormatter();
    const client = useQueryClient();
    const [status, setStatus] = useState<ReportStatus | 'all'>('pending');
    const [selection, setSelection] = useState<string>();
    const [confirmation, setConfirmation] = useState<ReportDecision>();
    const reports = useInfiniteQuery({
        queryKey: ['private', 'moderation', 'queue', status],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getReportQueue(status, pageParam, signal),
        getNextPageParam: (page) => page.nextCursor,
        staleTime: 0
    });
    const detail = useQuery({
        queryKey: ['private', 'moderation', 'report', selection],
        enabled: Boolean(selection) && reports.isSuccess,
        queryFn: ({ signal }) => getReport(selection!, signal),
        staleTime: 0
    });
    const decision = useMutation({
        mutationFn: ({ id, action }: { id: string; action: ReportDecision }) => decideReport(id, action),
        async onSuccess() {
            setConfirmation(undefined);
            setSelection(undefined);
            await client.invalidateQueries({ queryKey: ['private', 'moderation'] });
        }
    });
    const formatDate = (date: string) =>
        format.dateTime(new Date(date), {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
        });
    const items = Array.from(
        new Map(
            reports.data?.pages.flatMap((page) => page.reports.map((item) => [item.id, item] as const))
        ).values()
    );
    return (
        <div className="app-flow narrow-flow">
            <header className="page-heading">
                <h1>{t('queue')}</h1>
                <p>{t('intro')}</p>
            </header>
            {reports.isPending ? (
                <Loading block />
            ) : reports.isError && (!reports.data || httpStatus(reports.error) === 403) ? (
                httpStatus(reports.error) === 403 ? (
                    <p role="alert" className="notice error-notice">
                        {t('forbidden')}
                    </p>
                ) : (
                    <Failure error={reports.error} retry={() => void reports.refetch()} />
                )
            ) : (
                <>
                    <label className="field">
                        {t('status')}
                        <select
                            value={status}
                            onChange={(event) => {
                                setStatus(event.target.value as ReportStatus | 'all');
                                setSelection(undefined);
                            }}
                        >
                            {(['pending', 'reviewed', 'dismissed', 'all'] as const).map((key) => (
                                <option key={key} value={key}>
                                    {t(key)}
                                </option>
                            ))}
                        </select>
                    </label>
                    {items.length ? (
                        <ul className="message-list">
                            {items.map((report) => (
                                <li className="panel message-card" key={report.id}>
                                    <header>
                                        <div>
                                            {report.target === 'publicReply' && <>{t('publicTarget')} · </>}
                                            <strong>{t(report.category)}</strong> · {t(report.status)}
                                        </div>
                                        <time dateTime={report.createdAt}>
                                            {formatDate(report.createdAt)}
                                        </time>
                                    </header>
                                    <button
                                        className="text-link"
                                        type="button"
                                        aria-expanded={selection === report.id}
                                        onClick={() =>
                                            setSelection(selection === report.id ? undefined : report.id)
                                        }
                                    >
                                        {t('view')}
                                    </button>
                                    {selection === report.id &&
                                        (detail.isPending ? (
                                            <Loading />
                                        ) : detail.isError ? (
                                            <Failure
                                                error={detail.error}
                                                retry={() => void detail.refetch()}
                                            />
                                        ) : (
                                            detail.data && (
                                                <>
                                                    <h2>{t('reportedContent')}</h2>
                                                    <p className="message-content" dir="auto">
                                                        {detail.data.content}
                                                    </p>
                                                    {detail.data.replySnapshot && (
                                                        <>
                                                            <h2>{t('reportedReply')}</h2>
                                                            <p className="message-content" dir="auto">
                                                                {detail.data.replySnapshot}
                                                            </p>
                                                        </>
                                                    )}
                                                    {detail.data.description && (
                                                        <>
                                                            <h2>{t('descriptionLabel')}</h2>
                                                            <p className="message-content" dir="auto">
                                                                {detail.data.description}
                                                            </p>
                                                        </>
                                                    )}
                                                    {detail.data.status === 'pending' && (
                                                        <div className="button-row">
                                                            <button
                                                                type="button"
                                                                className="button secondary"
                                                                onClick={() => {
                                                                    decision.reset();
                                                                    setConfirmation('reviewed');
                                                                }}
                                                            >
                                                                <ShieldCheck size={17} />
                                                                {t('review')}
                                                            </button>
                                                            <button
                                                                type="button"
                                                                className="button secondary"
                                                                onClick={() => {
                                                                    decision.reset();
                                                                    setConfirmation('dismissed');
                                                                }}
                                                            >
                                                                {t('dismiss')}
                                                            </button>
                                                            {detail.data.target === 'publicReply' && (
                                                                <button
                                                                    type="button"
                                                                    className="button danger"
                                                                    onClick={() => {
                                                                        decision.reset();
                                                                        setConfirmation('restricted');
                                                                    }}
                                                                >
                                                                    {t('restrict')}
                                                                </button>
                                                            )}
                                                        </div>
                                                    )}
                                                </>
                                            )
                                        ))}
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="panel empty">{t('empty')}</p>
                    )}
                    {reports.isFetchNextPageError && <Failure error={reports.error} />}
                    {reports.hasNextPage && (
                        <button
                            type="button"
                            className="button secondary load-more"
                            disabled={reports.isFetchingNextPage}
                            onClick={() => void reports.fetchNextPage()}
                        >
                            {reports.isFetchingNextPage ? common('loading') : t('more')}
                        </button>
                    )}
                </>
            )}
            {selection && confirmation && (
                <Confirm
                    title={t('confirmDecision')}
                    body={t(confirmation === 'restricted' ? 'restrictBody' : 'decisionBody')}
                    action={t(
                        confirmation === 'restricted'
                            ? 'restrict'
                            : confirmation === 'reviewed'
                              ? 'review'
                              : 'dismiss'
                    )}
                    busy={decision.isPending}
                    error={decision.isError ? <Failure error={decision.error} /> : undefined}
                    onClose={() => setConfirmation(undefined)}
                    onConfirm={() => decision.mutate({ id: selection, action: confirmation })}
                />
            )}
        </div>
    );
}
