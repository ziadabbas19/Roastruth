'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { createContext, useContext, useEffect, useRef } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    Activity,
    ArrowLeft,
    BookOpen,
    Ellipsis,
    Flag,
    LayoutDashboard,
    Lock,
    ScrollText,
    ShieldCheck,
    Users
} from 'lucide-react';
import { Brand } from '@/components/brand';
import { leaveOverlays } from '@/components/overlay';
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
import { useAdminPaths } from './paths';
import { useSettled } from '@/lib/settled';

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

/** Bottom-bar overflow on phones. Closes on navigation (remounted per path), outside taps and Escape. */
function MoreMenu({
    label,
    current,
    children
}: {
    label: string;
    current: boolean;
    children: React.ReactNode;
}) {
    const menu = useRef<HTMLDetailsElement>(null);
    useEffect(() => {
        const details = menu.current!;
        const outside = (event: PointerEvent) => {
            if (!details.contains(event.target as Node)) details.open = false;
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || !details.open) return;
            details.open = false;
            details.querySelector('summary')?.focus();
        };
        document.addEventListener('pointerdown', outside);
        details.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', outside);
            details.removeEventListener('keydown', escape);
        };
    }, []);
    return (
        <details className="admin-more" ref={menu}>
            <summary className="app-nav-link" data-current={current || undefined}>
                <Ellipsis size={20} aria-hidden="true" />
                <span className="app-nav-label">{label}</span>
            </summary>
            <div className="admin-more-menu">{children}</div>
        </details>
    );
}

/** Bottom-bar names, where a slot is about 60px wide on a 360px phone. */
const shortLabels = { users: 'usersShort', library: 'libraryShort' } as const;

export default function AdminShell({ children }: { children: React.ReactNode }) {
    const locale = useLocale();
    const { base, site } = useAdminPaths();
    const t = useTranslations('admin');
    const path = usePathname();
    const client = useQueryClient();
    const settled = useSettled();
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
        if (httpStatus(state.error) === 401)
            leaveOverlays(() => window.location.replace('/' + locale + '/login'));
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
    const links = sections
        .filter(([, , , permission]) => state.data.permissions.includes(permission))
        .map(([suffix, label, Icon]) => {
            const href = base + suffix;
            const current = path === href || Boolean(suffix && path.startsWith(href + '/'));
            // The bottom bar has room for short names only.
            const link = (short = false) => (
                <Link
                    key={href}
                    href={href}
                    // Every route is dynamic, so only a full prefetch loads the page's code before the
                    // tap. It waits until the first screen has loaded, so it never competes with it.
                    prefetch={settled}
                    className="app-nav-link"
                    aria-current={current ? 'page' : undefined}
                >
                    <Icon size={20} aria-hidden="true" />
                    <span className="app-nav-label">
                        {t(
                            short && label in shortLabels
                                ? shortLabels[label as keyof typeof shortLabels]
                                : label
                        )}
                    </span>
                </Link>
            );
            return { current, link };
        });
    // Phones show four sections; the rest, the account and the way back sit behind "More".
    const extra = links.slice(4);
    const role = (
        <span className="admin-role">
            <bdi>{state.data.username}</bdi> · {t('role.' + state.data.role)}
        </span>
    );
    const back = (
        <Link className="button secondary small admin-back" href={site + '/' + locale + '/app'}>
            <ArrowLeft size={16} className="directional" />
            {t('backToApp')}
        </Link>
    );
    return (
        <AdminContext.Provider value={state.data}>
            <div className="workspace admin-workspace" data-sidebar="expanded">
                <aside className="app-sidebar">
                    <Brand href={base} label={t('title')} variant="navbar" />
                    <nav aria-label={t('title')}>{links.map(({ link }) => link())}</nav>
                    <div className="sidebar-footer">
                        <Appearance />
                        <LanguageLink compact />
                    </div>
                </aside>
                <div className="workspace-main">
                    <header className="app-header admin-header">
                        <div className="mobile-brand">
                            <Brand href={base} label={t('title')} variant="navbar" />
                        </div>
                        {role}
                        {back}
                        <div className="mobile-tools">
                            <Appearance />
                            <LanguageLink compact />
                        </div>
                        <button
                            type="button"
                            className="button secondary small admin-lock"
                            aria-label={t('lock')}
                            disabled={lock.isPending}
                            onClick={() => lock.mutate()}
                        >
                            <Lock size={16} aria-hidden="true" />
                            <span className="admin-lock-label">{t('lock')}</span>
                        </button>
                    </header>
                    <main className="app-content" id="main">
                        {children}
                    </main>
                </div>
                <nav className="mobile-nav admin-mobile-nav" aria-label={t('title')}>
                    {links.slice(0, 4).map(({ link }) => link(true))}
                    <MoreMenu key={path} label={t('moreMenu')} current={extra.some(({ current }) => current)}>
                        {extra.map(({ link }) => link())}
                        {role}
                        {back}
                    </MoreMenu>
                </nav>
            </div>
        </AdminContext.Provider>
    );
}
