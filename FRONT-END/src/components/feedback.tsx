'use client';

import { useTranslations } from 'next-intl';
import { LoaderCircle } from 'lucide-react';
import { errorKey } from '@/lib/api';

export function Failure({ error, retry }: { error: unknown; retry?: () => void }) {
    const t = useTranslations('common');
    return (
        <div role="alert" className="notice error-notice">
            <span>{t(errorKey(error))}</span>
            {retry && (
                <button type="button" className="button secondary small" onClick={retry}>
                    {t('retry')}
                </button>
            )}
        </div>
    );
}
export function Loading({ block = false }: { block?: boolean }) {
    const t = useTranslations('common');
    return (
        <div role="status" className={block ? 'panel loading' : 'inline-loading'}>
            <LoaderCircle className="spin" size={18} aria-hidden="true" />
            {t('loading')}
        </div>
    );
}
