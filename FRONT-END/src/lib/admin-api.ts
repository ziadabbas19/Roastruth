import { apiCode, productApi as api, type ReportCategory, type ReportStatus } from './api';
import { deviceTimeZone } from './date-time';
import type { Localized } from '@/features/library/types';
import type { CoverPreset } from './covers';

export type Role = 'owner' | 'admin' | 'moderator';
export type Permission =
    | 'overview'
    | 'users.read'
    | 'users.content'
    | 'users.email'
    | 'users.export'
    | 'users.manage'
    | 'reports.read'
    | 'reports.manage'
    | 'library.manage'
    | 'team.read'
    | 'team.manage'
    | 'audit.read'
    | 'system.read';
export interface AdminState {
    role: Role;
    username: string;
    permissions: Permission[];
    enrolled: boolean;
    passwordSet: boolean;
    session: { expiresAt: string; recent: boolean } | null;
}
export interface OverviewDay {
    day: string;
    signups: number;
    activeUsers: number;
    messages: number;
    followUps: number;
    answers: number;
    published: number;
    reports: number;
    deliveryFailures: number;
}
export interface Overview {
    range: { from: string; to: string; days: number };
    totals: {
        users: number;
        suspended: number;
        openReports: number;
        signIn: Record<SignInMethod, number>;
        emails: Record<EmailStatus, number>;
    };
    period: Omit<OverviewDay, 'day'> & {
        answered: number;
        answerRate: number | null;
        delivery: { channel: 'email' | 'push'; failed: number }[];
    };
    daily: OverviewDay[];
    timeZone: string;
}
export type OverviewRange = { days: number } | { from: string; to: string };
export type AccountStatus = 'active' | 'suspended';
export type EmailStatus = 'verified' | 'pending' | 'none';
export type SignInMethod = 'password' | 'google' | 'x';
export interface UserRow {
    id: string;
    username: string;
    displayName: string | null;
    createdAt: string;
    status: AccountStatus;
    suspendedUntil: string | null;
    role: Role | null;
    /** Full for owners and admins, masked for moderators. */
    email: string | null;
    emailStatus: EmailStatus;
    signIn: SignInMethod[];
    lastActiveAt: string | null;
    profilePublic: boolean;
}
export interface ReportSummary {
    id: string;
    category: ReportCategory;
    status: ReportStatus;
    createdAt: string;
}
export interface UserSession {
    id: string;
    device: { type: string; browser: string | null; os: string | null } | null;
    createdAt: string;
    lastActiveAt: string;
    expiresAt: string;
}
export interface UserDetail extends UserRow {
    publicHandle: string;
    publicLinkId: string;
    emailVerifiedAt: string | null;
    receiveMessages: boolean;
    messagingLocked: boolean;
    defaultReplyVisibility: 'public' | 'private';
    avatarKey: string | null;
    coverKey: string | null;
    coverPreset: CoverPreset | null;
    bio: string | null;
    usernameChangedAt: string | null;
    links: Partial<Record<'facebook' | 'x' | 'instagram' | 'snapchat' | 'website', string>>;
    language: string | null;
    notifications: Record<string, { inApp: boolean; push: boolean; email: string }> | null;
    connected: Partial<Record<'google' | 'x', string>> | null;
    previousAddresses: string[];
    counts: Record<
        | 'received'
        | 'followUps'
        | 'answered'
        | 'published'
        | 'blockedSenders'
        | 'reportsAbout'
        | 'reportsFiled'
        | 'sessions',
        number
    >;
    sessions: UserSession[];
    reports: ReportSummary[];
    reportsFiled: ReportSummary[];
    timeline?: AuditEntry[];
}
export interface UserActivityDay {
    day: string;
    received: number;
    followUps: number;
    answered: number;
    published: number;
}
export interface PublishedItem {
    slug: string;
    publishedAt: string;
    question: string;
    answer: string;
    followUp: boolean;
}
export interface UserFilters {
    q: string;
    status: 'all' | AccountStatus;
    role: 'all' | 'staff';
    email: 'all' | EmailStatus;
    method: 'all' | SignInMethod;
    profile: 'all' | 'public' | 'hidden';
    sort: 'newest' | 'oldest' | 'username';
    page: number;
}
export interface AdminReport {
    id: string;
    category: ReportCategory;
    status: ReportStatus;
    createdAt: string;
    target: 'message' | 'publicReply';
    assignee: string | null;
    notes: number;
}
export interface AdminReportDetail extends Omit<AdminReport, 'notes'> {
    description: string | null;
    content: string;
    replySnapshot: string | null;
    assigneeId: string | null;
    restricted: boolean;
    slug: string | null;
    ownerId: string | null;
    owner: string | null;
    notes: { id: string; note: string; createdAt: string; author: string | null }[];
    history: { id: string; action: string; reason: string | null; createdAt: string; actor: string | null }[];
}
export interface LibraryQuestion {
    id: string;
    categoryId: string;
    question: Localized;
    disabled: boolean;
    custom: boolean;
    editedAt: string | null;
    options: { id: string; label: Localized; allowsFreeText: boolean }[];
}
export interface TeamMember {
    userId: string;
    username: string;
    role: Role;
    grantedAt: string;
    grantedBy: string | null;
    mfaEnrolled: boolean;
}
export interface AuditEntry {
    id: string;
    action: string;
    target: string | null;
    reason: string | null;
    outcome: 'success' | 'rejected' | 'failed';
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    createdAt: string;
    actor: string | null;
}
export interface AuditFilters {
    actor: string;
    action: string;
    target: string;
    outcome: '' | AuditEntry['outcome'];
}
export interface SystemHealth {
    version: string;
    commit: string | null;
    node: string;
    startedAt: string;
    migrations: { applied: number; latest: string | null; pending: string[] };
    delivery: {
        channel: 'email' | 'push';
        configured: boolean;
        failed24h: number;
        failed7d: number;
        pending: number;
        expired: number;
        oldestPending: string | null;
    }[];
}

export const adminLockedEvent = 'roastruth-admin-locked';
/** Lets the console show the unlock screen as soon as the admin session ends. */
async function data<T>(request: Promise<{ data: T }>) {
    try {
        return (await request).data;
    } catch (error) {
        if (apiCode(error) === 'ADMIN_LOCKED' && typeof window !== 'undefined')
            window.dispatchEvent(new Event(adminLockedEvent));
        throw error;
    }
}
/** Errors of a file download arrive as a Blob; read them as JSON so error codes still work. */
async function jsonError(error: unknown): Promise<never> {
    const response = (error as { response?: { data?: unknown } }).response;
    if (response?.data instanceof Blob)
        response.data = await response.data
            .text()
            .then(JSON.parse)
            .catch(() => undefined);
    throw error;
}
const path = (...parts: string[]) => '/admin/' + parts.map(encodeURIComponent).join('/');

export const getAdminState = (signal?: AbortSignal) => data(api.get<AdminState>('/admin/state', { signal }));
export const enrollFactor = (password: string) =>
    data(api.post<{ secret: string; uri: string }>('/admin/mfa/enroll', { password }));
export const confirmFactor = (password: string, code: string) =>
    data(api.post<{ recoveryCodes: string[] }>('/admin/mfa/confirm', { password, code }));
export const unlockConsole = (body: { code: string } | { recoveryCode: string }) =>
    data(api.post('/admin/mfa/unlock', body));
export const reauthenticate = (password: string, code: string) =>
    data(api.post('/admin/mfa/reauth', { password, code }));
export const lockConsole = () => data(api.post('/admin/logout'));

export const getOverview = (range: OverviewRange, signal: AbortSignal) =>
    data(api.get<Overview>('/admin/overview', { params: { ...range, timeZone: deviceTimeZone() }, signal }));
const userParams = ({ q, ...filters }: UserFilters) => ({ ...filters, q: q || undefined });
export const getUsers = (filters: UserFilters, signal: AbortSignal) =>
    data(
        api.get<{ users: UserRow[]; hasMore: boolean }>('/admin/users', {
            params: userParams(filters),
            signal
        })
    );
/** Owner-only CSV of the filtered list. */
export const exportUsers = (filters: UserFilters, reason: string) =>
    data(
        api
            .post<Blob>(
                '/admin/users/export',
                { ...userParams(filters), page: undefined, reason },
                { responseType: 'blob' }
            )
            .catch(jsonError)
    );
export const getUser = async (id: string, signal: AbortSignal) =>
    (await data(api.get<{ user: UserDetail }>(path('users', id), { signal }))).user;
export const getUserActivity = (id: string, days: number, signal: AbortSignal) =>
    data(
        api.get<{ daily: UserActivityDay[]; timeZone: string }>(path('users', id, 'activity'), {
            params: { days, timeZone: deviceTimeZone() },
            signal
        })
    );
export const getUserPublished = (id: string, page: number, signal: AbortSignal) =>
    data(
        api.get<{ items: PublishedItem[]; hasMore: boolean }>(path('users', id, 'published'), {
            params: { page },
            signal
        })
    );
/** Staff view of a profile image, including hidden profiles. */
export const adminImagePath = (id: string, kind: 'avatar' | 'cover', key: string) =>
    '/api' + path('users', id, kind, key);
export type UserAction =
    | { kind: 'suspend'; days: number | null }
    | { kind: 'unsuspend' }
    | { kind: 'sessions/revoke'; session?: string }
    | { kind: 'messaging'; locked: boolean }
    | { kind: 'content/remove'; field: 'avatar' | 'cover' | 'bio' };
export const runUserAction = (id: string, { kind, ...body }: UserAction, reason: string) =>
    data(api.post<Record<string, unknown>>(path('users', id) + '/' + kind, { ...body, reason }));

export const getReports = (
    filters: { status: ReportStatus | 'all'; assigned: 'all' | 'me' | 'unassigned' },
    cursor: string | null,
    signal: AbortSignal
) =>
    data(
        api.get<{ reports: AdminReport[]; nextCursor: string | null }>('/admin/reports', {
            params: { ...filters, cursor },
            signal
        })
    );
export const getAdminReport = async (id: string, signal: AbortSignal) =>
    (await data(api.get<{ report: AdminReportDetail }>(path('reports', id), { signal }))).report;
export type ReportAction =
    | { kind: 'assign'; assignee: 'me' | null }
    | { kind: 'notes'; note: string }
    | { kind: 'decision'; decision: 'reviewed' | 'dismissed' | 'restricted'; reason?: string }
    | { kind: 'restore'; reason: string };
export const runReportAction = (id: string, { kind, ...body }: ReportAction) =>
    data(api.post(path('reports', id, kind), body));

export const getQuestions = (
    filters: { q: string; category: string; status: 'all' | 'active' | 'disabled'; page: number },
    signal: AbortSignal
) =>
    data(
        api.get<{
            questions: LibraryQuestion[];
            hasMore: boolean;
            categories?: { id: string; name: Localized }[];
        }>('/admin/library/questions', {
            params: { ...filters, q: filters.q || undefined, category: filters.category || undefined },
            signal
        })
    );
export const createQuestion = (body: { categoryId: string; question: Localized; options: Localized[] }) =>
    data(api.post<{ id: string }>('/admin/library/questions', body));
export const updateQuestion = (
    id: string,
    body: Partial<{
        categoryId: string;
        question: Localized;
        options: { id: string; label: Localized }[];
        disabled: boolean;
    }>
) => data(api.patch(path('library', 'questions', id), body));

export const getTeam = async (signal: AbortSignal) =>
    (await data(api.get<{ members: TeamMember[] }>('/admin/team', { signal }))).members;
export const grantRole = (username: string, role: Role) => data(api.post('/admin/team', { username, role }));
export const changeRole = (userId: string, role: Role) => data(api.patch(path('team', userId), { role }));
export const removeRole = (userId: string) => data(api.delete(path('team', userId)));

export const getAudit = (filters: AuditFilters, cursor: string | null, signal: AbortSignal) =>
    data(
        api.get<{ entries: AuditEntry[]; nextCursor: string | null }>('/admin/audit', {
            params: {
                ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
                cursor
            },
            signal
        })
    );
export const getSystem = (signal: AbortSignal) => data(api.get<SystemHealth>('/admin/system', { signal }));
