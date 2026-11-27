'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Archive,
    ArchiveRestore,
    CheckCheck,
    Flag,
    Inbox as InboxIcon,
    Mail,
    MailOpen,
    Trash2
} from 'lucide-react';
import { Confirm } from '@/components/confirm';
import { ReportDialog } from '@/features/moderation/report-dialog';
import { Failure, Loading } from '@/components/feedback';
import {
    getInbox,
    deleteMessage,
    markAllRead,
    updateMessage,
    type InboxFilters,
    type InboxMessage
} from '@/lib/api';
import { inboxKey, unreadKey, unreadQuery } from '@/lib/queries';

type Command = { id: string; read?: boolean; archived?: boolean } | 'all';

export default function Inbox() {
    const t = useTranslations('inbox');
    const common = useTranslations('common');
    const moderation = useTranslations('moderation');
    const locale = useLocale();
    const format = useFormatter();
    const client = useQueryClient();
    const [filters, setFilters] = useState<InboxFilters>({ folder: 'inbox', status: 'all', sort: 'newest' });
    const [selected, setSelected] = useState<InboxMessage>();
    const [reportedMessage, setReportedMessage] = useState<InboxMessage>();
    const unread = useQuery(unreadQuery);
    const query = useInfiniteQuery({
        queryKey: [...inboxKey, filters],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getInbox(filters, pageParam, signal),
        getNextPageParam: (page) => page.nextCursor
    });
    const updateCache = () =>
        Promise.all([
            client.invalidateQueries({ queryKey: inboxKey }),
            client.invalidateQueries({ queryKey: unreadKey })
        ]);
    const change = useMutation({
        mutationFn: (action: Command) =>
            action === 'all'
                ? markAllRead()
                : updateMessage(action.id, { read: action.read, archived: action.archived }),
        onSuccess: updateCache
    });
    const remove = useMutation({
        mutationFn: deleteMessage,
        async onSuccess() {
            setSelected(undefined);
            await updateCache();
        }
    });
    const seen = new Map<string, InboxMessage>();
    for (const page of query.data?.pages || [])
        for (const message of page.messages) {
            if (!seen.has(message.id)) seen.set(message.id, message);
        }

    return (
        <div className="app-flow">
            <header className="page-heading inbox-heading">
                <div>
                    <h1>{t('title')}</h1>
                    <p>{t('intro')}</p>
                    {unread.data !== undefined && (
                        <p role="status" className="unread-copy">
                            {t('unread', { count: unread.data })}
                        </p>
                    )}
                </div>
                <button
                    type="button"
                    className="button secondary"
                    disabled={!unread.data || change.isPending}
                    onClick={() => change.mutate('all')}
                >
                    <CheckCheck size={18} />
                    {t('readAll')}
                </button>
            </header>
            <div className="filters">
                <label className="field">
                    {t('folder')}
                    <select
                        value={filters.folder}
                        onChange={(e) =>
                            setFilters({ ...filters, folder: e.target.value as InboxFilters['folder'] })
                        }
                    >
                        <option value="inbox">{t('active')}</option>
                        <option value="archive">{t('archive')}</option>
                        <option value="all">{t('all')}</option>
                    </select>
                </label>
                <label className="field">
                    {t('state')}
                    <select
                        value={filters.status}
                        onChange={(e) =>
                            setFilters({ ...filters, status: e.target.value as InboxFilters['status'] })
                        }
                    >
                        <option value="all">{t('allStates')}</option>
                        <option value="unread">{t('unreadState')}</option>
                        <option value="read">{t('readState')}</option>
                    </select>
                </label>
                <label className="field">
                    {t('sort')}
                    <select
                        value={filters.sort}
                        onChange={(e) =>
                            setFilters({ ...filters, sort: e.target.value as InboxFilters['sort'] })
                        }
                    >
                        <option value="newest">{t('newest')}</option>
                        <option value="oldest">{t('oldest')}</option>
                    </select>
                </label>
            </div>
            {unread.isError && <Failure error={unread.error} retry={() => void unread.refetch()} />}
            {change.isError && <Failure error={change.error} />}
            {query.isPending ? (
                <div className="message-list">
                    <Loading block />
                    <div className="panel skeleton" aria-hidden="true" />
                    <div className="panel skeleton" aria-hidden="true" />
                </div>
            ) : query.isError && !query.data ? (
                <Failure error={query.error} retry={() => void query.refetch()} />
            ) : seen.size === 0 ? (
                <div className="panel empty">
                    <InboxIcon size={28} />
                    <h2>{t('empty')}</h2>
                    <p>{t('emptyBody')}</p>
                    <Link className="text-link" href={`/${locale}/app/share`}>
                        {t('sharing')}
                    </Link>
                </div>
            ) : (
                <ul className="message-list">
                    {Array.from(seen.values()).map((message) => (
                        <li key={message.id}>
                            <article className="panel message-card" data-unread={!message.readAt}>
                                <header>
                                    <span className="message-state">
                                        <span className="state-dot" />
                                        {t(message.readAt ? 'readState' : 'unreadState')}
                                    </span>
                                    <time dateTime={message.createdAt}>
                                        {format.dateTime(new Date(message.createdAt), {
                                            dateStyle: 'medium',
                                            timeStyle: 'short',
                                            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                                        })}
                                    </time>
                                </header>
                                <p className="message-content" dir="auto">
                                    {message.content}
                                </p>
                                <div className="message-actions">
                                    <button
                                        type="button"
                                        className="quiet-button"
                                        disabled={change.isPending}
                                        onClick={() =>
                                            change.mutate({ id: message.id, read: !message.readAt })
                                        }
                                    >
                                        {message.readAt ? <Mail size={17} /> : <MailOpen size={17} />}
                                        {t(message.readAt ? 'unreadAction' : 'read')}
                                    </button>
                                    <button
                                        type="button"
                                        className="quiet-button"
                                        disabled={change.isPending}
                                        onClick={() =>
                                            change.mutate({ id: message.id, archived: !message.archivedAt })
                                        }
                                    >
                                        {message.archivedAt ? (
                                            <ArchiveRestore size={17} />
                                        ) : (
                                            <Archive size={17} />
                                        )}
                                        {t(message.archivedAt ? 'restore' : 'archiveAction')}
                                    </button>
                                    <button
                                        type="button"
                                        className="quiet-button"
                                        onClick={() => setReportedMessage(message)}
                                    >
                                        <Flag size={17} />
                                        {moderation('report')}
                                    </button>
                                    <button
                                        type="button"
                                        className="quiet-button destructive"
                                        onClick={() => {
                                            remove.reset();
                                            setSelected(message);
                                        }}
                                    >
                                        <Trash2 size={17} />
                                        {t('delete')}
                                    </button>
                                </div>
                            </article>
                        </li>
                    ))}
                </ul>
            )}
            {query.isFetchNextPageError && <Failure error={query.error} />}
            {reportedMessage && (
                <ReportDialog messageId={reportedMessage.id} onClose={() => setReportedMessage(undefined)} />
            )}
            {query.hasNextPage && (
                <button
                    type="button"
                    className="button secondary load-more"
                    disabled={query.isFetching}
                    onClick={() => void query.fetchNextPage()}
                >
                    {query.isFetchingNextPage ? common('loading') : t('more')}
                </button>
            )}
            {selected && (
                <Confirm
                    title={t('deleteTitle')}
                    body={t('deleteBody')}
                    action={t('delete')}
                    danger
                    busy={remove.isPending}
                    error={remove.isError ? <Failure error={remove.error} /> : undefined}
                    onClose={() => setSelected(undefined)}
                    onConfirm={() => remove.mutate(selected.id)}
                />
            )}
        </div>
    );
}
