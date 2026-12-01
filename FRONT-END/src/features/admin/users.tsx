'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Download, Search } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import { exportUsers, getUsers, type EmailStatus, type UserFilters } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';
import { dateOnlyStyle } from '@/lib/date-time';
import { ActionDialog } from './access';
import { useAdminPaths } from './paths';
import { useAdmin } from './shell';

/** Email views are audited, so lists aren't refetched just because the window regained focus. */
export const auditedQuery = { staleTime: 5 * 60000, refetchOnWindowFocus: false } as const;

export function EmailState({ email, status }: { email: string | null; status: EmailStatus }) {
    const t = useTranslations('admin');
    return (
        <span className="admin-email">
            {email && <bdi dir="ltr">{email}</bdi>}
            <span className={'badge ' + status}>{t('emailState.' + status)}</span>
        </span>
    );
}

const selects = {
    status: ['all', 'active', 'suspended'],
    role: ['all', 'staff'],
    email: ['all', 'verified', 'pending', 'none'],
    method: ['all', 'password', 'google', 'x'],
    profile: ['all', 'public', 'hidden'],
    sort: ['newest', 'oldest', 'username']
} as const;

function download(blob: Blob, name: string) {
    const url = URL.createObjectURL(blob);
    const link = Object.assign(document.createElement('a'), { href: url, download: name });
    link.click();
    URL.revokeObjectURL(url);
}

export default function AdminUsers() {
    const t = useTranslations('admin');
    const admin = useAdmin();
    const base = useAdminPaths().base + '/users/';
    const [search, setSearch] = useState('');
    const [exporting, setExporting] = useState(false);
    const [filters, setFilters] = useState<UserFilters>({
        q: '',
        status: 'all',
        role: 'all',
        email: 'all',
        method: 'all',
        profile: 'all',
        sort: 'newest',
        page: 1
    });
    const users = useQuery({
        queryKey: ['private', 'admin', 'users', filters],
        queryFn: ({ signal }) => getUsers(filters, signal),
        placeholderData: keepPreviousData,
        ...auditedQuery
    });
    const update = (changes: Partial<UserFilters>) => setFilters({ ...filters, page: 1, ...changes });
    const label = (name: string, value: string) =>
        value === 'all' ? t('any') : t(name === 'sort' ? 'sortBy.' + value : 'filter.' + name + '.' + value);
    return (
        <div className="app-flow">
            <header className="page-heading admin-heading">
                <div>
                    <h1>{t('users')}</h1>
                    <p>{t(admin.can('users.email') ? 'usersIntro' : 'usersIntroMasked')}</p>
                </div>
                {admin.can('users.export') && (
                    <button type="button" className="button secondary" onClick={() => setExporting(true)}>
                        <Download size={17} />
                        {t('exportUsers')}
                    </button>
                )}
            </header>
            <form
                className="admin-filters"
                role="search"
                onSubmit={(event) => {
                    event.preventDefault();
                    update({ q: search.trim() });
                }}
            >
                <label className="field admin-search">
                    {t('search')}
                    <span className="admin-search-row">
                        <input
                            type="search"
                            value={search}
                            maxLength={254}
                            placeholder={t(admin.can('users.email') ? 'searchUsers' : 'searchUsersMasked')}
                            onChange={(event) => setSearch(event.target.value)}
                        />
                        <button className="button secondary" aria-label={t('search')}>
                            <Search size={17} />
                        </button>
                    </span>
                </label>
                {(Object.keys(selects) as (keyof typeof selects)[]).map((name) => (
                    <label className="field" key={name}>
                        {t('filterLabel.' + name)}
                        <select
                            value={filters[name]}
                            onChange={(event) => update({ [name]: event.target.value })}
                        >
                            {selects[name].map((value) => (
                                <option key={value} value={value}>
                                    {label(name, value)}
                                </option>
                            ))}
                        </select>
                    </label>
                ))}
            </form>
            {users.isPending ? (
                <Loading block />
            ) : users.isError ? (
                <Failure error={users.error} retry={() => void users.refetch()} />
            ) : users.data.users.length ? (
                <div className="panel admin-table-wrap">
                    <table className="admin-table admin-cards" aria-busy={users.isFetching}>
                        <thead>
                            <tr>
                                <th scope="col">{t('account')}</th>
                                <th scope="col">{t('email')}</th>
                                <th scope="col">{t('signIn')}</th>
                                <th scope="col">{t('status')}</th>
                                <th scope="col">{t('lastActive')}</th>
                                <th scope="col">{t('joined')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {users.data.users.map((user) => (
                                <tr key={user.id}>
                                    <th scope="row">
                                        {/* One prefetch per row would be a server request that loads nothing. */}
                                        <Link className="text-link" href={base + user.id} prefetch={false}>
                                            <bdi>{user.displayName || user.username}</bdi>
                                        </Link>
                                        <bdi className="profile-handle">@{user.username}</bdi>
                                        {user.role && <span className="badge">{t('role.' + user.role)}</span>}
                                    </th>
                                    <td data-label={t('email')}>
                                        <EmailState email={user.email} status={user.emailStatus} />
                                    </td>
                                    <td data-label={t('signIn')}>
                                        {user.signIn.map((method) => t('method.' + method)).join(' · ') ||
                                            t('notAvailable')}
                                    </td>
                                    <td data-label={t('status')}>
                                        <span className={'badge ' + user.status}>
                                            {t('filter.status.' + user.status)}
                                        </span>
                                    </td>
                                    <td data-label={t('lastActive')}>
                                        {user.lastActiveAt ? (
                                            <LocalTime value={user.lastActiveAt} />
                                        ) : (
                                            t('notAvailable')
                                        )}
                                    </td>
                                    <td data-label={t('joined')}>
                                        <LocalTime value={user.createdAt} style={dateOnlyStyle} />
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            ) : (
                <p className="panel empty">{t('noUsers')}</p>
            )}
            {users.data && (
                <div className="button-row admin-pager">
                    <button
                        type="button"
                        className="button secondary"
                        disabled={filters.page === 1 || users.isFetching}
                        onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                    >
                        {t('previous')}
                    </button>
                    <span>{t('page', { page: filters.page })}</span>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={!users.data.hasMore || users.isFetching}
                        onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                    >
                        {t('next')}
                    </button>
                </div>
            )}
            {exporting && (
                <ActionDialog
                    title={t('exportUsers')}
                    body={t('confirm.export')}
                    action={t('exportUsers')}
                    run={(reason) => exportUsers(filters, reason)}
                    onDone={(blob) => download(blob as Blob, 'users.csv')}
                    onClose={() => setExporting(false)}
                />
            )}
        </div>
    );
}
