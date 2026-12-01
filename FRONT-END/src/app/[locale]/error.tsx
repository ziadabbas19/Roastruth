'use client';

import { useTranslations } from 'next-intl';

export default function ErrorPage({ reset }: { reset: () => void }) {
    const t = useTranslations('errors');
    const common = useTranslations('common');
    return (
        <main id="main" className="center-page container">
            <section className="content-panel status-panel">
                <h1>{t('error')}</h1>
                <p>{t('errorBody')}</p>
                <button className="button primary" onClick={reset}>
                    {common('retry')}
                </button>
            </section>
        </main>
    );
}
