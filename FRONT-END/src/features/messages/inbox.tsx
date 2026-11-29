'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations, useFormatter } from 'next-intl';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Archive,
    ArchiveRestore,
    BadgeCheck,
    Ban,
    CheckCheck,
    Flag,
    Globe,
    Lock,
    Reply as ReplyIcon,
    Pencil,
    Share2,
    Inbox as InboxIcon,
    Mail,
    MailOpen,
    Trash2,
    Search
} from 'lucide-react';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { MessageMenu } from './message-menu';
import { toast } from 'sonner';
import { ReplyComposer } from '@/features/replies/composer';
import { ShareReply } from '@/features/replies/share-reply';
import { Confirm } from '@/components/confirm';
import { ReportDialog } from '@/features/moderation/report-dialog';
import { Failure, Loading } from '@/components/feedback';
import {
    getInbox,
    changeReplyVisibility,
    deleteReply,
    avatarPath,
    deleteMessage,
    blockSender,
    markAllRead,
    updateMessage,
    type InboxFilters,
    type InboxMessage,
    type Reply
} from '@/lib/api';
import { label } from '@/features/library/types';
import { clip, qaPath } from '@/features/share/qa-share';
import { productApi } from '@/lib/api';
import type { Prompt } from '@/features/studio/card';
import { inboxKey, unreadKey, unreadQuery, profileQuery } from '@/lib/queries';

type Command = { id: string; read?: boolean; archived?: boolean } | 'all';

export default function Inbox() {
    const t = useTranslations('inbox');
    const notifications = useTranslations('notifications');
    const target = useSearchParams().get('message');
    const replyText = useTranslations('reply');
    const common = useTranslations('common');
    const moderation = useTranslations('moderation');
    const locale = useLocale();
    const format = useFormatter();
    const client = useQueryClient();
    const [filters, setFilters] = useState<InboxFilters>({
        folder: 'inbox',
        status: 'all',
        reply: 'all',
        sort: 'newest'
    });
    const [searchInput, setSearchInput] = useState('');
    useEffect(() => {
        const timer = window.setTimeout(
            () => setFilters((current) => ({ ...current, search: searchInput.trim() || undefined })),
            240
        );
        return () => window.clearTimeout(timer);
    }, [searchInput]);
    const [selected, setSelected] = useState<InboxMessage>();
    const [blocking, setBlocking] = useState<InboxMessage>();
    const followUp = useTranslations('followUp');
    const [reportedMessage, setReportedMessage] = useState<InboxMessage>();
    const [composing, setComposing] = useState<InboxMessage>();
    const [sharing, setSharing] = useState<{ message: InboxMessage; reply: Reply }>();
    const [replyTarget, setReplyTarget] = useState<{
        message: InboxMessage;
        action: 'delete' | 'public' | 'private';
        fromShare?: boolean;
    }>();
    const account = useQuery(profileQuery);
    const prompts = useQuery({
        queryKey: ['private', 'studio'],
        queryFn: async () => (await productApi.get<Prompt[]>('/studio/links')).data
    });
    const unread = useQuery(unreadQuery);
    const currentFilters: InboxFilters =
        target && /^[0-9a-f-]{36}$/.test(target)
            ? { target, folder: 'all', status: 'all', sort: 'newest', reply: 'all' }
            : filters;
    const query = useInfiniteQuery({
        queryKey: [...inboxKey, currentFilters],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getInbox(currentFilters, pageParam, signal),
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
    const block = useMutation({
        mutationFn: blockSender,
        onSuccess() {
            setBlocking(undefined);
            toast.success(t('blocked'));
        }
    });
    const replyAction = useMutation({
        mutationFn: async ({ message, action }: NonNullable<typeof replyTarget>) => {
            if (action === 'delete') await deleteReply(message.id);
            else return changeReplyVisibility(message.id, action);
        },
        onSuccess(updated, { message, fromShare }) {
            if (fromShare && updated) {
                setSharing((current) =>
                    current?.message.id === message.id ? { message, reply: updated } : current
                );
            }
            setReplyTarget(undefined);
            toast.success(common('done'));
            return updateCache();
        }
    });
    const timestamp = (value: string) =>
        format.dateTime(new Date(value), {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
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
            {target && (
                <Link className="button secondary" href={`/${locale}/app/inbox`}>
                    {notifications('allMessages')}
                </Link>
            )}
            <section className="inbox-controls inbox-refined" hidden={Boolean(target)}>
                <div className="inbox-bar">
                    <label className="field inbox-search">
                        <span className="sr-only">{t('search')}</span>
                        <Search size={19} aria-hidden="true" />
                        <input
                            type="search"
                            placeholder={t('search')}
                            value={searchInput}
                            maxLength={100}
                            onChange={(event) => setSearchInput(event.target.value)}
                        />
                    </label>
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
                </div>
                <details className="inbox-advanced">
                    <summary>{locale === 'ar' ? 'فلاتر أكتر' : 'More filters'}</summary>
                    <div className="library-controls">
                        <label>
                            {locale === 'ar' ? 'نوع الرسالة' : 'Message type'}
                            <select
                                value={filters.type || ''}
                                onChange={(e) =>
                                    setFilters({
                                        ...filters,
                                        type: (e.target.value as InboxFilters['type']) || undefined,
                                        prompt: undefined
                                    })
                                }
                            >
                                <option value="">{locale === 'ar' ? 'الكل' : 'All types'}</option>
                                <option value="message">
                                    {locale === 'ar' ? 'رسايل' : 'Anonymous messages'}
                                </option>
                                <option value="response">
                                    {locale === 'ar' ? 'إجابات' : 'Question responses'}
                                </option>
                            </select>
                        </label>
                        <label>
                            {locale === 'ar' ? 'السؤال' : 'Question'}
                            <select
                                value={filters.prompt || ''}
                                onChange={(e) =>
                                    setFilters({
                                        ...filters,
                                        prompt: e.target.value || undefined,
                                        type: e.target.value ? 'response' : undefined
                                    })
                                }
                            >
                                <option value="">{locale === 'ar' ? 'كل الأسئلة' : 'All questions'}</option>
                                {prompts.data?.map((p) => (
                                    <option key={p.id} value={p.id}>
                                        {label(p.snapshot.question, locale)}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div className="filters">
                        <label className="field">
                            {t('state')}
                            <select
                                value={filters.status}
                                onChange={(e) =>
                                    setFilters({
                                        ...filters,
                                        status: e.target.value as InboxFilters['status']
                                    })
                                }
                            >
                                <option value="all">{t('allStates')}</option>
                                <option value="unread">{t('unreadState')}</option>
                                <option value="read">{t('readState')}</option>
                            </select>
                        </label>
                        <label className="field">
                            {replyText('filter')}
                            <select
                                value={filters.reply}
                                onChange={(e) =>
                                    setFilters({ ...filters, reply: e.target.value as InboxFilters['reply'] })
                                }
                            >
                                <option value="all">{t('allStates')}</option>
                                <option value="unreplied">{replyText('unreplied')}</option>
                                <option value="replied">{replyText('replied')}</option>
                                <option value="published">{replyText('published')}</option>
                                <option value="private">{replyText('private')}</option>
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
                </details>
            </section>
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
                    <h2>{t(filters.search ? 'noMatches' : 'empty')}</h2>
                    <p>{t(filters.search ? 'trySearch' : 'emptyBody')}</p>
                    {!filters.search && (
                        <Link className="text-link" href={`/${locale}/app/share`}>
                            {t('sharing')}
                        </Link>
                    )}
                </div>
            ) : (
                <ul className="message-list">
                    {Array.from(seen.values()).map((message) => (
                        <li key={message.id}>
                            <article className="panel message-card" data-unread={!message.readAt}>
                                <header>
                                    <div className="message-sender">
                                        <AnonymousAvatar />
                                        <div>
                                            {message.originalAsker ? (
                                                <strong className="asker-badge">
                                                    <BadgeCheck size={16} aria-hidden="true" />
                                                    {followUp('originalAsker')}
                                                </strong>
                                            ) : (
                                                <strong>{t('anonymous')}</strong>
                                            )}
                                            <span className="message-state">
                                                <span className="state-dot" />
                                                {t(message.readAt ? 'readState' : 'unreadState')}
                                            </span>
                                        </div>
                                    </div>
                                    <time dateTime={message.createdAt}>
                                        {format.dateTime(new Date(message.createdAt), {
                                            dateStyle: 'medium',
                                            timeStyle: 'short',
                                            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                                        })}
                                    </time>
                                    <MessageMenu>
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
                                                change.mutate({
                                                    id: message.id,
                                                    archived: !message.archivedAt
                                                })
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
                                        {message.canBlock && (
                                            <button
                                                type="button"
                                                className="quiet-button"
                                                onClick={() => {
                                                    block.reset();
                                                    setBlocking(message);
                                                }}
                                            >
                                                <Ban size={17} />
                                                {t('block')}
                                            </button>
                                        )}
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
                                    </MessageMenu>
                                </header>
                                {message.thread && (
                                    <p className="thread-parent">
                                        {followUp('partOf')}{' '}
                                        {message.thread.slug ? (
                                            <Link href={qaPath(locale, message.thread.slug)} dir="auto">
                                                {clip(message.thread.question, 120)}
                                            </Link>
                                        ) : (
                                            <bdi>{clip(message.thread.question, 120)}</bdi>
                                        )}
                                    </p>
                                )}
                                {message.response && (
                                    <div>
                                        <small className="prompt-label">
                                            {label(message.response.category, locale)}
                                        </small>
                                        <h3>{label(message.response.question, locale)}</h3>
                                    </div>
                                )}
                                <p className="message-content" dir="auto">
                                    {message.response
                                        ? message.response.freeText ||
                                          label(
                                              message.response.options.find(
                                                  (o) => o.id === message.response?.optionId
                                              )?.label || {},
                                              locale
                                          )
                                        : message.content}
                                </p>
                                {message.reply ? (
                                    <div className="qa-answer">
                                        <strong className="message-state">
                                            {message.reply.visibility === 'public' ? (
                                                <Globe size={16} />
                                            ) : (
                                                <Lock size={16} />
                                            )}
                                            {replyText(
                                                message.reply.visibility === 'public'
                                                    ? 'published'
                                                    : 'private'
                                            )}
                                        </strong>
                                        {message.reply.visibility === 'public' &&
                                            !account.data?.profilePublic && (
                                                <p className="fine-print">{replyText('profileHidden')}</p>
                                            )}
                                        <p className="message-content" dir="auto">
                                            {message.reply.content}
                                        </p>
                                        <div className="reply-dates">
                                            <time dateTime={message.reply.createdAt}>
                                                {replyText('createdAt', {
                                                    time: timestamp(message.reply.createdAt)
                                                })}
                                            </time>
                                            {message.reply.updatedAt !== message.reply.createdAt && (
                                                <time dateTime={message.reply.updatedAt}>
                                                    {replyText('updatedAt', {
                                                        time: timestamp(message.reply.updatedAt)
                                                    })}
                                                </time>
                                            )}
                                            {message.reply.publishedAt && (
                                                <time dateTime={message.reply.publishedAt}>
                                                    {replyText('publishedAt', {
                                                        time: timestamp(message.reply.publishedAt)
                                                    })}
                                                </time>
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    <span className="message-state reply-status">
                                        {replyText('unreplied')}
                                    </span>
                                )}
                                {message.publicationRestricted && (
                                    <p className="fine-print">{replyText('restricted')}</p>
                                )}
                                <div className="message-actions">
                                    <button
                                        type="button"
                                        className="quiet-button"
                                        disabled={!account.data}
                                        onClick={() => setComposing(message)}
                                    >
                                        {message.reply ? <Pencil size={17} /> : <ReplyIcon size={17} />}
                                        {replyText(message.reply ? 'edit' : 'compose')}
                                    </button>
                                    {message.reply && (
                                        <>
                                            <button
                                                type="button"
                                                className="quiet-button"
                                                disabled={!account.data}
                                                onClick={() =>
                                                    setSharing({
                                                        message,
                                                        reply: message.reply!
                                                    })
                                                }
                                            >
                                                <Share2 size={17} />
                                                {replyText('share')}
                                            </button>
                                            <button
                                                type="button"
                                                className="quiet-button"
                                                disabled={message.publicationRestricted}
                                                onClick={() => {
                                                    replyAction.reset();
                                                    setReplyTarget({
                                                        message,
                                                        action:
                                                            message.reply?.visibility === 'public'
                                                                ? 'private'
                                                                : 'public'
                                                    });
                                                }}
                                            >
                                                {message.reply.visibility === 'public' ? (
                                                    <Lock size={17} />
                                                ) : (
                                                    <Globe size={17} />
                                                )}
                                                {replyText(
                                                    message.reply.visibility === 'public'
                                                        ? 'unpublish'
                                                        : 'publish'
                                                )}
                                            </button>
                                            <button
                                                type="button"
                                                className="quiet-button destructive"
                                                onClick={() => {
                                                    replyAction.reset();
                                                    setReplyTarget({ message, action: 'delete' });
                                                }}
                                            >
                                                <Trash2 size={17} />
                                                {replyText('delete')}
                                            </button>
                                        </>
                                    )}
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
            {composing && account.data && (
                <ReplyComposer
                    message={composing}
                    profile={account.data}
                    onClose={() => setComposing(undefined)}
                    onSave={(reply, share) => {
                        if (share) setSharing({ message: composing, reply });
                        setComposing(undefined);
                        void updateCache();
                        toast.success(common('done'));
                    }}
                />
            )}
            {sharing && account.data && (
                <ShareReply
                    question={
                        sharing.message.response
                            ? label(sharing.message.response.question, locale)
                            : sharing.message.content
                    }
                    structured={Boolean(sharing.message.response)}
                    answer={sharing.reply.content}
                    profile={account.data}
                    avatar={account.data.avatarKey ? avatarPath(account.data.avatarKey) : undefined}
                    publicId={account.data.profilePublic ? sharing.reply.slug : null}
                    onPublish={
                        account.data.profilePublic &&
                        sharing.reply.visibility === 'private' &&
                        !sharing.message.publicationRestricted
                            ? () => {
                                  replyAction.reset();
                                  setReplyTarget({
                                      message: sharing.message,
                                      action: 'public',
                                      fromShare: true
                                  });
                              }
                            : undefined
                    }
                    onClose={() => setSharing(undefined)}
                />
            )}
            {replyTarget && (
                <Confirm
                    title={replyText(
                        replyTarget.action === 'delete'
                            ? 'delete'
                            : replyTarget.action === 'public'
                              ? 'publish'
                              : 'unpublish'
                    )}
                    body={replyText(
                        replyTarget.action === 'delete'
                            ? 'deleteHelp'
                            : replyTarget.action === 'private'
                              ? 'unpublishHelp'
                              : account.data?.profilePublic
                                ? 'publicHelp'
                                : 'profileHidden'
                    )}
                    action={replyText(
                        replyTarget.action === 'delete'
                            ? 'delete'
                            : replyTarget.action === 'public'
                              ? 'publish'
                              : 'unpublish'
                    )}
                    danger={replyTarget.action === 'delete'}
                    busy={replyAction.isPending}
                    error={replyAction.isError ? <Failure error={replyAction.error} /> : undefined}
                    onClose={() => setReplyTarget(undefined)}
                    onConfirm={() => replyAction.mutate(replyTarget)}
                />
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
            {blocking && (
                <Confirm
                    title={t('blockTitle')}
                    body={t('blockBody')}
                    action={t('block')}
                    danger
                    busy={block.isPending}
                    error={block.isError ? <Failure error={block.error} /> : undefined}
                    onClose={() => setBlocking(undefined)}
                    onConfirm={() => block.mutate(blocking.id)}
                />
            )}
        </div>
    );
}
