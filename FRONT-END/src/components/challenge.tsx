'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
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
    onToken,
    appearance = 'always'
}: {
    action: string;
    attempt: number;
    onToken: (token?: string) => void;
    /** `interaction-only` keeps the widget hidden unless Cloudflare needs the visitor to interact. */
    appearance?: 'always' | 'interaction-only';
}) {
    const { data } = useQuery(authOptions);
    const locale = useLocale();
    const t = useTranslations('accountSecurity');
    const [failed, setFailed] = useState(false);
    const [retry, setRetry] = useState(0);
    const [scriptRetry, setScriptRetry] = useState(0);
    const [ready, setReady] = useState(false);
    const [interactive, setInteractive] = useState(false);
    const widget = useRef<HTMLDivElement>(null);
    const key = data?.captchaSiteKey;
    useEffect(() => {
        const api = ready && window.turnstile;
        if (!api || !widget.current || !key) return;
        const id = api.render(widget.current, {
            sitekey: key,
            action,
            language: locale,
            // Measured on the parent, since a hidden widget is out of the layout.
            size: (widget.current.parentElement?.clientWidth ?? 0) < 300 ? 'compact' : 'flexible',
            theme: 'auto',
            appearance,
            'before-interactive-callback': () => setInteractive(true),
            'after-interactive-callback': () => setInteractive(false),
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
    }, [action, appearance, attempt, key, locale, onToken, ready, retry]);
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
            {/* A hidden widget stays out of the layout so it leaves no gap. */}
            <div
                className="verification-widget"
                data-hidden={appearance === 'interaction-only' && !interactive}
                ref={widget}
            />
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

/**
 * The bot check for anonymous sends. The widget stays invisible unless an interaction is needed,
 * and a send started before the token is ready waits for it, then goes out once.
 */
export function useChallenge(action?: string) {
    const { data } = useQuery({ ...authOptions, enabled: Boolean(action) });
    const required = Boolean(action && data?.captchaSiteKey);
    const [token, setToken] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const queued = useRef<(token: string) => void>(undefined);
    const [checking, setChecking] = useState(false);
    // Stable, because a new callback would render a new widget.
    // A failed check drops the waiting send, so the visitor can retry and press send again.
    const receive = useCallback((value?: string) => {
        setToken(value);
        const send = queued.current;
        queued.current = undefined;
        setChecking(false);
        if (value && send) send(value);
    }, []);
    return {
        widget: action ? (
            <Challenge action={action} attempt={attempt} onToken={receive} appearance="interaction-only" />
        ) : null,
        /** A send is waiting for the check to finish. */
        checking,
        run(send: (token?: string) => void) {
            if (!required || token) return send(token);
            queued.current = send;
            setChecking(true);
        },
        /** Tokens are single use: start a new check after each attempt. */
        reset() {
            setToken(undefined);
            setAttempt((value) => value + 1);
        }
    };
}
