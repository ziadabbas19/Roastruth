'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery } from '@tanstack/react-query';
import { House, Inbox, Link2, Settings2, LogOut, UserRound } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Appearance, LanguageLink } from '@/components/preferences';
import { Failure, Loading } from '@/components/feedback';
import { httpStatus, listenForSessionChanges, signOut } from '@/lib/api';
import { profileQuery } from '@/lib/queries';

export default function PrivateShell({ children }: { children: React.ReactNode }) {
    const base = '/' + useLocale();
    const t = useTranslations('nav');
    const labels = useTranslations('dashboard');
    const path = usePathname();
    const [leaving, setLeaving] = useState(false);
    const account = useQuery(profileQuery);
    const logout = useMutation({ mutationFn: () => signOut(false) });
    useEffect(
        () =>
            listenForSessionChanges(() => {
                setLeaving(true);
                window.location.replace(base + '/login');
            }),
        [base]
    );
    useEffect(() => {
        if (httpStatus(account.error) === 401) window.location.replace(base + '/login');
    }, [account.error, base]);
    if (account.isPending || leaving || httpStatus(account.error) === 401) {
        return (
            <main id="main" className="container centered">
                <Loading block />
            </main>
        );
    }
    if (account.isError)
        return (
            <main id="main" className="container centered">
                <Failure error={account.error} retry={() => void account.refetch()} />
            </main>
        );
    const routes = [
        ['', 'home', House],
        ['/inbox', 'inbox', Inbox],
        ['/share', 'share', Link2],
        ['/settings', 'settings', Settings2]
    ] as const;
    const nav = routes.map(([suffix, label, Icon]) => {
        const href = base + '/app' + suffix;
        const current = path === href;
        return (
            <Link key={href} href={href} className="app-nav-link" aria-current={current ? 'page' : undefined}>
                <Icon size={20} aria-hidden="true" />
                <span>{t(label)}</span>
            </Link>
        );
    });
    return (
        <div className="workspace">
            <aside className="app-sidebar">
                <Brand href={base + '/app'} label={t('logo')} />
                <nav aria-label={t('menu')}>{nav}</nav>
                <div className="sidebar-footer">
                    <Appearance />
                    <LanguageLink compact />
                </div>
            </aside>
            <div className="workspace-main">
                <header className="app-header">
                    <div className="mobile-brand">
                        <Brand href={base + '/app'} label={t('logo')} variant="navbar" />
                    </div>
                    <div className="mobile-tools">
                        <Appearance />
                        <LanguageLink compact />
                    </div>
                    <details className="account-menu">
                        <summary>
                            <UserRound size={18} aria-hidden="true" />
                            <span>
                                <bdi>{account.data.username}</bdi>
                            </span>
                            <span className="sr-only">{t('account')}</span>
                        </summary>
                        <div className="account-popover">
                            <Link href={base + '/app/settings'}>{t('settings')}</Link>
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
                        </div>
                    </details>
                </header>
                <main className="app-content" id="main">
                    {children}
                </main>
            </div>
            <nav className="mobile-nav" aria-label={t('menu')}>
                {nav}
            </nav>
        </div>
    );
}
