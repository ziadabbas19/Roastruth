'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Activity,
    ArrowLeft,
    BookOpen,
    Flag,
    LayoutDashboard,
    Lock,
    ScrollText,
    ShieldCheck,
    Users
} from 'lucide-react';
import { Brand } from '@/components/brand';
import { Appearance, LanguageLink } from '@/components/preferences';
import { Failure, Loading } from '@/components/feedback';
import { httpStatus } from '@/lib/api';
import {
    adminLockedEvent,
    getAdminState,
    lockConsole,
    type AdminState,
    type Permission
} from '@/lib/admin-api';
import { adminStateKey, Enroll, Unlock } from './access';

const AdminContext = createContext<AdminState | null>(null);
/** The signed-in staff member. Only rendered inside an unlocked console. */
export function useAdmin() {
    const state = useContext(AdminContext)!;
    return { ...state, can: (permission: Permission) => state.permissions.includes(permission) };
}

const sections = [
    ['', 'overview', LayoutDashboard, 'overview'],
    ['/users', 'users', Users, 'users.read'],
    ['/reports', 'reports', Flag, 'reports.read'],
    ['/library', 'library', BookOpen, 'library.manage'],
    ['/team', 'team', ShieldCheck, 'team.read'],
    ['/audit', 'audit', ScrollText, 'audit.read'],
    ['/system', 'system', Activity, 'system.read']
] as const;

export default function AdminShell({ children }: { children: React.ReactNode }) {
    const locale = useLocale();
    const base = '/' + locale + '/admin';
    const t = useTranslations('admin');
    const path = usePathname();
    const client = useQueryClient();
    const state = useQuery({
        queryKey: adminStateKey,
        queryFn: ({ signal }) => getAdminState(signal),
        staleTime: 60000,
        retry: false
    });
    const lock = useMutation({
        mutationFn: lockConsole,
        onSettled: () => client.invalidateQueries({ queryKey: adminStateKey })
    });
    useEffect(() => {
        const locked = () => void client.invalidateQueries({ queryKey: adminStateKey });
        window.addEventListener(adminLockedEvent, locked);
        return () => window.removeEventListener(adminLockedEvent, locked);
    }, [client]);
    useEffect(() => {
        if (httpStatus(state.error) === 401) window.location.replace('/' + locale + '/login');
    }, [state.error, locale]);

    const gate = (content: React.ReactNode) => (
        <main id="main" className="container centered admin-gate-page">
            {content}
        </main>
    );
    if (state.isPending) return gate(<Loading block />);
    if (state.isError)
        return gate(
            httpStatus(state.error) === 404 ? (
                <p className="panel empty">{t('notFound')}</p>
            ) : (
                <Failure error={state.error} retry={() => void state.refetch()} />
            )
        );
    if (!state.data.enrolled) return gate(<Enroll />);
    if (!state.data.session) return gate(<Unlock />);
    const nav = sections
        .filter(([, , , permission]) => state.data.permissions.includes(permission))
        .map(([suffix, label, Icon]) => {
            const href = base + suffix;
            return (
                <Link
                    key={href}
                    href={href}
                    className="app-nav-link"
                    aria-current={path === href ? 'page' : undefined}
                >
                    <Icon size={20} aria-hidden="true" />
                    <span className="app-nav-label">{t(label)}</span>
                </Link>
            );
        });
    return (
        <AdminContext.Provider value={state.data}>
            <div className="workspace admin-workspace" data-sidebar="expanded">
                <aside className="app-sidebar">
                    <Brand href={base} label={t('title')} variant="navbar" />
                    <nav aria-label={t('title')}>{nav}</nav>
                    <div className="sidebar-footer">
                        <Appearance />
                        <LanguageLink compact />
                    </div>
                </aside>
                <div className="workspace-main">
                    <header className="app-header">
                        <div className="mobile-brand">
                            <Brand href={base} label={t('title')} variant="navbar" />
                        </div>
                        <span className="admin-role">
                            <bdi>{state.data.username}</bdi> · {t('role.' + state.data.role)}
                        </span>
                        <Link className="button secondary small" href={'/' + locale + '/app'}>
                            <ArrowLeft size={16} className="directional" />
                            {t('backToApp')}
                        </Link>
                        <button
                            type="button"
                            className="button secondary small"
                            disabled={lock.isPending}
                            onClick={() => lock.mutate()}
                        >
                            <Lock size={16} />
                            {t('lock')}
                        </button>
                    </header>
                    <main className="app-content" id="main">
                        {children}
                    </main>
                </div>
                <nav className="mobile-nav" aria-label={t('title')}>
                    {nav}
                </nav>
            </div>
        </AdminContext.Provider>
    );
}
