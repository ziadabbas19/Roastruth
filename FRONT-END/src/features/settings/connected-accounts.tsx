'use client';

import { SettingsGroup } from '@/features/settings/group';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LockKeyhole, Mail } from 'lucide-react';
import { PasswordInput, validNewPassword } from '@/components/password-input';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { EmailFlow, providerName, ProviderIcon } from '@/features/auth/account-flows';
import {
    authOptions,
    connectionsQuery,
    startOAuth,
    type EmailPurpose,
    type Provider
} from '@/lib/account-api';
import { announceSessionChange, productApi } from '@/lib/api';
import { profileKey } from '@/lib/queries';

export function ConnectedAccounts() {
    const t = useTranslations('accountSecurity');
    const locale = useLocale();
    const auth = useTranslations('auth');
    const client = useQueryClient();
    const methods = useQuery(connectionsQuery);
    const options = useQuery(authOptions);
    const [mode, setMode] = useState<EmailPurpose | 'password' | 'recent'>();
    const [password, setPassword] = useState('');
    const [confirmation, confirmPassword] = useState('');
    const [target, setTarget] = useState<{ provider: Provider; link: boolean }>();
    const [status, setStatus] = useState(false);
    function refresh() {
        setMode(undefined);
        setStatus(true);
        setPassword('');
        confirmPassword('');
        void client.invalidateQueries({ queryKey: connectionsQuery.queryKey });
        void client.invalidateQueries({ queryKey: profileKey });
    }
    const credentials = useMutation({
        mutationFn: async () => {
            if (mode === 'recent') await productApi.post('/auth/reauthenticate', { password });
            else {
                await productApi.post('/auth/password', { password, confirmPassword: confirmation, locale });
                announceSessionChange();
            }
        },
        onSuccess: refresh
    });
    const providerAction = useMutation({
        mutationFn: async (choice: NonNullable<typeof target>) => {
            if (choice.link) await startOAuth(choice.provider, locale, true);
            else await productApi.delete('/auth/connections/' + choice.provider, { data: { locale } });
        },
        onSuccess: (_, choice) => {
            if (!choice.link) {
                setTarget(undefined);
                refresh();
            }
        }
    });
    const data = methods.data;
    return (
        <SettingsGroup id="connected-accounts" title={t('connected')}>
            {methods.isPending && <Loading />}
            {methods.isError && <Failure error={methods.error} />}
            {data && (
                <>
                    <div className="connected-method">
                        <Mail size={19} aria-hidden="true" />
                        <div>
                            <strong>{t('email')}</strong>
                            <div dir="ltr">{data.email}</div>
                            <span className="fine-print">{t(data.verified ? 'verified' : 'unverified')}</span>
                        </div>
                        {options.data?.email && !data.verified && (
                            <button
                                className="button secondary small"
                                type="button"
                                onClick={() => setMode('verify')}
                            >
                                {t('verify')}
                            </button>
                        )}
                        {options.data?.email && data.recent && (
                            <button
                                className="button secondary small"
                                type="button"
                                onClick={() => setMode('change')}
                            >
                                {t('changeEmail')}
                            </button>
                        )}
                    </div>
                    <div className="connected-method">
                        <LockKeyhole size={19} aria-hidden="true" />
                        <div>
                            <strong>{t('password')}</strong>
                            <p className="fine-print">
                                {t(data.password ? 'passwordSet' : 'passwordAbsent')}
                            </p>
                        </div>
                        {data.verified && data.recent && (
                            <button
                                className="button secondary small"
                                type="button"
                                onClick={() => setMode('password')}
                            >
                                {t(data.password ? 'changePassword' : 'setPassword')}
                            </button>
                        )}
                    </div>
                    <p className="fine-print">
                        {t(data.verified && options.data?.email ? 'otpEnabled' : 'otpDisabled')}
                    </p>
                    {(['google', 'x'] as const)
                        .filter(
                            (provider) =>
                                options.data?.providers.includes(provider) ||
                                data.providers.some((item) => item.provider === provider)
                        )
                        .map((provider) => {
                            const linked = data.providers.some((item) => item.provider === provider);
                            return (
                                <div className="connected-method" key={provider}>
                                    <ProviderIcon provider={provider} />
                                    <div>
                                        <strong>{providerName[provider]}</strong>
                                        <p className="fine-print">{t(linked ? 'linked' : 'unlinked')}</p>
                                    </div>
                                    <button
                                        className="button secondary small"
                                        type="button"
                                        disabled={!data.recent || (!linked && !data.verified)}
                                        onClick={() => {
                                            providerAction.reset();
                                            setTarget({ provider, link: !linked });
                                        }}
                                    >
                                        {t(linked ? 'disconnect' : 'connect')}
                                    </button>
                                </div>
                            );
                        })}
                    {!data.recent && (
                        <>
                            <p className="fine-print">{t('recentHelp')}</p>
                            <div className="button-row">
                                {data.password && (
                                    <button
                                        className="button secondary"
                                        type="button"
                                        onClick={() => setMode('recent')}
                                    >
                                        {t('confirmPassword')}
                                    </button>
                                )}
                                {data.verified && options.data?.email && (
                                    <button
                                        className="button secondary"
                                        type="button"
                                        onClick={() => setMode('reauth')}
                                    >
                                        {t('confirmEmail')}
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                    {mode &&
                        (mode === 'recent' || mode === 'password' ? (
                            <form
                                className="form-stack"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    if (
                                        !credentials.isPending &&
                                        (mode === 'recent' ||
                                            (validNewPassword(password) && confirmation === password))
                                    )
                                        credentials.mutate();
                                }}
                            >
                                <PasswordInput
                                    label={t(mode === 'recent' ? 'password' : 'newPassword')}
                                    mode={mode === 'recent' ? 'current-password' : 'new-password'}
                                    requirements={mode === 'password' ? password : undefined}
                                    input={{
                                        required: true,
                                        name: 'password',
                                        value: password,
                                        onChange: (event) => setPassword(event.target.value)
                                    }}
                                />
                                {mode === 'password' && (
                                    <PasswordInput
                                        label={auth('confirmPassword')}
                                        mode="new-password"
                                        matches={confirmation ? confirmation === password : undefined}
                                        input={{
                                            required: true,
                                            name: 'confirmPassword',
                                            value: confirmation,
                                            onChange: (event) => confirmPassword(event.target.value)
                                        }}
                                    />
                                )}
                                {credentials.isError && <Failure error={credentials.error} />}
                                <button
                                    className="button primary"
                                    disabled={
                                        credentials.isPending ||
                                        (mode === 'password' &&
                                            (!validNewPassword(password) || confirmation !== password))
                                    }
                                >
                                    {t('confirm')}
                                </button>
                            </form>
                        ) : (
                            <EmailFlow
                                key={mode}
                                purpose={mode}
                                initialCode={mode === 'verify'}
                                onComplete={refresh}
                            />
                        ))}
                    {status && <p role="status">{t('saved')}</p>}
                </>
            )}
            {target && (
                <Confirm
                    title={t(target.link ? 'connectTitle' : 'disconnectTitle', {
                        provider: providerName[target.provider]
                    })}
                    body={t(target.link ? 'connectHelp' : 'disconnectHelp')}
                    action={t(target.link ? 'connect' : 'disconnect')}
                    busy={providerAction.isPending}
                    error={providerAction.isError ? <Failure error={providerAction.error} /> : undefined}
                    onClose={() => setTarget(undefined)}
                    onConfirm={() => providerAction.mutate(target)}
                />
            )}
        </SettingsGroup>
    );
}
