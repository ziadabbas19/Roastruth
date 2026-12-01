'use client';

import { useState } from 'react';
import Link from 'next/link';
import { MailCheck, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocale, useTranslations } from 'next-intl';
import { EmailFlow } from './account-flows';
import { authOptions, connectionsQuery } from '@/lib/account-api';
import { profileKey } from '@/lib/queries';

/** Asks for email verification with one action: the code flow here, or account settings when email is off. */
export function VerificationBanner() {
    const t = useTranslations('accountSecurity');
    const common = useTranslations('common');
    const locale = useLocale();
    const options = useQuery(authOptions);
    const client = useQueryClient();
    const [dismissed, dismiss] = useState(false);
    const [expanded, expand] = useState(false);
    if (dismissed) return null;
    return (
        <aside className="verification-banner" aria-labelledby="verification-title">
            <MailCheck size={22} aria-hidden="true" />
            <div>
                <strong id="verification-title">{t('verificationBanner')}</strong>
                {options.data?.email ? (
                    <button
                        type="button"
                        className="button secondary small"
                        aria-expanded={expanded}
                        onClick={() => expand(!expanded)}
                    >
                        {t('verify')}
                    </button>
                ) : (
                    <Link
                        className="button secondary small"
                        href={`/${locale}/app/settings#connected-accounts`}
                    >
                        {t('verify')}
                    </Link>
                )}
            </div>
            <button
                type="button"
                className="icon-button"
                aria-label={common('dismiss')}
                onClick={() => dismiss(true)}
            >
                <X size={18} />
            </button>
            {expanded && options.data?.email && (
                <div className="verification-flow">
                    <EmailFlow
                        purpose="verify"
                        initialCode
                        onComplete={() => {
                            void client.invalidateQueries({ queryKey: profileKey });
                            void client.invalidateQueries({ queryKey: connectionsQuery.queryKey });
                            dismiss(true);
                        }}
                    />
                </div>
            )}
        </aside>
    );
}
