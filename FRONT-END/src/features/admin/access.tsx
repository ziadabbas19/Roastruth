'use client';

import Image from 'next/image';
import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, KeyRound, LockKeyhole } from 'lucide-react';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure } from '@/components/feedback';
import { PasswordInput } from '@/components/password-input';
import { apiCode } from '@/lib/api';
import { confirmFactor, enrollFactor, reauthenticate, unlockConsole } from '@/lib/admin-api';

export const adminStateKey = ['private', 'admin', 'state'] as const;

/** Formats dates in the viewer's time zone. */
export function useDateFormat() {
    const format = useFormatter();
    return (value: string | null, time = true) =>
        value
            ? format.dateTime(new Date(value), {
                  dateStyle: 'medium',
                  ...(time && { timeStyle: 'short' }),
                  timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
              })
            : '—';
}

function CodeField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    const t = useTranslations('admin');
    return (
        <label className="field">
            {t('code')}
            <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
                dir="ltr"
                value={value}
                onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))}
            />
        </label>
    );
}

export function Enroll() {
    const t = useTranslations('admin');
    const auth = useTranslations('accountSecurity');
    const common = useTranslations('common');
    const client = useQueryClient();
    const [password, setPassword] = useState('');
    const [code, setCode] = useState('');
    const enroll = useMutation({ mutationFn: () => enrollFactor(password) });
    const confirm = useMutation({ mutationFn: () => confirmFactor(password, code) });
    const qr = useQuery({
        queryKey: ['private', 'admin', 'enroll-qr', enroll.data?.uri],
        enabled: Boolean(enroll.data),
        queryFn: async () =>
            (await import('qrcode')).default.toDataURL(enroll.data!.uri, { width: 240, margin: 2 }),
        staleTime: Infinity
    });
    if (confirm.data)
        return (
            <section className="panel admin-gate">
                <h1>{t('recoveryTitle')}</h1>
                <p>{t('recoveryBody')}</p>
                <ol className="recovery-codes" dir="ltr">
                    {confirm.data.recoveryCodes.map((item) => (
                        <li key={item}>{item}</li>
                    ))}
                </ol>
                <div className="button-row">
                    <button
                        type="button"
                        className="button secondary"
                        onClick={() =>
                            void navigator.clipboard
                                .writeText(confirm.data.recoveryCodes.join('\n'))
                                .then(() => toast.success(common('copied')))
                        }
                    >
                        <Copy size={17} />
                        {common('copy')}
                    </button>
                    <button
                        type="button"
                        className="button primary"
                        onClick={() => void client.invalidateQueries({ queryKey: adminStateKey })}
                    >
                        {t('recoverySaved')}
                    </button>
                </div>
            </section>
        );
    return (
        <section className="panel admin-gate">
            <KeyRound size={26} aria-hidden="true" />
            <h1>{t('enrollTitle')}</h1>
            <p>{t('enrollBody')}</p>
            {!enroll.data ? (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        enroll.mutate();
                    }}
                >
                    <PasswordInput
                        label={auth('password')}
                        mode="current-password"
                        input={{
                            value: password,
                            required: true,
                            onChange: (event) => setPassword(event.target.value)
                        }}
                    />
                    {enroll.isError && <Failure error={enroll.error} />}
                    <button className="button primary" disabled={enroll.isPending || !password}>
                        {enroll.isPending ? common('loading') : t('continue')}
                    </button>
                </form>
            ) : (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        confirm.mutate();
                    }}
                >
                    <p>{t('scan')}</p>
                    {qr.data && <Image src={qr.data} width={200} height={200} alt={t('qrAlt')} unoptimized />}
                    <p className="fine-print">{t('manual')}</p>
                    <code className="factor-secret" dir="ltr">
                        {enroll.data.secret.match(/.{1,4}/g)?.join(' ')}
                    </code>
                    <CodeField value={code} onChange={setCode} />
                    {confirm.isError && <Failure error={confirm.error} />}
                    <button className="button primary" disabled={confirm.isPending || code.length !== 6}>
                        {confirm.isPending ? common('loading') : t('verify')}
                    </button>
                </form>
            )}
        </section>
    );
}

export function Unlock() {
    const t = useTranslations('admin');
    const common = useTranslations('common');
    const client = useQueryClient();
    const [recovery, setRecovery] = useState(false);
    const [value, setValue] = useState('');
    const unlock = useMutation({
        mutationFn: () => unlockConsole(recovery ? { recoveryCode: value.trim() } : { code: value }),
        onSuccess: () => client.invalidateQueries({ queryKey: adminStateKey })
    });
    return (
        <section className="panel admin-gate">
            <LockKeyhole size={26} aria-hidden="true" />
            <h1>{t('unlockTitle')}</h1>
            <p>{t(recovery ? 'recoveryHelp' : 'unlockBody')}</p>
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    unlock.mutate();
                }}
            >
                {recovery ? (
                    <label className="field">
                        {t('recoveryCode')}
                        <input
                            required
                            dir="ltr"
                            autoComplete="off"
                            value={value}
                            onChange={(event) => setValue(event.target.value)}
                        />
                    </label>
                ) : (
                    <CodeField value={value} onChange={setValue} />
                )}
                {unlock.isError && <Failure error={unlock.error} />}
                <div className="button-row">
                    <button className="button primary" disabled={unlock.isPending || !value}>
                        {unlock.isPending ? common('loading') : t('unlock')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        onClick={() => {
                            setRecovery(!recovery);
                            setValue('');
                            unlock.reset();
                        }}
                    >
                        {t(recovery ? 'useCode' : 'useRecovery')}
                    </button>
                </div>
            </form>
        </section>
    );
}

/**
 * Confirms an admin action with a reason. When the server asks for recent confirmation,
 * the dialog collects the password and an authenticator code, then retries.
 */
export function ActionDialog({
    title,
    body,
    action,
    danger = false,
    reason: needsReason = true,
    canConfirm = true,
    children,
    run,
    onDone,
    onClose
}: {
    title: string;
    body: string;
    action: string;
    danger?: boolean;
    reason?: boolean;
    canConfirm?: boolean;
    children?: React.ReactNode;
    run: (reason: string) => Promise<unknown>;
    onDone?: (result: unknown) => void;
    onClose: () => void;
}) {
    const t = useTranslations('admin');
    const auth = useTranslations('accountSecurity');
    const [reason, setReason] = useState('');
    const [reauth, setReauth] = useState(false);
    const [password, setPassword] = useState('');
    const [code, setCode] = useState('');
    const mutation = useMutation({
        mutationFn: async () => {
            if (reauth) await reauthenticate(password, code);
            return run(reason.trim());
        },
        onSuccess(result) {
            onDone?.(result);
            onClose();
        },
        onError(error) {
            if (apiCode(error) === 'REAUTH') setReauth(true);
            setCode('');
        }
    });
    const ready =
        canConfirm &&
        (!needsReason || reason.trim().length >= 3) &&
        (!reauth || (password && code.length === 6));
    return (
        <Confirm
            title={title}
            body={body}
            action={action}
            danger={danger}
            busy={mutation.isPending}
            canConfirm={Boolean(ready)}
            error={
                mutation.isError && apiCode(mutation.error) !== 'REAUTH' ? (
                    <Failure error={mutation.error} />
                ) : undefined
            }
            onClose={onClose}
            onConfirm={() => mutation.mutate()}
        >
            {children}
            {needsReason && (
                <label className="field">
                    {t('reason')}
                    <textarea
                        dir="auto"
                        rows={2}
                        maxLength={500}
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                    />
                    <small>{t('reasonHelp')}</small>
                </label>
            )}
            {reauth && (
                <div className="form-stack">
                    <p className="notice">{t('reauthBody')}</p>
                    <PasswordInput
                        label={auth('password')}
                        mode="current-password"
                        input={{ value: password, onChange: (event) => setPassword(event.target.value) }}
                    />
                    <CodeField value={code} onChange={setCode} />
                </div>
            )}
        </Confirm>
    );
}
