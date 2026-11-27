import axios, { type AxiosError, type AxiosRequestConfig } from 'axios';

export interface Profile {
    username: string;
    displayName: string | null;
    bio: string | null;
    receiveMessages: boolean;
    profilePublic: boolean;
    publicLinkId: string;
}
export type PublicProfile = Pick<Profile, 'username' | 'displayName' | 'bio' | 'receiveMessages'>;
export type ProfileUpdate = Partial<
    Pick<Profile, 'displayName' | 'bio' | 'profilePublic' | 'receiveMessages'>
>;
export interface InboxMessage {
    id: string;
    content: string;
    createdAt: string;
    readAt: string | null;
    archivedAt: string | null;
}
export interface InboxFilters {
    folder: 'inbox' | 'archive' | 'all';
    status: 'all' | 'read' | 'unread';
    sort: 'newest' | 'oldest';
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
        !(config.url?.startsWith('/me/') || config.url?.startsWith('/moderation/')) ||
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

export async function signIn(values: Login) {
    await locked(async () => {
        await direct.post('/auth/login', values);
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
        try {
            localStorage.removeItem(refreshGuard);
        } catch {
            /* Session cookies were cleared. */
        }
        announceSessionChange();
    });
}

export const register = (value: Registration) => direct.post('/auth/register', value);
const linkPath = (id: string) => encodeURIComponent(id);
export const submitMessage = (id: string, content: string) =>
    direct.post('/messages/' + linkPath(id), { content });
export const getPublicProfile = async (id: string, signal?: AbortSignal) =>
    (await direct.get<{ profile: PublicProfile }>('/users/' + linkPath(id), { signal })).data.profile;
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

export const reportCategories = ['harassment', 'threats', 'hate', 'sexual', 'spam', 'other'] as const;
export type ReportCategory = (typeof reportCategories)[number];
export type ReportStatus = 'pending' | 'reviewed' | 'dismissed';
export type ReportDecision = Exclude<ReportStatus, 'pending'>;
export interface ReportSummary {
    id: string;
    category: ReportCategory;
    status: ReportStatus;
    createdAt: string;
}
export interface ReportDetail extends ReportSummary {
    content: string;
    description: string | null;
}

export const reportMessage = (id: string, body: { category: ReportCategory; description: string }) =>
    api.post('/me/messages/' + linkPath(id) + '/report', body);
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
