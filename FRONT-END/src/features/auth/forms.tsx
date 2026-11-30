'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { Failure } from '@/components/feedback';
import { useSite } from '@/components/providers';
import { Challenge } from '@/components/challenge';
import { PasswordInput, validNewPassword } from '@/components/password-input';
import { authOptions } from '@/lib/account-api';
import { profileQuery } from '@/lib/queries';
import { EmailFlow, OAuthResult, ProviderButtons } from './account-flows';
import { UsernameStatus, validUsername, useUsernameAvailability } from './username-availability';
import {
    announceSessionChange,
    apiCode,
    clearBrowserPush,
    errorKey,
    httpStatus,
    register as registerAccount,
    signIn
} from '@/lib/api';

const email = z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'badEmail')
    .pipe(
        z.email({
            error: 'badEmail',
            pattern: /^[!-~]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i
        })
    )
    .refine((address) => {
        const pieces = address.split('@');
        const [local, domain] = pieces;
        return (
            pieces.length === 2 &&
            local.length <= 64 &&
            /^[a-z0-9!#$%&'*+\-/=?^_`{|}~]+(?:\.[a-z0-9!#$%&'*+\-/=?^_`{|}~]+)*$/i.test(local) &&
            domain
                .split('.')
                .every((part) => part.length <= 63 && !part.startsWith('-') && !part.endsWith('-'))
        );
    }, 'badEmail');
const password = z
    .string()
    .min(1, 'required')
    .refine(
        (value) => new TextEncoder().encode(value).length <= 72 && !/[\uD800-\uDFFF]/u.test(value),
        'badPassword'
    );
const registration = z
    .object({
        username: z.string().refine(validUsername, 'badUsername'),
        email,
        password: password.refine(validNewPassword, 'passwordPolicy'),
        confirmPassword: z.string()
    })
    .refine((value) => value.password === value.confirmPassword, {
        path: ['confirmPassword'],
        message: 'passwordMismatch'
    });
const login = z.object({
    identifier: z.string().trim().min(1, 'required').max(254, 'identifierInvalid'),
    password
});
type ErrorMessage =
    'badUsername' | 'badEmail' | 'badPassword' | 'passwordPolicy' | 'required' | 'identifierInvalid';

function useReturnPath(locale: string) {
    const next = useSearchParams().get('next') || '';
    return next.startsWith('/' + locale + '/app/') &&
        /^\/(?:en|ar)\/app\/(?:studio|duo|explore)(?:\?[a-zA-Z0-9%&=_+.-]{0,510})?$/.test(next)
        ? next
        : '';
}

function Shell({ children, signup }: { children: React.ReactNode; signup: boolean }) {
    const t = useTranslations('auth');
    const locale = useLocale();
    const target = useReturnPath(locale);
    const { adminHost } = useSite();
    return (
        <div className="container centered">
            <section className="content-panel auth-panel">
                <span className="line-icon">
                    <LockKeyhole size={22} />
                </span>
                <h1>{t(signup ? 'registerTitle' : 'loginTitle')}</h1>
                <p>{t(signup ? 'registerIntro' : 'loginIntro')}</p>
                {children}
                {!adminHost && (
                    <p className="form-footer">
                        {t(signup ? 'hasAccount' : 'noAccount')}{' '}
                        <Link
                            className="text-link"
                            href={
                                `/${locale}/${signup ? 'login' : 'register'}` +
                                (target ? '?next=' + encodeURIComponent(target) : '')
                            }
                        >
                            {t(signup ? 'login' : 'register')}
                        </Link>
                    </p>
                )}
            </section>
        </div>
    );
}

export function RegisterForm() {
    const t = useTranslations('auth');
    const common = useTranslations('common');
    const security = useTranslations('accountSecurity');
    const { data: options, error: optionsError, refetch: refetchOptions } = useQuery(authOptions);
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const locale = useLocale();
    const [feedback, setFeedback] = useState<string>();
    const [taken, setTaken] = useState<string>();
    const form = useForm<z.input<typeof registration>, unknown, z.output<typeof registration>>({
        resolver: zodResolver(registration),
        defaultValues: { username: '', email: '', password: '', confirmPassword: '' }
    });
    const {
        register,
        handleSubmit,
        control,
        setValue,
        formState: { errors, isSubmitting }
    } = form;
    const [name, address, newPassword, confirmation] = useWatch({
        control,
        name: ['username', 'email', 'password', 'confirmPassword']
    });
    const availability = useUsernameAvailability(name);
    const nameUnavailable = availability?.status === 'unavailable' || taken === name;
    const emailResult = email.safeParse(address);
    const emailValid = emailResult.success;
    const challengeNeeded = Boolean(options?.captchaSiteKey);
    const confirmMatches = confirmation ? confirmation === newPassword : undefined;

    async function submit(values: z.output<typeof registration>) {
        setFeedback(undefined);
        try {
            await registerAccount(values, locale, challenge);
            window.location.replace(`/${locale}/app/inbox`);
        } catch (error) {
            if (apiCode(error) === 'USERNAME_UNAVAILABLE') setTaken(values.username);
            else setFeedback(common(errorKey(error)));
        } finally {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    }
    return (
        <Shell signup>
            <ProviderButtons />
            {optionsError && !options && <Failure error={optionsError} retry={() => void refetchOptions()} />}
            <form className="form-stack" noValidate onSubmit={handleSubmit(submit)}>
                <div className="field">
                    <label htmlFor="username">{t('username')}</label>
                    <input
                        id="username"
                        autoComplete="username"
                        dir="auto"
                        {...register('username')}
                        aria-invalid={
                            Boolean(errors.username) || nameUnavailable || availability?.status === 'invalid'
                        }
                        aria-describedby="signup-username-status"
                    />
                    <UsernameStatus
                        id="signup-username-status"
                        result={
                            taken === name && availability?.status !== 'unavailable'
                                ? { status: 'unavailable' }
                                : (availability ?? (errors.username ? { status: 'invalid' } : undefined))
                        }
                        onChoose={(value) => setValue('username', value, { shouldValidate: true })}
                    />
                </div>
                <div className="field">
                    <label htmlFor="email">{t('email')}</label>
                    <input
                        id="email"
                        type="email"
                        dir="ltr"
                        autoComplete="email"
                        {...register('email', {
                            onBlur: () => {
                                if (emailResult.success) setValue('email', emailResult.data);
                            }
                        })}
                        aria-invalid={Boolean((address || errors.email) && !emailValid)}
                        aria-describedby="signup-email-status"
                    />
                    <small
                        id="signup-email-status"
                        role="status"
                        className={(address || errors.email) && !emailValid ? 'field-error' : undefined}
                    >
                        {(address || errors.email) && !emailValid
                            ? t('badEmail')
                            : options?.email
                              ? security('verificationNote')
                              : t('emailNote')}
                    </small>
                </div>
                <PasswordInput
                    label={t('password')}
                    input={register('password')}
                    mode="new-password"
                    error={errors.password?.message ? t(errors.password.message as ErrorMessage) : undefined}
                    requirements={newPassword}
                />
                <PasswordInput
                    label={t('confirmPassword')}
                    input={register('confirmPassword')}
                    mode="new-password"
                    matches={confirmMatches}
                    error={!confirmation && errors.confirmPassword ? t('required') : undefined}
                />
                {feedback && (
                    <p className="notice error-notice" role="alert">
                        {feedback}
                    </p>
                )}
                <Challenge action="register" attempt={attempt} onToken={setChallenge} />
                <div className="button-row">
                    <button
                        className="button primary"
                        disabled={
                            !options ||
                            isSubmitting ||
                            !validUsername(name) ||
                            !emailValid ||
                            !validNewPassword(newPassword) ||
                            newPassword !== confirmation ||
                            nameUnavailable ||
                            (challengeNeeded && !challenge)
                        }
                    >
                        {isSubmitting ? common('loading') : t('register')}
                    </button>
                </div>
            </form>
        </Shell>
    );
}

export function LoginForm() {
    const t = useTranslations('auth');
    const common = useTranslations('common');
    const security = useTranslations('accountSecurity');
    const query = useSearchParams();
    const oauth = query.get('oauth');
    const flow = query.get('flow');
    const targetEmail = flow === 'otp' || flow === 'reset' ? flow : null;
    const { data: options, refetch: refetchOptions } = useQuery(authOptions);
    const [showChallenge, setShowChallenge] = useState(false);
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const locale = useLocale();
    const { adminHost } = useSite();
    // On the admin host, signing in leads to the console.
    const home = useReturnPath(locale) || '/' + locale + (adminHost ? '' : '/app');
    const [feedback, setFeedback] = useState<string>();
    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting }
    } = useForm<z.input<typeof login>>({
        resolver: zodResolver(login),
        defaultValues: { identifier: '', password: '' }
    });
    const existing = useQuery({ ...profileQuery, enabled: !oauth && !targetEmail && !query.has('reset') });
    useEffect(() => {
        if (existing.data && !oauth && !targetEmail && !query.has('reset')) window.location.replace(home);
    }, [existing.data, home, oauth, query, targetEmail]);
    async function submit({ identifier, password }: z.output<typeof login>) {
        setFeedback(undefined);
        try {
            await signIn({ identifier, password }, locale, challenge);
            window.location.replace(home);
        } catch (error) {
            if (apiCode(error) === 'challenge') {
                setShowChallenge(true);
                void refetchOptions();
                setFeedback(security('challenge'));
            } else setFeedback(httpStatus(error) === 401 ? t('invalid') : common(errorKey(error)));
        } finally {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    }
    if (oauth)
        return (
            <Shell signup={false}>
                <OAuthResult status={oauth} />
            </Shell>
        );
    if (targetEmail && options?.email)
        return (
            <Shell signup={false}>
                <h2>{security(targetEmail === 'reset' ? 'forgot' : 'otpLogin')}</h2>
                <EmailFlow
                    purpose={targetEmail}
                    onComplete={() => {
                        if (targetEmail === 'otp')
                            void clearBrowserPush().finally(() => {
                                announceSessionChange();
                                window.location.replace(home);
                            });
                        else {
                            announceSessionChange('signed-out');
                            window.location.replace('/' + locale + '/login?reset=done');
                        }
                    }}
                />
                <Link className="text-link" href={'/' + locale + '/login'}>
                    {security('backToLogin')}
                </Link>
            </Shell>
        );
    return (
        <Shell signup={false}>
            {query.get('reset') === 'done' && <p role="status">{security('resetDone')}</p>}
            <form className="form-stack" noValidate onSubmit={handleSubmit(submit)}>
                <div className="field">
                    <label htmlFor="identifier">{t('identifier')}</label>
                    <input
                        id="identifier"
                        autoComplete="username"
                        dir="auto"
                        {...register('identifier')}
                        aria-invalid={Boolean(errors.identifier)}
                        aria-describedby={errors.identifier ? 'identifier-error' : undefined}
                    />
                    {errors.identifier && (
                        <small className="field-error" id="identifier-error">
                            {t(errors.identifier.message as ErrorMessage)}
                        </small>
                    )}
                </div>
                <PasswordInput
                    label={t('password')}
                    input={register('password')}
                    mode="current-password"
                    error={errors.password?.message ? t(errors.password.message as ErrorMessage) : undefined}
                />
                {feedback && (
                    <p className="notice error-notice" role="alert">
                        {feedback}
                    </p>
                )}
                {showChallenge && options?.captchaSiteKey && (
                    <Challenge action="login" attempt={attempt} onToken={setChallenge} />
                )}
                <button
                    className="button primary"
                    disabled={isSubmitting || Boolean(showChallenge && options?.captchaSiteKey && !challenge)}
                >
                    {isSubmitting ? common('loading') : t('login')}
                </button>
            </form>
            {options?.email && (
                <div className="button-row">
                    <Link className="text-link" href={'/' + locale + '/login?flow=reset'}>
                        {security('forgot')}
                    </Link>
                    <Link className="text-link" href={'/' + locale + '/login?flow=otp'}>
                        {security('otpLogin')}
                    </Link>
                </div>
            )}
            {!adminHost && <ProviderButtons />}
        </Shell>
    );
}
