'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useQuery } from '@tanstack/react-query';
import { Challenge } from '@/components/challenge';
import { authOptions } from '@/lib/account-api';
import { EmailFlow, OAuthResult, ProviderButtons } from './account-flows';
import { clearBrowserPush, errorKey, httpStatus, register as registerAccount, signIn } from '@/lib/api';

const encoder = new TextEncoder();
const username = z
    .string()
    .trim()
    .refine(
        (name) => name.length >= 3 && Array.from(name).length <= 64 && !/[\u0000\uD800-\uDFFF]/u.test(name),
        { message: 'badUsername' }
    );
const email = z
    .string()
    .trim()
    .toLowerCase()
    .max(254, 'badEmail')
    .pipe(z.email({ error: 'badEmail' }));
const password = z
    .string()
    .min(1, 'required')
    .refine((value) => encoder.encode(value).length <= 72 && !/[\uD800-\uDFFF]/u.test(value), {
        message: 'badPassword'
    });
const registration = z.object({
    username,
    email,
    password: password.refine((value) => Array.from(value).length >= 12 && Boolean(value.trim()), {
        message: 'badPassword'
    })
});
const login = z
    .object({
        kind: z.enum(['username', 'email']),
        identifier: z.string().trim().min(1, 'required'),
        password
    })
    .superRefine(({ kind, identifier }, ctx) => {
        if (!(kind === 'email' ? email : username).safeParse(identifier).success) {
            ctx.addIssue({
                code: 'custom',
                path: ['identifier'],
                message: kind === 'email' ? 'badEmail' : 'badUsername'
            });
        }
    });
type ErrorMessage = 'badUsername' | 'badEmail' | 'badPassword' | 'required';

function Password({
    input,
    mistake,
    mode
}: {
    input: React.InputHTMLAttributes<HTMLInputElement>;
    mistake?: string;
    mode: 'current-password' | 'new-password';
}) {
    const t = useTranslations('auth');
    const [visible, setVisible] = useState(false);
    return (
        <div className="field">
            <label htmlFor="password">{t('password')}</label>
            <div className="password-wrap">
                <input
                    {...input}
                    id="password"
                    dir="auto"
                    type={visible ? 'text' : 'password'}
                    autoComplete={mode}
                    aria-invalid={Boolean(mistake)}
                    aria-describedby={
                        mistake ? 'password-error' : mode === 'new-password' ? 'password-hint' : undefined
                    }
                />
                <button
                    type="button"
                    className="icon-button"
                    onClick={() => setVisible(!visible)}
                    aria-label={visible ? t('hide') : t('show')}
                >
                    {visible ? <EyeOff size={19} /> : <Eye size={19} />}
                </button>
            </div>
            {mistake ? (
                <small id="password-error" className="field-error">
                    {t(mistake as ErrorMessage)}
                </small>
            ) : (
                mode === 'new-password' && <small id="password-hint">{t('passwordHint')}</small>
            )}
        </div>
    );
}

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
    return (
        <div className="container centered">
            <section className="content-panel auth-panel">
                <span className="line-icon">
                    <LockKeyhole size={22} />
                </span>
                <h1>{t(signup ? 'registerTitle' : 'loginTitle')}</h1>
                <p>{t(signup ? 'registerIntro' : 'loginIntro')}</p>
                {children}
                <p className="form-footer">
                    {t(signup ? 'hasAccount' : 'noAccount')}{' '}
                    <Link
                        href={
                            `/${locale}/${signup ? 'login' : 'register'}` +
                            (target ? '?next=' + encodeURIComponent(target) : '')
                        }
                    >
                        {t(signup ? 'login' : 'register')}
                    </Link>
                </p>
            </section>
        </div>
    );
}

export function RegisterForm() {
    const t = useTranslations('auth');
    const common = useTranslations('common');
    const security = useTranslations('accountSecurity');
    const { data: options } = useQuery(authOptions);
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const locale = useLocale();
    const target = useReturnPath(locale);
    const [feedback, setFeedback] = useState<string>();
    const [received, setReceived] = useState(false);
    const {
        register,
        handleSubmit,
        reset,
        formState: { errors, isSubmitting }
    } = useForm<z.input<typeof registration>>({
        resolver: zodResolver(registration)
    });
    async function submit(values: z.output<typeof registration>) {
        setFeedback(undefined);
        try {
            await registerAccount(values, locale, challenge);
            reset();
            setReceived(true);
        } catch (error) {
            setFeedback(common(errorKey(error)));
        } finally {
            setChallenge(undefined);
            setAttempt((n) => n + 1);
        }
    }
    return (
        <Shell signup>
            {received ? (
                <div className="notice" role="status">
                    <p>{t('registered')}</p>
                    <Link
                        className="button primary"
                        href={`/${locale}/login` + (target ? '?next=' + encodeURIComponent(target) : '')}
                    >
                        {t('login')}
                    </Link>
                </div>
            ) : (
                <form className="form-stack" noValidate onSubmit={handleSubmit(submit)}>
                    <div className="field">
                        <label htmlFor="username">{t('username')}</label>
                        <input
                            id="username"
                            autoComplete="username"
                            dir="auto"
                            {...register('username')}
                            aria-invalid={Boolean(errors.username)}
                            aria-describedby={errors.username ? 'username-error' : undefined}
                        />
                        {errors.username && (
                            <small className="field-error" id="username-error">
                                {t(errors.username.message as ErrorMessage)}
                            </small>
                        )}
                    </div>
                    <div className="field">
                        <label htmlFor="email">{t('email')}</label>
                        <input
                            id="email"
                            type="email"
                            dir="ltr"
                            autoComplete="email"
                            {...register('email')}
                            aria-invalid={Boolean(errors.email)}
                            aria-describedby={errors.email ? 'email-error' : 'email-note'}
                        />
                        {errors.email ? (
                            <small className="field-error" id="email-error">
                                {t(errors.email.message as ErrorMessage)}
                            </small>
                        ) : (
                            <small id="email-note">
                                {options?.email ? security('verificationNote') : t('emailNote')}
                            </small>
                        )}
                    </div>
                    <Password
                        input={register('password')}
                        mistake={errors.password?.message}
                        mode="new-password"
                    />
                    {feedback && (
                        <p className="notice error-notice" role="alert">
                            {feedback}
                        </p>
                    )}
                    <Challenge action="register" attempt={attempt} onToken={setChallenge} />
                    <button
                        className="button primary"
                        disabled={isSubmitting || Boolean(options?.captchaSiteKey && !challenge)}
                    >
                        {isSubmitting ? common('loading') : t('register')}
                    </button>
                </form>
            )}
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
    const { data: options } = useQuery(authOptions);
    const [showChallenge, setShowChallenge] = useState(false);
    const [challenge, setChallenge] = useState<string>();
    const [attempt, setAttempt] = useState(0);
    const locale = useLocale();
    const target = useReturnPath(locale);
    const [feedback, setFeedback] = useState<string>();
    const {
        register,
        handleSubmit,
        formState: { errors, isSubmitting }
    } = useForm<z.input<typeof login>>({
        resolver: zodResolver(login),
        defaultValues: { kind: 'username', identifier: '', password: '' }
    });
    async function submit({ kind, identifier, password }: z.output<typeof login>) {
        setFeedback(undefined);
        try {
            await signIn(
                kind === 'email'
                    ? { email: identifier.toLowerCase(), password }
                    : { username: identifier, password },
                locale,
                challenge
            );
            window.location.replace(target || `/${locale}/app`);
        } catch (error) {
            if (httpStatus(error) === 403 && options?.captchaSiteKey) {
                setShowChallenge(true);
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
                            void clearBrowserPush().finally(() =>
                                window.location.replace(target || '/' + locale + '/app')
                            );
                        else window.location.replace('/' + locale + '/login?reset=done');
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
                    <label htmlFor="login-kind">{t('identifier')}</label>
                    <select id="login-kind" {...register('kind')}>
                        <option value="username">{t('username')}</option>
                        <option value="email">{t('email')}</option>
                    </select>
                    <input
                        id="identifier"
                        aria-label={t('identifier')}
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
                <Password
                    input={register('password')}
                    mistake={errors.password?.message}
                    mode="current-password"
                />
                {feedback && (
                    <p className="notice error-notice" role="alert">
                        {feedback}
                    </p>
                )}
                {showChallenge && <Challenge action="login" attempt={attempt} onToken={setChallenge} />}
                <button className="button primary" disabled={isSubmitting || (showChallenge && !challenge)}>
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
            <ProviderButtons />
        </Shell>
    );
}
