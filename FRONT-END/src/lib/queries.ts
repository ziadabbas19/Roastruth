import { queryOptions } from '@tanstack/react-query';
import { getInbox, getProfile, getUnread, getVisitCount, httpStatus, type InboxFilters } from './api';
import { daysAgo } from './date-time';

export const profileKey = ['private', 'profile'] as const;
export const inboxKey = ['private', 'inbox'] as const;
export const unreadKey = ['private', 'unread'] as const;
export const profileQuery = queryOptions({
    queryKey: profileKey,
    queryFn: ({ signal }) => getProfile(signal),
    staleTime: 15000
});
/** The newest inbox messages on the app home. */
export const recentInbox: InboxFilters = { folder: 'inbox', status: 'all', reply: 'all', sort: 'newest' };
export const recentQuery = queryOptions({
    queryKey: [...inboxKey, 'recent'],
    queryFn: ({ signal }) => getInbox(recentInbox, null, signal)
});
export const unreadQuery = queryOptions({
    queryKey: unreadKey,
    queryFn: ({ signal }) => getUnread(signal),
    staleTime: 10000,
    refetchOnMount: 'always'
});
export const visitsKey = ['private', 'visits'] as const;
/** Visits since the start of today, or of the last seven days, in the device's time zone. */
export const visitCountQuery = (period: 'today' | 'week') =>
    queryOptions({
        queryKey: [...visitsKey, period],
        queryFn: ({ signal }) => getVisitCount(daysAgo(period === 'today' ? 0 : 6), signal)
    });
export function retryQuery(count: number, error: unknown) {
    const status = httpStatus(error);
    return count < 1 && (status === undefined || status >= 500);
}

export const notificationKey = ['private', 'notifications'] as const;
