'use client';

import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import Script from 'next/script';
import { authOptions } from '@/lib/account-api';
import { useLocale, useTranslations } from 'next-intl';

declare global {
    interface Window {
        turnstile?: {
            render(element: HTMLElement, settings: Record<string, unknown>): string;
            remove(id: string): void;
            reset(id: string): void;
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
    const t = useTranslations('accountSecurity');
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [scriptRetry, setScriptRetry] = useState(0);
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
            size: widget.current.clientWidth < 300 ? 'compact' : 'flexible',
            theme: 'auto',
            callback: (token: string) => {
                setFailed(false);
                onToken(token);
            },
            'expired-callback': () => {
                onToken(undefined);
                setFailed(true);
            },
            'error-callback': () => {
                onToken(undefined);
                setFailed(true);
            }
        });
        return () => api.remove(id);
    }, [action, attempt, key, locale, onToken, ready, retry]);
    if (!key) return null;
    return (
        <>
            <Script
                key={scriptRetry}
                src={`https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&retry=${scriptRetry}`}
                strategy="afterInteractive"
                onReady={() => setReady(true)}
                onError={() => setFailed(true)}
            />
            <div className="verification-widget" ref={widget} />
            {failed && (
                <div className="form-stack" role="alert">
                    <span>{t('challengeUnavailable')}</span>
                    <button
                        type="button"
                        className="button secondary small"
                        onClick={() => {
                            setFailed(false);
                            onToken(undefined);
                            if (window.turnstile) setRetry((value) => value + 1);
                            else setScriptRetry((value) => value + 1);
                        }}
                    >
                        {t('challengeRetry')}
                    </button>
                </div>
            )}
        </>
    );
}
