import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';

import type { CoverPreset } from './covers';
import type { PersonalDesign } from '@/features/share/personal-card';
import type { Localized } from '@/features/library/types';
import type { VisitSource } from '@/features/visits/source';

export type Visibility = 'public' | 'private';
export const socialFields = ['facebookUrl', 'xUrl', 'instagramUrl', 'snapchatUrl', 'websiteUrl'] as const;
export type SocialField = (typeof socialFields)[number];

export interface PublicProfile extends Record<SocialField, string | null> {
    /** The message link, or null while a custom link keeps it off the profile. */
    publicHandle: string | null;
    username: string;
    displayName: string | null;
    bio: string | null;
    receiveMessages: boolean;
    avatarKey: string | null;
    coverKey: string | null;
    coverPreset: CoverPreset | null;
}
export interface Profile extends PublicProfile {
    publicHandle: string;
    profilePublic: boolean;
    publicLinkId: string;
    defaultReplyVisibility: Visibility;
    shareDesign: PersonalDesign;
    blockedWords: string[];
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
        | 'blockedWords'
        | SocialField
    >
>;
export interface Reply {
    content: string;
    visibility: Visibility;
    publicReplyId: string | null;
    slug: string | null;
    createdAt: string;
    updatedAt: string;
    publishedAt: string | null;
}
export interface PublicAnswer {
    publicReplyId: string;
    slug: string;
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
export type FollowUp = Omit<PublicAnswer, 'promptQuestion'> & { originalAsker: boolean };
export type PublicReply = PublicAnswer & {
    profile: PublicAuthor;
    originalAsker: boolean;
    /** Set when this Q&A is a follow-up in another thread. */
    parent: { slug: string; question: string; promptQuestion: Localized | null } | null;
    /** Set when this Q&A starts a thread; only answered and published follow-ups. */
    followUps: FollowUp[] | null;
};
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
    canBlock: boolean;
    thread?: { question: string; slug: string | null };
    originalAsker?: boolean;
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
export type Login = { identifier: string; password: string };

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

export function apiCode(error: unknown) {
    return axios.isAxiosError<{ code?: string }>(error) ? error.response?.data?.code : undefined;
}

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
const sessionLock = 'roastruth-session';
let refreshFlight: Promise<boolean> | undefined;
let sessionVersion = 0;
type SessionChange = 'signed-in' | 'signed-out';

export function announceSessionChange(change: SessionChange = 'signed-in') {
    sessionVersion++;
    window.dispatchEvent(new CustomEvent(sessionEvent, { detail: change }));
    try {
        localStorage.setItem(sessionEvent, change + ':' + crypto.randomUUID());
    } catch {
        /* Storage is optional for cache notifications. */
    }
}

export async function withSessionLock<T>(operation: () => Promise<T>): Promise<T> {
    return navigator.locks ? navigator.locks.request(sessionLock, operation) : operation();
}

async function hasAccess() {
    try {
        await direct.get('/me/profile');
        return true;
    } catch (error) {
        if (httpStatus(error) !== 401) throw error;
        return false;
    }
}

function refreshSession() {
    const version = sessionVersion;
    return withSessionLock(async () => {
        if (version !== sessionVersion) throw new RetryAction();
        if (await hasAccess()) return true;
        try {
            await direct.post('/auth/refresh');
            return true;
        } catch (error) {
            if (httpStatus(error) === 409) {
                await new Promise((resolve) => setTimeout(resolve, 250));
                if (await hasAccess()) return true;
                await direct.post('/auth/refresh');
                return true;
            }
            if (
                httpStatus(error) === 401 &&
                (error as AxiosError<{ code?: string }>).response?.data?.code === 'AUTH_REQUIRED'
            )
                return hasAccess();
            throw error;
        }
    });
}

type RetryConfig = AxiosRequestConfig & { attemptedRefresh?: boolean };
api.interceptors.response.use(undefined, async (error: AxiosError<{ code?: string }>) => {
    const config = error.config as RetryConfig | undefined;
    if (
        typeof window === 'undefined' ||
        error.response?.status !== 401 ||
        error.response.data?.code !== 'AUTH_REQUIRED' ||
        !config ||
        config.attemptedRefresh ||
        config.signal?.aborted
    )
        throw error;
    const version = sessionVersion;
    refreshFlight ??= refreshSession().finally(() => {
        refreshFlight = undefined;
    });
    const restored = await refreshFlight;
    if (version !== sessionVersion) throw new RetryAction();
    if (config.signal?.aborted || !restored) throw error;
    // AUTH_REQUIRED is returned at the authentication guard, before the operation runs.
    return api.request({ ...config, attemptedRefresh: true } as RetryConfig);
});

export function listenForSessionChanges(callback: (change: SessionChange, external: boolean) => void) {
    const local = (event: Event) => callback((event as CustomEvent<SessionChange>).detail, false);
    const external = (event: StorageEvent) => {
        if (event.key !== sessionEvent) return;
        const change = event.newValue?.split(':')[0];
        if (change !== 'signed-in' && change !== 'signed-out') return;
        sessionVersion++;
        callback(change, true);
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
    await withSessionLock(async () => {
        await direct.post(
            '/auth/login',
            { ...values, locale },
            { headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {} }
        );
        await clearBrowserPush();
        announceSessionChange();
    });
}

export async function signOut(all: boolean) {
    if (all) await getProfile();
    await withSessionLock(async () => {
        await direct.post(all ? '/auth/logout-all' : '/auth/logout');
        await clearBrowserPush();
        announceSessionChange('signed-out');
    });
}

export async function register(
    value: Registration & { confirmPassword: string },
    locale: string,
    challenge?: string
) {
    await withSessionLock(async () => {
        await direct.post(
            '/auth/register',
            { ...value, locale },
            {
                headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {}
            }
        );
        await clearBrowserPush();
        announceSessionChange();
    });
}
const linkPath = (id: string) => encodeURIComponent(id);
/** Sends an anonymous question through a message link, or a follow-up to a public Q&A thread. */
export const submitMessage = (
    target: { address: string } | { thread: string },
    body: { content: string; badge: boolean },
    challenge?: string
) =>
    direct.post(
        'address' in target
            ? '/addresses/' + linkPath(target.address) + '/messages'
            : '/replies/' + linkPath(target.thread) + '/follow-ups',
        body,
        { headers: challenge ? { 'X-Roastruth-Challenge': challenge } : {} }
    );
export const getAccess = async (signal?: AbortSignal) =>
    (await api.get<{ canModerate: boolean }>('/me/access', { signal })).data;
export const getProfile = async (signal?: AbortSignal) =>
    (await api.get<{ profile: Profile }>('/me/profile', { signal })).data.profile;
export const updateProfile = async (body: ProfileUpdate) =>
    (await api.patch<{ profile: Profile }>('/me/profile', body)).data.profile;
/** plain: the username link; custom: name~ending, chosen by the owner. */
export interface MessageLink {
    handle: string;
    plain: string;
    kind: 'plain' | 'custom';
    suggestions: string[];
}
export const getMessageLink = async (signal?: AbortSignal) =>
    (await api.get<{ link: MessageLink }>('/me/profile/message-link', { signal })).data.link;
export const checkMessageLink = async (ending: string, signal?: AbortSignal) =>
    (
        await api.get<{ handle: string; available: boolean; restores: boolean }>(
            '/me/profile/message-link/check',
            { params: { ending }, signal }
        )
    ).data;
/** null switches back to the plain username link. */
export const setMessageLink = async (ending: string | null) =>
    (await api.patch<{ link: MessageLink; profile: Profile }>('/me/profile/message-link', { ending })).data;
export const inboxPageSize = 12;
export const getInbox = async (filters: InboxFilters, cursor: string | null, signal: AbortSignal) =>
    (await api.get<Page>('/me/messages', { params: { ...filters, limit: inboxPageSize, cursor }, signal }))
        .data;
export const getUnread = async (signal: AbortSignal) =>
    (await api.get<{ count: number }>('/me/messages/unread-count', { signal })).data.count;
export const markAllRead = () => api.post('/me/messages/read-all');
export const updateMessage = (id: string, status: { read?: boolean; archived?: boolean }) =>
    api.patch('/me/messages/' + linkPath(id), status);
export const deleteMessage = (id: string) => api.delete('/me/messages/' + linkPath(id));
export const blockSender = (id: string) => api.post('/me/messages/' + linkPath(id) + '/block');
export const getBlockedSenders = async (signal?: AbortSignal) =>
    (await api.get<{ count: number }>('/me/blocks', { signal })).data.count;
export const unblockSenders = () => api.delete('/me/blocks');

/** A message link, one of its question links, or a profile by its id. */
export type VisitedLink = { handle: string; prompt?: string } | { profile: string };
export interface Visit {
    id: string;
    kind: 'message' | 'profile' | 'question';
    /** The custom ending of the link, or null for the plain link. */
    ending: string | null;
    question: Localized | null;
    source: VisitSource;
    visitedAt: string;
}
export const recordVisit = (link: VisitedLink, source: VisitSource) =>
    direct.post('/visits', { ...link, source });
export const getVisits = async (after: string | null, signal: AbortSignal) =>
    (
        await api.get<{ items: Visit[]; next: string | null }>('/me/visits', {
            params: after ? { after } : undefined,
            signal
        })
    ).data;
export const getVisitCount = async (since: Date, signal: AbortSignal) =>
    (await api.get<{ count: number }>('/me/visits/count', { params: { since: since.toISOString() }, signal }))
        .data.count;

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

export interface ProfileStats {
    received: number;
    answered: number;
    published: number;
}
export const getProfileStats = async (signal?: AbortSignal) =>
    (await api.get<{ stats: ProfileStats }>('/me/profile/stats', { signal })).data.stats;
/** The owner's published Q&As, available even while the profile is hidden. */
export const getOwnerFeed = async (cursor: string | null, signal: AbortSignal) =>
    (await api.get<PublicFeed>('/me/profile/feed', { params: { cursor }, signal })).data;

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
export const reportMessage = (id: string, body: { category: ReportCategory; description: string }) =>
    api.post('/me/messages/' + linkPath(id) + '/report', body);
export const reportPublicReply = (id: string, body: { category: ReportCategory; description: string }) =>
    api.post('/replies/' + linkPath(id) + '/report', body);
export const productApi = api;
export const publicApi = direct;
