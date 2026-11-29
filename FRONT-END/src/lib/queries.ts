import { queryOptions } from '@tanstack/react-query';
import { getProfile, getUnread, httpStatus } from './api';

export const profileKey = ['private', 'profile'] as const;
export const inboxKey = ['private', 'inbox'] as const;
export const unreadKey = ['private', 'unread'] as const;
export const profileQuery = queryOptions({
    queryKey: profileKey,
    queryFn: ({ signal }) => getProfile(signal),
    staleTime: 15000
});
export const unreadQuery = queryOptions({
    queryKey: unreadKey,
    queryFn: ({ signal }) => getUnread(signal),
    staleTime: 10000,
    refetchOnMount: 'always'
});
export function retryQuery(count: number, error: unknown) {
    const status = httpStatus(error);
    return count < 1 && (status === undefined || status >= 500);
}

export const notificationKey = ['private', 'notifications'] as const;
