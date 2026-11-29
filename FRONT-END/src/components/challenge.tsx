'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Script from 'next/script';
import { authOptions } from '@/lib/account-api';
import { useLocale } from 'next-intl';

declare global {
    interface Window {
        turnstile?: {
            render(element: HTMLElement, settings: Record<string, unknown>): string;
            remove(id: string): void;
        };
    }
}

export function Challenge({
    action,
    attempt,
    onToken
}: {
    action: string;
    attempt: number;
    onToken: (token?: string) => void;
}) {
    const { data } = useQuery(authOptions);
    const locale = useLocale();
    const [ready, setReady] = useState(false);
    const widget = useRef<HTMLDivElement>(null);
    const key = data?.captchaSiteKey;
    useEffect(() => {
        const api = ready && window.turnstile;
        if (!api || !widget.current || !key) return;
        const id = api.render(widget.current, {
            sitekey: key,
            action,
            language: locale,
            size: 'flexible',
            theme: 'auto',
            callback: onToken,
            'expired-callback': () => onToken(undefined),
            'error-callback': () => onToken(undefined)
        });
        return () => api.remove(id);
    }, [action, attempt, key, locale, onToken, ready]);
    if (!key) return null;
    return (
        <>
            <Script
                src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
                strategy="afterInteractive"
                onReady={() => setReady(true)}
            />
            <div className="verification-widget" ref={widget} />
        </>
    );
}
