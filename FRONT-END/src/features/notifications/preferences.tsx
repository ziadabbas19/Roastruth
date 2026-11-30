'use client';

import { SettingsGroup } from '@/features/settings/group';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Monitor } from 'lucide-react';
import { Failure, Loading } from '@/components/feedback';
import { productApi, clearBrowserPush } from '@/lib/api';
import { authOptions } from '@/lib/account-api';
import type { Category } from './notifications';

type Delivery = { inApp: boolean; push: boolean; email: 'off' | 'immediate' | 'digest' };
type Preferences = Record<Category, Delivery>;
type Settings = { preferences: Preferences; pushKey: string | null };
const path = '/me/notifications';
const kinds = ['message', 'response', 'duo', 'security'] as const;
const settingsKey = ['private', 'notification-preferences'];
const deviceKey = ['private', 'push-devices'];

async function subscribe(publicKey: string, label: string) {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
        throw new Error('Browser does not support push.');
    if ((await Notification.requestPermission()) !== 'granted')
        throw new Error('Notification permission was declined.');
    const registration = await navigator.serviceWorker.register('/sw.js', {
        scope: '/',
        updateViaCache: 'none'
    });
    await navigator.serviceWorker.ready;
    const current = await registration.pushManager.getSubscription();
    const subscription =
        current ||
        (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(
                atob(publicKey.replace(/-/g, '+').replace(/_/g, '/')),
                (char) => char.charCodeAt(0)
            )
        }));
    try {
        await productApi.post(path + '/devices', {
            ...subscription.toJSON(),
            expirationTime: undefined,
            label
        });
    } catch (error) {
        if (!current) await subscription.unsubscribe();
        throw error;
    }
}

export function NotificationPreferences() {
    const t = useTranslations('notifications');
    const locale = useLocale();
    const client = useQueryClient();
    const settings = useQuery({
        queryKey: settingsKey,
        queryFn: async () => (await productApi.get<Settings>(path + '/preferences')).data
    });
    const options = useQuery(authOptions);
    const [draft, setDraft] = useState<Preferences>();
    const [label, setLabel] = useState('');
    const [pushError, setPushError] = useState(false);
    const devices = useQuery({
        queryKey: deviceKey,
        enabled: Boolean(settings.data?.pushKey),
        queryFn: async () =>
            (await productApi.get<{ devices: { id: string; label: string }[] }>(path + '/devices')).data
                .devices
    });
    const prefs = draft || settings.data?.preferences;
    const save = useMutation({
        mutationFn: () => productApi.patch(path + '/preferences', { locale, preferences: prefs }),
        onSuccess: async () => {
            await client.invalidateQueries({ queryKey: settingsKey });
            setDraft(undefined);
        }
    });
    const push = useMutation({
        mutationFn: async (id?: string) => {
            if (id) await productApi.delete(path + '/devices/' + id);
            else await subscribe(settings.data!.pushKey!, label.trim() || t('browser'));
        },
        onSuccess: () => {
            setPushError(false);
            return client.invalidateQueries({ queryKey: deviceKey });
        },
        onError: () => setPushError(true)
    });
    function change(category: Category, value: Partial<Delivery>) {
        if (prefs) setDraft({ ...prefs, [category]: { ...prefs[category], ...value } });
    }
    return (
        <SettingsGroup id="notifications" title={t('preferences')}>
            {settings.isPending && <Loading />}
            {settings.isError && <Failure error={settings.error} />}
            {prefs && (
                <form
                    className="form-stack"
                    onSubmit={(event) => {
                        event.preventDefault();
                        save.mutate();
                    }}
                >
                    {kinds.map((kind) => (
                        <fieldset className="notification-preference" key={kind} disabled={save.isPending}>
                            <legend>{t(kind)}</legend>
                            <label className="check-field">
                                <input
                                    type="checkbox"
                                    checked={prefs[kind].inApp}
                                    onChange={(event) => change(kind, { inApp: event.target.checked })}
                                />
                                {t('inApp')}
                            </label>
                            {settings.data?.pushKey && (
                                <label className="check-field">
                                    <input
                                        type="checkbox"
                                        checked={prefs[kind].push}
                                        onChange={(event) => change(kind, { push: event.target.checked })}
                                    />
                                    {t('push')}
                                </label>
                            )}
                            {options.data?.email && (
                                <label className="field">
                                    {t('email')}
                                    <select
                                        value={prefs[kind].email}
                                        onChange={(event) =>
                                            change(kind, { email: event.target.value as Delivery['email'] })
                                        }
                                    >
                                        {(['off', 'immediate', 'digest'] as const).map((value) => (
                                            <option value={value} key={value}>
                                                {t(value)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            )}
                        </fieldset>
                    ))}
                    {save.isError && <Failure error={save.error} />}
                    {save.isSuccess && !draft && <p role="status">{t('saved')}</p>}
                    <button className="button primary" disabled={!draft || save.isPending}>
                        {t('save')}
                    </button>
                </form>
            )}
            {settings.data?.pushKey && (
                <section className="form-stack">
                    <h3>{t('devices')}</h3>
                    <p className="fine-print">{t('deviceHelp')}</p>
                    <label className="field">
                        {t('deviceName')}
                        <input
                            value={label}
                            maxLength={45}
                            onChange={(event) => setLabel(event.target.value)}
                        />
                    </label>
                    <div className="button-row">
                        <button
                            type="button"
                            className="button secondary"
                            disabled={push.isPending}
                            onClick={() => push.mutate(undefined)}
                        >
                            <Bell size={17} />
                            {t('enable')}
                        </button>
                        <button
                            type="button"
                            className="button secondary"
                            onClick={() =>
                                void clearBrowserPush().then(() =>
                                    client.invalidateQueries({ queryKey: deviceKey })
                                )
                            }
                        >
                            {t('disableHere')}
                        </button>
                    </div>
                    {pushError && <p role="alert">{t('pushError')}</p>}
                    {devices.isError && <Failure error={devices.error} />}
                    {devices.data?.map((device) => (
                        <div className="connected-method" key={device.id}>
                            <Monitor size={19} />
                            <bdi>{device.label}</bdi>
                            <button
                                type="button"
                                className="button secondary small"
                                disabled={push.isPending}
                                onClick={() => push.mutate(device.id)}
                            >
                                {t('removeDevice')}
                            </button>
                        </div>
                    ))}
                </section>
            )}
        </SettingsGroup>
    );
}
