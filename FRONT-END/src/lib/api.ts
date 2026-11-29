import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';

import type { CoverPreset } from './covers';
import type { PersonalDesign } from '@/features/share/personal-card';
import type { Localized } from '@/features/library/types';

export type Visibility = 'public' | 'private';
export const socialFields = ['facebookUrl', 'xUrl', 'instagramUrl', 'snapchatUrl', 'websiteUrl'] as const;
export type SocialField = (typeof socialFields)[number];

export interface PublicProfile extends Record<SocialField, string | null> {
    publicHandle: string;
    username: string;
    displayName: string | null;
    bio: string | null;
    receiveMessages: boolean;
    avatarKey: string | null;
    coverKey: string | null;
    coverPreset: CoverPreset | null;
}
export interface Profile extends PublicProfile {
    profilePublic: boolean;
    publicLinkId: string;
    defaultReplyVisibility: Visibility;
    shareDesign: PersonalDesign;
    emailVerified: boolean;
    usernameChangeAvailableAt: string | null;
    limits: { reply: number; displayName: number; bio: number; usernameCooldownDays: number };
}
export type ProfileUpdate = Partial<
    Pick<
        Profile,
        | 'displayName'
        | 'bio'
        | 'profilePublic'
        | 'receiveMessages'
        | 'defaultReplyVisibility'
        | 'shareDesign'
        | SocialField
    >
>;
export interface Reply {
    content: string;
    visibility: Visibility;
    publicReplyId: string | null;
    createdAt: string;
    updatedAt: string;
    publishedAt: string | null;
}
export interface PublicAnswer {
    publicReplyId: string;
    question: string;
    promptQuestion?: Localized | null;
    answer: string;
    publishedAt: string;
}
export type PublicAuthor = Pick<
    PublicProfile,
    'username' | 'publicHandle' | 'displayName' | 'avatarKey' | 'receiveMessages'
> & {
    publicLinkId: string;
};
export type PublicReply = PublicAnswer & { profile: PublicAuthor };
export interface PublicFeed {
    replies: PublicAnswer[];
    nextCursor: string | null;
}
export interface InboxMessage {
    response?: {
        prompt: string;
        question: import('@/features/library/types').Localized;
        category: import('@/features/library/types').Localized;
        options: import('@/features/library/types').Question['options'];
        optionId: string | null;
        freeText: string | null;
    };
    id: string;
    content: string;
    createdAt: string;
    readAt: string | null;
    archivedAt: string | null;
    reply: Reply | null;
    publicationRestricted: boolean;
}
export interface InboxFilters {
    target?: string;
    type?: 'message' | 'response';
    prompt?: string;
    folder: 'inbox' | 'archive' | 'all';
    status: 'all' | 'read' | 'unread';
    reply: 'all' | 'unreplied' | 'replied' | 'published' | 'private';
    sort: 'newest' | 'oldest';
    search?: string;
}
export interface Page {
    messages: InboxMessage[];
    nextCursor: string | null;
}
export interface Registration {
    username: string;
    email: string;
    password: string;
}
export type Login = { username: string; password: string } | { email: string; password: string };

const base = {
    baseURL: '/api',
    allowAbsoluteUrls: false,
    timeout: 10000,
    withCredentials: true,
    headers: { Accept: 'application/json' }
};
const direct = axios.create(base);
const api = axios.create(base);
for (const client of [direct, api])
    client.interceptors.request.use((config) => {
        if (!['get', 'head', 'options'].includes(config.method || 'get')) {
            config.headers.set('X-Roastruth-Request', '1');
        }
        return config;
    });

export function httpStatus(error: unknown) {
    return axios.isAxiosError(error) ? error.response?.status : undefined;
}

type ApiErrorKey =
    | 'network'
    | 'invalid'
    | 'denied'
    | 'missing'
    | 'limited'
    | 'expired'
    | 'unexpected'
    | 'conflict'
    | 'retryAction';
class RetryAction extends Error {}
export function errorKey(error: unknown): ApiErrorKey {
    if (error instanceof RetryAction) return 'retryAction';
    if (axios.isAxiosError(error) && !error.response) return 'network';
    switch (httpStatus(error)) {
        case 400:
        case 413:
        case 415:
            return 'invalid';
        case 401:
            return 'expired';
        case 403:
            return 'denied';
        case 404:
            return 'missing';
        case 409:
            return 'conflict';
        case 429:
            return 'limited';
        default:
            return 'unexpected';
    }
}

export const sessionEvent = 'roastruth-session-changed';
const refreshGuard = 'roastruth-refresh-pending';
const sessionLock = 'roastruth-session';
let refreshFlight: Promise<boolean> | undefined;
let sessionVersion = 0;

function announceSessionChange() {
    sessionVersion++;
    window.dispatchEvent(new Event(sessionEvent));
    try {
        localStorage.setItem(sessionEvent, crypto.randomUUID());
    } catch {
        /* Storage is optional for cache notifications. */
    }
}

async function locked<T>(operation: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(sessionLock, operation) : operation();
}

async function refreshSession() {
    if (!navigator.locks) return false;
    const version = sessionVersion;
    return locked(async () => {
        if (version !== sessionVersion) return false;
        try {
            await direct.get('/me/profile');
            return true;
        } catch (error) {
            if (httpStatus(error) !== 401) throw error;
        }
        let guarded: boolean;
        try {
            guarded = localStorage.getItem(refreshGuard) !== null;
        } catch {
            return false;
        }
        if (guarded) return false;

        // If the browser never receives a response, the server may still have rotated the token.
        try {
            localStorage.setItem(refreshGuard, '1');
        } catch {
            return false;
        }
        try {
            await direct.post('/auth/refresh');
        } catch (error) {
            if (httpStatus(error) === 401) return false;
            throw error;
        }
        try {
            localStorage.removeItem(refreshGuard);
        } catch {
            /* Keep the guard if storage is unavailable. */
        }
        return true;
    });
}

type RetryConfig = AxiosRequestConfig & { attemptedRefresh?: boolean };
api.interceptors.response.use(undefined, async (error: AxiosError) => {
    const config = error.config as RetryConfig | undefined;
    if (
        typeof window === 'undefined' ||
        error.response?.status !== 401 ||
        !config ||
        config.attemptedRefresh ||
        !(
            config.url?.startsWith('/me/') ||
            config.url?.startsWith('/moderation/') ||
            (config.url?.startsWith('/replies/') && config.url.endsWith('/report'))
        ) ||
        config.signal?.aborted
    )
        throw error;
    const version = sessionVersion;
    refreshFlight ??= refreshSession().finally(() => {
        refreshFlight = undefined;
    });
    const restored = await refreshFlight;
    if (version !== sessionVersion || config.signal?.aborted) throw error;
    if (!restored) {
        announceSessionChange();
        throw error;
    }
    if (!['get', 'head'].includes(config.method || 'get')) throw new RetryAction();
    return api.request({ ...config, attemptedRefresh: true } as RetryConfig);
});

export function listenForSessionChanges(callback: (external: boolean) => void) {
    const local = () => callback(false);
    const external = (event: StorageEvent) => {
        if (event.key !== sessionEvent) return;
        sessionVersion++;
        callback(true);
    };
    window.addEventListener(sessionEvent, local);
    window.addEventListener('storage', external);
    return () => {
        window.removeEventListener(sessionEvent, local);
        window.removeEventListener('storage', external);
    };
}

export async function clearBrowserPush() {
    if (!('serviceWorker' in navigator)) return;
    try {
        await (
            await (await navigator.serviceWorker.getRegistration('/'))?.pushManager.getSubscription()
        )?.unsubscribe();
    } catch {
        /* The server checks the session bound to each subscription. */
    }
}

export async function signIn(values: Login, locale?: string, challenge?: string) {
    await locked(async () => {
        await direct.post(
            '/auth/login',
            { ...values, locale },
            { headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {} }
        );
        await clearBrowserPush();
        try {
            localStorage.removeItem(refreshGuard);
        } catch {
            /* A fresh login still works. */
        }
        announceSessionChange();
    });
}

export async function signOut(all: boolean) {
    if (all) await getProfile();
    await locked(async () => {
        await direct.post(all ? '/auth/logout-all' : '/auth/logout');
        await clearBrowserPush();
        try {
            localStorage.removeItem(refreshGuard);
        } catch {
            /* Session cookies were cleared. */
        }
        announceSessionChange();
    });
}

export const register = (value: Registration, locale?: string, challenge?: string) =>
    direct.post(
        '/auth/register',
        { ...value, locale },
        { headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {} }
    );
const linkPath = (id: string) => encodeURIComponent(id);
export const submitMessage = (id: string, content: string, challenge?: string) =>
    direct.post(
        '/messages/' + linkPath(id),
        { content },
        { headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {} }
    );
export const getPublicProfile = async (id: string, signal?: AbortSignal) =>
    (await direct.get<{ profile: PublicProfile }>('/users/' + linkPath(id), { signal })).data.profile;
export const getAccess = async (signal?: AbortSignal) =>
    (await api.get<{ canModerate: boolean }>('/me/access', { signal })).data;
export const getProfile = async (signal?: AbortSignal) =>
    (await api.get<{ profile: Profile }>('/me/profile', { signal })).data.profile;
export const updateProfile = async (body: ProfileUpdate) =>
    (await api.patch<{ profile: Profile }>('/me/profile', body)).data.profile;
export const regenerateLink = async () =>
    (await api.post<{ profile: Profile }>('/me/profile/regenerate-link')).data.profile;
export const getInbox = async (filters: InboxFilters, cursor: string | null, signal: AbortSignal) =>
    (await api.get<Page>('/me/messages', { params: { ...filters, limit: 12, cursor }, signal })).data;
export const getUnread = async (signal: AbortSignal) =>
    (await api.get<{ count: number }>('/me/messages/unread-count', { signal })).data.count;
export const markAllRead = () => api.post('/me/messages/read-all');
export const updateMessage = (id: string, status: { read?: boolean; archived?: boolean }) =>
    api.patch('/me/messages/' + linkPath(id), status);
export const deleteMessage = (id: string) => api.delete('/me/messages/' + linkPath(id));

const ownerReplyPath = (id: string) => '/me/messages/' + linkPath(id) + '/reply';

export const saveReply = async (
    id: string,
    existing: boolean,
    body: { content: string; visibility: Visibility }
) =>
    (
        await api.request<{ reply: Reply }>({
            method: existing ? 'patch' : 'post',
            url: ownerReplyPath(id),
            data: body
        })
    ).data.reply;
export const changeReplyVisibility = async (id: string, visibility: Visibility) =>
    (await api.patch<{ reply: Reply }>(ownerReplyPath(id), { visibility })).data.reply;
export const deleteReply = (id: string) => api.delete(ownerReplyPath(id));
export const getPublicFeed = async (id: string, cursor: string | null, signal: AbortSignal) =>
    (
        await direct.get<PublicFeed>('/replies/profile/' + linkPath(id), {
            params: { cursor },
            signal
        })
    ).data;

export const checkUsername = async (username: string, signal?: AbortSignal) =>
    (await api.get<{ available: boolean }>('/me/profile/username', { params: { username }, signal })).data
        .available;
export const changeUsername = async (username: string) =>
    (await api.patch<{ profile: Profile }>('/me/profile/username', { username })).data.profile;
export const uploadAvatar = async (image: Blob) =>
    (
        await api.post<{ profile: Profile }>('/me/profile/avatar', image, {
            headers: { 'Content-Type': image.type }
        })
    ).data.profile;
export const removeAvatar = async () =>
    (await api.delete<{ profile: Profile }>('/me/profile/avatar')).data.profile;
export const avatarPath = (key: string, linkId?: string) =>
    '/api' + (linkId ? '/users/' + linkPath(linkId) : '/me/profile') + '/avatar/' + linkPath(key);

const coverEndpoint = '/me/profile/cover';
export const uploadCover = async (image: Blob) =>
    (
        await api.post<{ profile: Profile }>(coverEndpoint, image, {
            headers: { 'Content-Type': image.type }
        })
    ).data.profile;
export const chooseCover = async (preset: CoverPreset) =>
    (await api.patch<{ profile: Profile }>(coverEndpoint, { preset })).data.profile;
export const resetCover = async () => (await api.delete<{ profile: Profile }>(coverEndpoint)).data.profile;
export const coverPath = (key: string, linkId?: string) =>
    '/api' + (linkId ? '/users/' + linkPath(linkId) : '/me/profile') + '/cover/' + linkPath(key);

export const reportCategories = ['harassment', 'threats', 'hate', 'sexual', 'spam', 'other'] as const;
export const publicReportCategories = [...reportCategories, 'privacy', 'impersonation'] as const;
export type ReportCategory = (typeof publicReportCategories)[number];
export type ReportStatus = 'pending' | 'reviewed' | 'dismissed';
export type ReportDecision = Exclude<ReportStatus, 'pending'> | 'restricted';
export interface ReportSummary {
    id: string;
    category: ReportCategory;
    target?: 'publicReply';
    status: ReportStatus;
    createdAt: string;
}
export interface ReportDetail extends ReportSummary {
    content: string;
    description: string | null;
    replySnapshot?: string;
}

export const reportMessage = (id: string, body: { category: ReportCategory; description: string }) =>
    api.post('/me/messages/' + linkPath(id) + '/report', body);
export const reportPublicReply = (id: string, body: { category: ReportCategory; description: string }) =>
    api.post('/replies/' + linkPath(id) + '/report', body);
export const getReportQueue = async (
    status: ReportStatus | 'all',
    cursor: string | null,
    signal: AbortSignal
) =>
    (
        await api.get<{ reports: ReportSummary[]; nextCursor: string | null }>('/moderation/reports', {
            params: { status, cursor },
            signal
        })
    ).data;
export const getReport = async (id: string, signal?: AbortSignal) =>
    (await api.get<{ report: ReportDetail }>('/moderation/reports/' + linkPath(id), { signal })).data.report;
export const decideReport = (id: string, decision: ReportDecision) =>
    api.patch('/moderation/reports/' + linkPath(id), { decision });

export const productApi = api;
export const publicApi = direct;
