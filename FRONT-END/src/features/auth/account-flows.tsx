'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { Challenge } from '@/components/challenge';
import { SocialIcon } from '@/components/social-icon';
import {
    authOptions,
    challengeHeader,
    completeCode,
    requestCode,
    startOAuth,
    type EmailPurpose,
    type Provider
} from '@/lib/account-api';
import { productApi, clearBrowserPush } from '@/lib/api';

export const providerName = { google: 'Google', x: 'X' } as const;
export function ProviderIcon({ provider }: { provider: Provider }) {
    if (provider === 'x') return <SocialIcon field="xUrl" />;
    return (
        // eslint-disable-next-line @next/next/no-img-element
        <img src="/brands/google.svg" width={19} height={19} alt="" />
    );
}

export function ProviderButtons() {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    const { data } = useQuery(authOptions);
    const action = useMutation({ mutationFn: (provider: Provider) => startOAuth(provider, locale) });
    if (!data?.providers.length) return null;
    return (
        <div className="account-providers">
            {data.providers.map((provider) => (
                <button
                    key={provider}
                    className="button secondary"
                    type="button"
                    disabled={action.isPending}
                    onClick={() => action.mutate(provider)}
                >
                    <ProviderIcon provider={provider} />{' '}
                    {t('continueProvider', { provider: providerName[provider] })}
                </button>
            ))}
            {action.isError && <Failure error={action.error} />}
        </div>
    );
}

export function EmailFlow({ purpose, onComplete }: { purpose: EmailPurpose; onComplete: () => void }) {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    const { data } = useQuery(authOptions);
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const [sent, setSent] = useState(false);
    const publicFlow = purpose === 'otp' || purpose === 'reset';
    const needsEmail = publicFlow || purpose === 'change';
    const send = useMutation({
        mutationFn: () => requestCode(purpose, { locale, ...(needsEmail ? { email } : {}) }, challenge),
        onSuccess: () => setSent(true),
        onSettled: () => {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    });
    const complete = useMutation({
        mutationFn: () =>
            completeCode(purpose, {
                locale,
                code,
                ...(publicFlow ? { email } : {}),
                ...(purpose === 'reset' ? { password } : {})
            }),
        onSuccess: onComplete
    });
    return (
        <div className="form-stack">
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    send.mutate();
                }}
            >
                {needsEmail && (
                    <label className="field">
                        {t('email')}
                        <input
                            type="email"
                            autoComplete="email"
                            required
                            dir="ltr"
                            value={email}
                            onChange={(event) => {
                                setEmail(event.target.value);
                                setSent(false);
                                setCode('');
                            }}
                        />
                    </label>
                )}
                <Challenge action={purpose} attempt={attempt} onToken={setChallenge} />
                <button
                    className="button secondary"
                    disabled={send.isPending || Boolean(data?.captchaSiteKey && !challenge)}
                >
                    {t(sent ? 'resend' : 'sendCode')}
                </button>
                {send.isError && <Failure error={send.error} />}
            </form>
            {sent && (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        complete.mutate();
                    }}
                >
                    <p role="status" className="fine-print">
                        {t('checkEmail')}
                    </p>
                    <label className="field">
                        {t('code')}
                        <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            dir="ltr"
                            pattern="[0-9]{8}"
                            required
                            value={code}
                            onChange={(event) => setCode(event.target.value)}
                        />
                    </label>
                    {purpose === 'reset' && (
                        <label className="field">
                            {t('newPassword')}
                            <input
                                type="password"
                                autoComplete="new-password"
                                required
                                minLength={12}
                                value={password}
                                onChange={(event) => setPassword(event.target.value)}
                            />
                        </label>
                    )}
                    {complete.isError && (
                        <p className="notice error-notice" role="alert">
                            {t('invalidCode')}
                        </p>
                    )}
                    <button className="button primary" disabled={complete.isPending}>
                        {t('confirmCode')}
                    </button>
                </form>
            )}
        </div>
    );
}

export function OAuthOnboarding() {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    const { data: options } = useQuery(authOptions);
    const pending = useQuery({
        queryKey: ['oauth-signup'],
        queryFn: async () =>
            (await productApi.get<{ provider: Provider; needsEmail: boolean }>('/auth/onboarding')).data,
        retry: false
    });
    const [username, setUsername] = useState('');
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [sent, setSent] = useState(false);
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const send = useMutation({
        mutationFn: () =>
            productApi.post(
                '/auth/onboarding/email',
                { email, locale },
                { headers: challengeHeader(challenge) }
            ),
        onSuccess: () => setSent(true),
        onSettled: () => {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    });
    const finish = useMutation({
        mutationFn: () =>
            productApi.post('/auth/onboarding/complete', {
                username,
                locale,
                ...(pending.data?.needsEmail ? { code } : {})
            }),
        onSuccess: async () => {
            await clearBrowserPush();
            window.location.replace('/' + locale + '/app');
        }
    });
    if (pending.isPending) return <Loading />;
    if (pending.isError) return <p role="alert">{t('oauthError')}</p>;
    if (pending.data?.needsEmail && !options?.email) return <p>{t('emailUnavailable')}</p>;
    return (
        <div className="form-stack">
            <h2>{t('onboarding')}</h2>
            {pending.data?.needsEmail && (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        send.mutate();
                    }}
                >
                    <label className="field">
                        {t('email')}
                        <input
                            type="email"
                            required
                            value={email}
                            dir="ltr"
                            onChange={(event) => {
                                setEmail(event.target.value);
                                setSent(false);
                            }}
                        />
                    </label>
                    <Challenge action="onboarding" attempt={attempt} onToken={setChallenge} />
                    <button
                        type="submit"
                        className="button secondary"
                        disabled={send.isPending || Boolean(options?.captchaSiteKey && !challenge)}
                    >
                        {t(sent ? 'resend' : 'sendCode')}
                    </button>
                    {send.isError && <Failure error={send.error} />}
                </form>
            )}
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    finish.mutate();
                }}
            >
                <label className="field">
                    {t('username')}
                    <input
                        autoComplete="username"
                        minLength={3}
                        maxLength={64}
                        required
                        dir="auto"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                    />
                </label>
                {pending.data?.needsEmail && sent && (
                    <label className="field">
                        {t('code')}
                        <input
                            autoComplete="one-time-code"
                            inputMode="numeric"
                            required
                            dir="ltr"
                            pattern="[0-9]{8}"
                            value={code}
                            onChange={(event) => setCode(event.target.value)}
                        />
                    </label>
                )}
                <button
                    className="button primary"
                    disabled={finish.isPending || Boolean(pending.data?.needsEmail && !sent)}
                >
                    {t('finish')}
                </button>
                {finish.isError && <Failure error={finish.error} />}
            </form>
        </div>
    );
}

export function OAuthResult({ status }: { status: string }) {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    useEffect(() => {
        if (status === 'success')
            void clearBrowserPush().finally(() => window.location.replace('/' + locale + '/app'));
        if (status === 'linked') window.location.replace('/' + locale + '/app/settings#connected-accounts');
    }, [locale, status]);
    if (status === 'success' || status === 'linked') return <Loading />;
    if (status === 'onboarding') return <OAuthOnboarding />;
    return (
        <div className="form-stack">
            <p role="alert">{t(status === 'conflict' ? 'oauthConflict' : 'oauthError')}</p>
            <Link className="text-link" href={'/' + locale + '/login'}>
                {t('backToLogin')}
            </Link>
        </div>
    );
}
