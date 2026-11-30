'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Check, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useSite } from '@/components/providers';

/**
 * Confirmation after an anonymous send. Signed-out visitors also get a dismissible invitation to
 * make their own link. The sign-up link carries nothing about the message or the sender, so a new
 * account is never tied to what this browser sent.
 */
export function SentState({
    title,
    body,
    again,
    onAgain
}: {
    title: string;
    body: string;
    again: string;
    onAgain: () => void;
}) {
    const t = useTranslations('sent');
    const common = useTranslations('common');
    const locale = useLocale();
    const { signedIn } = useSite();
    const [invite, setInvite] = useState(!signedIn);
    return (
        <div className="sent-state">
            <div role="status" className="sent-confirmation">
                <Check size={22} aria-hidden="true" />
                <div>
                    <strong>{title}</strong>
                    <p>{body}</p>
                </div>
            </div>
            {invite && (
                <aside className="sent-invite" aria-labelledby="sent-invite-title">
                    <button
                        type="button"
                        className="icon-button"
                        aria-label={common('dismiss')}
                        onClick={() => setInvite(false)}
                    >
                        <X size={18} />
                    </button>
                    <strong id="sent-invite-title">{t('inviteTitle')}</strong>
                    <p>{t('inviteBody')}</p>
                    <Link className="button primary" href={`/${locale}/register`} prefetch={false}>
                        {t('inviteAction')}
                    </Link>
                </aside>
            )}
            <button type="button" className="button secondary" onClick={onAgain}>
                {again}
            </button>
        </div>
    );
}
