'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { EmailFlow } from './account-flows';
import { authOptions, connectionsQuery } from '@/lib/account-api';
import { profileKey } from '@/lib/queries';

export function VerificationBanner() {
    const t = useTranslations('accountSecurity');
    const common = useTranslations('common');
    const options = useQuery(authOptions);
    const client = useQueryClient();
    const [dismissed, dismiss] = useState(false);
    const [expanded, expand] = useState(false);
    if (dismissed || !options.data?.email) return null;
    return (
        <aside className="notice verification-banner">
            <div className="button-row">
                <strong>{t('verificationBanner')}</strong>
                <button
                    type="button"
                    className="quiet-button"
                    aria-expanded={expanded}
                    onClick={() => expand(!expanded)}
                >
                    {t('verify')}
                </button>
                <button type="button" className="quiet-button" onClick={() => dismiss(true)}>
                    {common('dismiss')}
                </button>
            </div>
            {expanded && (
                <EmailFlow
                    purpose="verify"
                    initialCode
                    onComplete={() => {
                        void client.invalidateQueries({ queryKey: profileKey });
                        void client.invalidateQueries({ queryKey: connectionsQuery.queryKey });
                        dismiss(true);
                    }}
                />
            )}
        </aside>
    );
}
