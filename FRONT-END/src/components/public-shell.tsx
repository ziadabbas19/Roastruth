'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState } from 'react';
import { ArrowRight, Menu, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { Brand } from './brand';
import { InstallButton } from './install-button';
import { Appearance, LanguageLink } from './preferences';
import { useSite } from './providers';
import { useOverlay } from './overlay';

export function PublicHeader() {
    const locale = useLocale();
    const t = useTranslations('nav');
    const home = useTranslations('home');
    const onHome = usePathname() === '/' + locale;
    const [open, setOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    useOverlay(open, () => setOpen(false), menu);
    const { adminHost, signedIn } = useSite();
    // The admin host only signs staff in; the site's pages live on the main host.
    if (adminHost)
        return (
            <header className="public-header">
                <div className="container header-inner">
                    <Brand href={'/' + locale} label={t('logo')} variant="navbar" />
                    <nav aria-label={t('menu')} className="public-nav">
                        <Appearance />
                        <LanguageLink compact />
                    </nav>
                </div>
            </header>
        );
    return (
        <header className="public-header">
            <div
                className="container header-inner"
                ref={menu}
                onBlur={(event) => {
                    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                        setOpen(false);
                }}
            >
                <Brand href={'/' + locale} label={t('logo')} variant="navbar" />
                <button
                    type="button"
                    className="quiet-button public-menu-toggle"
                    aria-label={t('menu')}
                    aria-controls="public-header-menu"
                    aria-expanded={open}
                    onClick={() => setOpen((value) => !value)}
                >
                    {open ? <X size={22} /> : <Menu size={22} />}
                </button>
                <div className="public-header-menu" id="public-header-menu" data-open={open}>
                    <nav aria-label={t('sections')} className="public-pages">
                        <Link
                            href={`/${locale}`}
                            aria-current={onHome ? 'page' : undefined}
                            onClick={() => setOpen(false)}
                        >
                            {t('home')}
                        </Link>
                        <Link href={`/${locale}/explore`} onClick={() => setOpen(false)}>
                            {t('explore')}
                        </Link>
                        <Link href={`/${locale}#workflow`} onClick={() => setOpen(false)}>
                            {t('workflow')}
                        </Link>
                        <Link href={`/${locale}#faq`} onClick={() => setOpen(false)}>
                            {t('faq')}
                        </Link>
                    </nav>
                    <nav aria-label={t('menu')} className="public-nav">
                        <Appearance />
                        <LanguageLink compact />
                        {signedIn ? (
                            <Link
                                href={`/${locale}/app`}
                                className="button primary nav-register"
                                onClick={() => setOpen(false)}
                            >
                                {t('openApp')}
                                <ArrowRight size={15} className="directional" />
                            </Link>
                        ) : (
                            <>
                                <Link
                                    href={`/${locale}/login`}
                                    className="button secondary nav-login"
                                    onClick={() => setOpen(false)}
                                >
                                    {t('login')}
                                </Link>
                                <Link
                                    href={`/${locale}/register`}
                                    className="button primary nav-register"
                                    onClick={() => setOpen(false)}
                                >
                                    {home('start')}
                                    <ArrowRight size={15} className="directional" />
                                </Link>
                            </>
                        )}
                    </nav>
                </div>
            </div>
        </header>
    );
}

export function PublicFooter() {
    const locale = useLocale();
    const t = useTranslations('nav');
    const info = useTranslations('info');
    if (useSite().adminHost) return null;
    return (
        <footer className="public-footer">
            <div className="container footer-inner">
                <Brand href={'/' + locale} label={t('logo')} />
                <nav className="footer-links" aria-label={t('menu')}>
                    {(['about', 'privacy', 'guidelines'] as const).map((page) => (
                        <Link href={`/${locale}/${page}`} key={page}>
                            {info(page)}
                        </Link>
                    ))}
                    <InstallButton />
                </nav>
            </div>
        </footer>
    );
}
