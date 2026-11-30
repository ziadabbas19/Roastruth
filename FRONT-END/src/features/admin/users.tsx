'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import { getUsers, type UserFilters } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';
import { dateOnlyStyle } from '@/lib/date-time';

export default function AdminUsers() {
    const t = useTranslations('admin');
    const base = '/' + useLocale() + '/admin/users/';
    const [search, setSearch] = useState('');
    const [filters, setFilters] = useState<UserFilters>({
        q: '',
        status: 'all',
        role: 'all',
        sort: 'newest',
        page: 1
    });
    const users = useQuery({
        queryKey: ['private', 'admin', 'users', filters],
        queryFn: ({ signal }) => getUsers(filters, signal),
        placeholderData: keepPreviousData
    });
    const update = (changes: Partial<UserFilters>) => setFilters({ ...filters, page: 1, ...changes });
    return (
        <div className="app-flow">
            <header className="page-heading">
                <h1>{t('users')}</h1>
                <p>{t('usersIntro')}</p>
            </header>
            <form
                className="admin-filters"
                role="search"
                onSubmit={(event) => {
                    event.preventDefault();
                    update({ q: search.trim() });
                }}
            >
                <label className="field">
                    {t('search')}
                    <input
                        type="search"
                        value={search}
                        maxLength={254}
                        placeholder={t('searchUsers')}
                        onChange={(event) => setSearch(event.target.value)}
                    />
                </label>
                <button className="button secondary" aria-label={t('search')}>
                    <Search size={17} />
                </button>
                <label className="field">
                    {t('status')}
                    <select
                        value={filters.status}
                        onChange={(event) => update({ status: event.target.value as UserFilters['status'] })}
                    >
                        {(['all', 'active', 'suspended'] as const).map((key) => (
                            <option key={key} value={key}>
                                {t('accountStatus.' + key)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('roleFilter')}
                    <select
                        value={filters.role}
                        onChange={(event) => update({ role: event.target.value as UserFilters['role'] })}
                    >
                        <option value="all">{t('everyone')}</option>
                        <option value="staff">{t('staffOnly')}</option>
                    </select>
                </label>
                <label className="field">
                    {t('sort')}
                    <select
                        value={filters.sort}
                        onChange={(event) => update({ sort: event.target.value as UserFilters['sort'] })}
                    >
                        {(['newest', 'oldest', 'username'] as const).map((key) => (
                            <option key={key} value={key}>
                                {t('sortBy.' + key)}
                            </option>
                        ))}
                    </select>
                </label>
            </form>
            {users.isPending ? (
                <Loading block />
            ) : users.isError ? (
                <Failure error={users.error} retry={() => void users.refetch()} />
            ) : users.data.users.length ? (
                <div className="panel admin-table-wrap">
                    <table className="admin-table">
                        <thead>
                            <tr>
                                <th scope="col">{t('username')}</th>
                                <th scope="col">{t('email')}</th>
                                <th scope="col">{t('status')}</th>
                                <th scope="col">{t('joined')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {users.data.users.map((user) => (
                                <tr key={user.id}>
                                    <td>
                                        <Link className="text-link" href={base + user.id}>
                                            <bdi>{user.username}</bdi>
                                        </Link>
                                        {user.role && <span className="badge">{t('role.' + user.role)}</span>}
                                    </td>
                                    <td dir="ltr">{user.email ?? '—'}</td>
                                    <td>
                                        <span className={'badge ' + user.status}>
                                            {t('accountStatus.' + user.status)}
                                        </span>
                                    </td>
                                    <td>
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
        </div>
    );
}
