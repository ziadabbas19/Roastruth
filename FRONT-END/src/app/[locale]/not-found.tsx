'use client';

import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { PublicFooter, PublicHeader } from '@/components/public-shell';

export default function NotFound() {
    const locale = useLocale();
    const t = useTranslations('errors');
    return (
        <>
            <PublicHeader />
            <main id="main" className="center-page container">
                <div className="content-panel status-panel">
                    <p className="eyebrow">404</p>
                    <h1>{t('notFound')}</h1>
                    <p>{t('notFoundBody')}</p>
                    <Link className="button primary" href={'/' + locale}>
                        {t('home')}
                    </Link>
                </div>
            </main>
            <PublicFooter />
        </>
    );
}
