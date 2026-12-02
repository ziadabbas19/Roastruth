'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
    Compass,
    Layers,
    Users,
    House,
    Inbox,
    Link2,
    Settings2,
    LogOut,
    UserRound,
    ShieldCheck,
    PanelLeftClose,
    PanelLeftOpen
} from 'lucide-react';
import { useLive } from '@/lib/live';
import { NotificationBell } from '@/features/notifications/notifications';
import { Avatar } from '@/components/avatar';
import { Brand } from '@/components/brand';
import { leaveOverlays, Popover } from '@/components/overlay';
import { Appearance, LanguageLink } from '@/components/preferences';
import { Failure, Loading } from '@/components/feedback';
import { getAccess, httpStatus, listenForSessionChanges, signOut } from '@/lib/api';
import { useSettled } from '@/lib/settled';
import { profileQuery, unreadQuery } from '@/lib/queries';
import { useAdminPaths } from '@/features/admin/paths';

export default function PrivateShell({ children }: { children: React.ReactNode }) {
    const base = '/' + useLocale();
    const t = useTranslations('nav');
    const labels = useTranslations('dashboard');
    const path = usePathname();
    const adminEntry = useAdminPaths().entry;
    const [leaving, setLeaving] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const account = useQuery(profileQuery);
    const settled = useSettled();
    useLive({ inbox: true, enabled: Boolean(account.data) && httpStatus(account.error) !== 401 });
    const unread = useQuery({ ...unreadQuery, enabled: account.isSuccess });
    const access = useQuery({
        queryKey: ['private', 'access'],
        queryFn: ({ signal }) => getAccess(signal),
        enabled: account.isSuccess
    });
    const logout = useMutation({ mutationFn: () => signOut(false) });
    useEffect(
        () =>
            listenForSessionChanges((change, external) => {
                if (change === 'signed-out') {
                    setLeaving(true);
                    leaveOverlays(() => window.location.replace(base + '/login'));
                } else if (external) {
                    setLeaving(true);
                    leaveOverlays(() => window.location.reload());
                }
            }),
        [base]
    );
    useEffect(() => {
        if (httpStatus(account.error) === 401) leaveOverlays(() => window.location.replace(base + '/login'));
    }, [account.error, base]);
    if (leaving || account.isPending || httpStatus(account.error) === 401) {
        return (
            <main id="main" className="container centered">
                <Loading block />
            </main>
        );
    }
    if (account.isError && !account.data)
        return (
            <main id="main" className="container centered">
                <Failure error={account.error} retry={() => void account.refetch()} />
            </main>
        );
    if (!account.data) return <Loading block />;
    const routes = [
        ['', 'home', House],
        ['/inbox', 'inbox', Inbox],
        ['/studio', 'studio', Layers],
        ['/explore', 'explore', Compass],
        ['/duo', 'duo', Users],
        ['/profile', 'myProfile', UserRound],
        ['/share', 'share', Link2],
        ['/settings', 'settings', Settings2]
    ] as const;
    // Phones keep five destinations in the bottom bar; the rest live in the account menu.
    const mobileRoutes = routes.filter(([suffix]) =>
        ['', '/inbox', '/studio', '/explore', '/duo'].includes(suffix)
    );
    const links = (list: readonly (typeof routes)[number][]) =>
        list.map(([suffix, label, Icon]) => {
            const href = base + '/app' + suffix;
            const current = path === href;
            // Every route is dynamic, so only a full prefetch loads the page's code before the tap.
            // It waits until the first screen has loaded, so it never competes with it.
            return (
                <Link
                    key={href}
                    href={href}
                    prefetch={settled}
                    className="app-nav-link"
                    aria-current={current ? 'page' : undefined}
                >
                    <Icon size={20} aria-hidden="true" />
                    <span className="app-nav-label">{t(label)}</span>
                    {label === 'inbox' && Boolean(unread.data) && (
                        <span className="nav-count" aria-hidden="true">
                            {unread.data}
                        </span>
                    )}
                </Link>
            );
        });
    return (
        <div className="workspace" data-sidebar={collapsed ? 'collapsed' : 'expanded'}>
            <aside className="app-sidebar">
                {collapsed ? (
                    <Link className="sidebar-symbol" href={base + '/app'} aria-label={t('logo')}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src="/app-icon.svg" width={40} height={40} alt="" />
                    </Link>
                ) : (
                    <Brand href={base + '/app'} label={t('logo')} variant="navbar" />
                )}
                <nav aria-label={t('menu')}>
                    {links(routes)}
                    {access.data?.canModerate && (
                        <Link className="app-nav-link" href={adminEntry} prefetch={false}>
                            <ShieldCheck size={20} aria-hidden="true" />
                            <span className="app-nav-label">{t('admin')}</span>
                        </Link>
                    )}
                </nav>
                <div className="sidebar-footer">
                    <Appearance />
                    <LanguageLink compact />
                </div>
            </aside>
            <div className="workspace-main">
                <header className="app-header">
                    <button
                        type="button"
                        className="icon-button sidebar-toggle"
                        aria-label={t(collapsed ? 'expandSidebar' : 'collapseSidebar')}
                        aria-expanded={!collapsed}
                        onClick={() => setCollapsed(!collapsed)}
                    >
                        {collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}
                    </button>
                    <div className="mobile-brand">
                        <Brand href={base + '/app'} label={t('logo')} variant="navbar" />
                    </div>
                    <NotificationBell />
                    <Popover
                        className="account-menu"
                        panelClassName="account-popover"
                        summary={
                            <>
                                <Avatar
                                    name={account.data.displayName || account.data.username}
                                    avatarKey={account.data.avatarKey}
                                />
                                <span className="account-label">
                                    <bdi>{account.data.username}</bdi>
                                </span>
                                <span className="sr-only">{t('account')}</span>
                            </>
                        }
                    >
                        <strong className="account-popover-name">
                            <bdi>{account.data.username}</bdi>
                        </strong>
                        <Link href={base + '/app/profile'} prefetch={settled}>
                            {t('myProfile')}
                        </Link>
                        <Link href={base + '/app/share'} prefetch={settled}>
                            {t('share')}
                        </Link>
                        <Link href={base + '/app/visits'} prefetch={settled}>
                            {t('visits')}
                        </Link>
                        <Link href={base + '/app/settings'} prefetch={settled}>
                            {t('settings')}
                        </Link>
                        {access.data?.canModerate && (
                            <Link className="mobile-moderation" href={adminEntry} prefetch={false}>
                                {t('admin')}
                            </Link>
                        )}
                        <div className="account-preferences">
                            <Appearance variant="inline" />
                            <LanguageLink compact />
                        </div>
                        <button
                            type="button"
                            className="quiet-button"
                            disabled={logout.isPending}
                            onClick={() => logout.mutate()}
                        >
                            <LogOut size={18} />
                            {labels('signOut')}
                        </button>
                        {logout.isError && <Failure error={logout.error} />}
                    </Popover>
                </header>
                <main className="app-content" id="main">
                    {children}
                </main>
            </div>
            <nav className="mobile-nav" aria-label={t('menu')}>
                {links(mobileRoutes)}
            </nav>
        </div>
    );
}
