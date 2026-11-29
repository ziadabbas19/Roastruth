'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { PasswordInput, validNewPassword } from '@/components/password-input';
import { UsernameStatus, validUsername, useUsernameAvailability } from './username-availability';
import { useCodeCooldown } from './cooldown';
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
import { announceSessionChange, apiCode, productApi, clearBrowserPush, httpStatus } from '@/lib/api';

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

export function EmailFlow({
    purpose,
    onComplete,
    initialCode = false
}: {
    purpose: EmailPurpose;
    onComplete: () => void;
    initialCode?: boolean;
}) {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    const { data } = useQuery(authOptions);
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [password, setPassword] = useState('');
    const [confirmation, confirmPassword] = useState('');
    const passwordLabels = useTranslations('auth');
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const [sent, setSent] = useState(initialCode);
    const cooldown = useCodeCooldown();
    const publicFlow = purpose === 'otp' || purpose === 'reset';
    const needsEmail = publicFlow || purpose === 'change';
    const send = useMutation({
        mutationFn: () => requestCode(purpose, { locale, ...(needsEmail ? { email } : {}) }, challenge),
        onSuccess: () => {
            setSent(true);
            cooldown.start();
        },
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
                ...(purpose === 'reset' ? { password, confirmPassword: confirmation } : {})
            }),
        onSuccess: onComplete
    });
    return (
        <div className="form-stack">
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!cooldown.seconds && !send.isPending) send.mutate();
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
                    disabled={
                        send.isPending || cooldown.seconds > 0 || Boolean(data?.captchaSiteKey && !challenge)
                    }
                >
                    {cooldown.seconds
                        ? t('cooldown', { seconds: cooldown.seconds })
                        : t(purpose === 'verify' ? 'resendVerification' : sent ? 'resend' : 'sendCode')}
                </button>
                {send.isError && <Failure error={send.error} />}
            </form>
            {sent && (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        if (
                            !complete.isPending &&
                            (purpose !== 'reset' || (validNewPassword(password) && password === confirmation))
                        )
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
                        <>
                            <PasswordInput
                                label={t('newPassword')}
                                mode="new-password"
                                requirements={password}
                                input={{
                                    required: true,
                                    name: 'password',
                                    value: password,
                                    onChange: (event) => setPassword(event.target.value)
                                }}
                            />
                            <PasswordInput
                                label={passwordLabels('confirmPassword')}
                                mode="new-password"
                                matches={confirmation ? confirmation === password : undefined}
                                input={{
                                    required: true,
                                    name: 'confirmPassword',
                                    value: confirmation,
                                    onChange: (event) => confirmPassword(event.target.value)
                                }}
                            />
                        </>
                    )}
                    {complete.isError &&
                        (apiCode(complete.error) === 'EMAIL_UNAVAILABLE' ? (
                            <p className="notice error-notice" role="alert">
                                {t('emailAlreadyUsed')}
                            </p>
                        ) : httpStatus(complete.error) === 400 ? (
                            <p className="notice error-notice" role="alert">
                                {t('invalidCode')}
                            </p>
                        ) : (
                            <Failure error={complete.error} />
                        ))}
                    <button
                        className="button primary"
                        disabled={
                            complete.isPending ||
                            (purpose === 'reset' &&
                                (!validNewPassword(password) || password !== confirmation))
                        }
                    >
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
    const availability = useUsernameAvailability(username);
    const cooldown = useCodeCooldown();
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
        onSuccess: () => {
            setSent(true);
            cooldown.start();
        },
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
            announceSessionChange();
            window.location.replace('/' + locale + '/app/inbox');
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
                        disabled={
                            send.isPending ||
                            cooldown.seconds > 0 ||
                            Boolean(options?.captchaSiteKey && !challenge)
                        }
                    >
                        {cooldown.seconds
                            ? t('cooldown', { seconds: cooldown.seconds })
                            : t(sent ? 'resend' : 'sendCode')}
                    </button>
                    {send.isError && <Failure error={send.error} />}
                </form>
            )}
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (
                        !finish.isPending &&
                        availability?.status !== 'unavailable' &&
                        validUsername(username)
                    )
                        finish.mutate();
                }}
            >
                <label className="field">
                    {t('username')}
                    <input
                        autoComplete="username"
                        minLength={3}
                        aria-describedby="oauth-username-status"
                        aria-invalid={
                            availability?.status === 'unavailable' || availability?.status === 'invalid'
                        }
                        required
                        dir="auto"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                    />
                </label>
                <UsernameStatus id="oauth-username-status" result={availability} onChoose={setUsername} />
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
                    disabled={
                        finish.isPending ||
                        availability?.status === 'unavailable' ||
                        !validUsername(username) ||
                        Boolean(pending.data?.needsEmail && !sent)
                    }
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
            void clearBrowserPush().finally(() => {
                announceSessionChange();
                window.location.replace('/' + locale + '/app/inbox');
            });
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
