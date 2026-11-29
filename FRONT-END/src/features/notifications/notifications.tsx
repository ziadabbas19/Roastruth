'use client';

import Link from 'next/link';
import { Bell, Check, CheckCheck, Trash2 } from 'lucide-react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Failure, Loading } from '@/components/feedback';
import { productApi } from '@/lib/api';
import { notificationKey } from '@/lib/queries';

export type Category = 'message' | 'response' | 'duo' | 'security';
type Notice = {
    id: string;
    category: Category;
    target: string | null;
    readAt: string | null;
    createdAt: string;
};
type Page = { items: Notice[]; next: string | null };
const route = '/me/notifications';

export function NotificationBell() {
    const t = useTranslations('notifications');
    const locale = useLocale();
    const count = useQuery({
        queryKey: [...notificationKey, 'unread'],
        queryFn: async () => (await productApi.get<{ count: number }>(route + '/unread')).data.count
    });
    const title = t('bell', { count: count.data || 0 });
    const beta = count.data ? (
        <span className="notification-count">{count.data > 99 ? '99+' : count.data}</span>
    ) : null;
    const link = '/' + locale + '/app/notifications';
    return (
        <div className="notification-control">
            <Link className="icon-button notification-mobile" href={link} aria-label={title}>
                <Bell size={21} />
                {beta}
            </Link>
            <details className="notification-desktop">
                <summary className="icon-button" aria-label={title}>
                    <Bell size={21} />
                    {beta}
                </summary>
                <section className="notification-popover" aria-label={t('title')}>
                    <NotificationList compact />
                    <Link href={link} className="button secondary">
                        {t('history')}
                    </Link>
                </section>
            </details>
        </div>
    );
}

function destination(item: Notice, locale: string) {
    const root = '/' + locale;
    if (item.category === 'duo') return item.target ? root + '/duo/room/' + item.target : root + '/app/duo';
    if (item.category === 'security') return root + '/app/settings#connected-accounts';
    return root + '/app/inbox' + (item.target ? '?message=' + item.target : '');
}

export function NotificationList({ compact = false }: { compact?: boolean }) {
    const t = useTranslations('notifications');
    const common = useTranslations('common');
    const locale = useLocale();
    const format = useFormatter();
    const client = useQueryClient();
    const page = useInfiniteQuery({
        queryKey: [...notificationKey, 'items'],
        initialPageParam: null as string | null,
        queryFn: async ({ pageParam }) =>
            (await productApi.get<Page>(route, { params: pageParam ? { after: pageParam } : undefined }))
                .data,
        getNextPageParam: (last) => last.next
    });
    const change = useMutation({
        mutationFn: ({ id, action }: { id?: string; action: 'read' | 'remove' | 'all' }) => {
            if (action === 'all') return productApi.post(route + '/read-all');
            if (action === 'remove') return productApi.delete(route + '/' + id);
            return productApi.patch(route + '/' + id);
        },
        onSuccess: () => client.invalidateQueries({ queryKey: notificationKey })
    });
    const items = page.data?.pages.flatMap((chunk) => chunk.items).slice(0, compact ? 5 : undefined);
    return (
        <div className="notification-list">
            {compact && <h2>{t('title')}</h2>}
            <button
                type="button"
                className="quiet-button"
                disabled={change.isPending || !items?.some((item) => !item.readAt)}
                onClick={() => change.mutate({ action: 'all' })}
            >
                <CheckCheck size={17} />
                {t('readAll')}
            </button>
            {page.isPending && <Loading />}
            {page.isError && <Failure error={page.error} />}
            {change.isError && <Failure error={change.error} />}
            {items?.length === 0 && <p>{t('empty')}</p>}
            {Boolean(items?.length) && (
                <ul className="notification-items">
                    {items?.map((item) => (
                        <li key={item.id} data-unread={!item.readAt}>
                            <Link
                                href={destination(item, locale)}
                                onClick={() => {
                                    if (!item.readAt) change.mutate({ id: item.id, action: 'read' });
                                }}
                            >
                                <strong>{t(item.category)}</strong>
                                <time dateTime={item.createdAt}>
                                    {format.dateTime(new Date(item.createdAt), {
                                        dateStyle: 'medium',
                                        timeStyle: 'short'
                                    })}
                                </time>
                            </Link>
                            {!item.readAt && (
                                <button
                                    className="icon-button"
                                    type="button"
                                    aria-label={t('markRead')}
                                    onClick={() => change.mutate({ id: item.id, action: 'read' })}
                                >
                                    <Check size={18} />
                                </button>
                            )}
                            <button
                                className="icon-button"
                                type="button"
                                aria-label={t('remove')}
                                onClick={() => change.mutate({ id: item.id, action: 'remove' })}
                            >
                                <Trash2 size={17} />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {!compact && page.hasNextPage && (
                <button
                    type="button"
                    className="button secondary"
                    disabled={page.isFetchingNextPage}
                    onClick={() => void page.fetchNextPage()}
                >
                    {page.isFetchingNextPage ? common('loading') : t('more')}
                </button>
            )}
        </div>
    );
}

export function NotificationCenter() {
    const t = useTranslations('notifications');
    return (
        <div className="app-flow narrow-flow">
            <header className="page-heading">
                <h1>{t('title')}</h1>
            </header>
            <section className="panel settings-panel">
                <NotificationList />
            </section>
        </div>
    );
}
