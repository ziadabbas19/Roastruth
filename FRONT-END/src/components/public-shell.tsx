'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { Brand } from './brand';
import { Appearance, LanguageLink } from './preferences';

export function PublicHeader() {
    const locale = useLocale();
    const t = useTranslations('nav');
    return (
        <header className="public-header">
            <div className="container header-inner">
                <Brand href={'/' + locale} label={t('logo')} variant="navbar" />
                <nav aria-label={t('menu')} className="public-nav">
                    <Appearance />
                    <LanguageLink compact />
                    <Link href={`/${locale}/login`} className="button secondary nav-login">
                        {t('login')}
                    </Link>
                </nav>
            </div>
        </header>
    );
}

export function PublicFooter() {
    const locale = useLocale();
    const t = useTranslations('nav');
    const info = useTranslations('info');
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
                </nav>
            </div>
        </footer>
    );
}
