'use client';

import { SettingsGroup } from '@/features/settings/group';
import { ActiveSessions } from './active-sessions';
import { ConnectedAccounts } from './connected-accounts';
import { NotificationPreferences } from '@/features/notifications/preferences';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { LogOut, Globe, Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Appearance, LanguageLink } from '@/components/preferences';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { profileKey, profileQuery } from '@/lib/queries';
import { CoverSettings } from './cover-settings';
import { SenderSafety } from './sender-safety';
import { EditProfile, useUnsavedChanges } from './edit-profile';
import { signOut, updateProfile, type Visibility, type Profile } from '@/lib/api';

function PrivacySettings({ profile }: { profile: Profile }) {
    const t = useTranslations('settings');
    const reply = useTranslations('reply');
    const edit = useTranslations('profileEdit');
    const common = useTranslations('common');
    const client = useQueryClient();
    const [confirm, setConfirm] = useState<boolean>();
    const form = useForm({
        defaultValues: {
            profilePublic: profile.profilePublic,
            receiveMessages: profile.receiveMessages
        }
    });
    const save = useMutation({
        mutationFn: (values: { profilePublic: boolean; receiveMessages: boolean }) => updateProfile(values),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            form.reset({ profilePublic: result.profilePublic, receiveMessages: result.receiveMessages });
            setConfirm(undefined);
            toast.success(common('done'));
        }
    });
    useUnsavedChanges(form.formState.isDirty, edit('unsaved'));
    return (
        <SettingsGroup id="privacy" title={edit('privacy')}>
            <p>{t('profileHelp')}</p>
            <form
                className="form-stack"
                onSubmit={form.handleSubmit((values) => {
                    if (values.profilePublic !== profile.profilePublic) setConfirm(values.profilePublic);
                    else save.mutate(values);
                })}
            >
                <label className="check-field">
                    <input type="checkbox" {...form.register('profilePublic')} />
                    {t('public')}
                </label>
                <label className="check-field">
                    <input type="checkbox" {...form.register('receiveMessages')} />
                    {t('receive')}
                </label>
                {save.isError && confirm === undefined && <Failure error={save.error} />}
                <div className="button-row">
                    <button className="button primary" disabled={!form.formState.isDirty || save.isPending}>
                        {save.isPending ? common('loading') : common('save')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={!form.formState.isDirty || save.isPending}
                        onClick={() => form.reset()}
                    >
                        {common('cancel')}
                    </button>
                </div>
            </form>
            {confirm !== undefined && (
                <Confirm
                    title={edit(confirm ? 'showProfile' : 'hideProfile')}
                    body={reply(confirm ? 'publicHelp' : 'profileHidden')}
                    action={edit(confirm ? 'showProfile' : 'hideProfile')}
                    busy={save.isPending}
                    error={save.isError ? <Failure error={save.error} /> : undefined}
                    onClose={() => setConfirm(undefined)}
                    onConfirm={() => save.mutate(form.getValues())}
                />
            )}
        </SettingsGroup>
    );
}

function ReplyPreferences({ profile }: { profile: Profile }) {
    const t = useTranslations('reply');
    const edit = useTranslations('profileEdit');
    const common = useTranslations('common');
    const client = useQueryClient();
    const form = useForm({ defaultValues: { defaultReplyVisibility: profile.defaultReplyVisibility } });
    const save = useMutation({
        mutationFn: (values: { defaultReplyVisibility: Visibility }) => updateProfile(values),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            form.reset({ defaultReplyVisibility: result.defaultReplyVisibility });
            toast.success(common('done'));
        }
    });
    useUnsavedChanges(form.formState.isDirty, edit('unsaved'));
    return (
        <SettingsGroup id="reply-preferences" title={t('preferences')}>
            <p>{t('preferencesHelp')}</p>
            <form className="form-stack" onSubmit={form.handleSubmit((values) => save.mutate(values))}>
                <fieldset className="visibility-options">
                    <legend>{t('defaultVisibility')}</legend>
                    <label className="check-field">
                        <input type="radio" value="private" {...form.register('defaultReplyVisibility')} />
                        <Lock size={17} />
                        {t('savePrivate')}
                    </label>
                    <label className="check-field">
                        <input type="radio" value="public" {...form.register('defaultReplyVisibility')} />
                        <Globe size={17} />
                        {t('publish')}
                    </label>
                </fieldset>
                {!profile.profilePublic && <p className="fine-print">{t('profileHidden')}</p>}
                {save.isError && <Failure error={save.error} />}
                <div className="button-row">
                    <button className="button primary" disabled={!form.formState.isDirty || save.isPending}>
                        {save.isPending ? common('loading') : t('savePreferences')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={!form.formState.isDirty || save.isPending}
                        onClick={() => form.reset()}
                    >
                        {common('cancel')}
                    </button>
                </div>
            </form>
        </SettingsGroup>
    );
}

export default function Settings() {
    const t = useTranslations('settings');
    const edit = useTranslations('profileEdit');
    const dashboard = useTranslations('dashboard');
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const logout = useMutation({ mutationFn: signOut });
    if (account.isError) return <Failure error={account.error} retry={() => void account.refetch()} />;
    if (!account.data) return <Loading block />;
    return (
        <div className="app-flow narrow-flow settings-flow">
            <header className="page-heading">
                <h1>{t('title')}</h1>
            </header>
            <EditProfile profile={account.data} />
            <CoverSettings profile={account.data} />
            <PrivacySettings profile={account.data} />
            <SenderSafety profile={account.data} />
            <ReplyPreferences profile={account.data} />
            <SettingsGroup id="appearance" title={t('displayGroup')}>
                <Appearance variant="cards" />
                <LanguageLink />
            </SettingsGroup>
            <SettingsGroup id="security" title={t('sessions')}>
                <p>
                    {t('account')}{' '}
                    <bdi>
                        <strong>{account.data.username}</strong>
                    </bdi>
                </p>
                <p>{account.data.emailVerified ? edit('emailVerified') : t('email')}</p>
                <ActiveSessions />
                <div className="button-row">
                    <button
                        type="button"
                        className="button secondary"
                        disabled={logout.isPending}
                        onClick={() => logout.mutate(false)}
                    >
                        <LogOut size={17} />
                        {dashboard('signOut')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={logout.isPending}
                        onClick={() => {
                            logout.reset();
                            setConfirm(true);
                        }}
                    >
                        {dashboard('signOutAll')}
                    </button>
                </div>
                {!confirm && logout.isError && <Failure error={logout.error} />}
            </SettingsGroup>
            <ConnectedAccounts />
            <NotificationPreferences />
            {confirm && (
                <Confirm
                    title={dashboard('signOutAllTitle')}
                    body={dashboard('signOutAllBody')}
                    action={dashboard('signOutAll')}
                    busy={logout.isPending}
                    error={logout.isError ? <Failure error={logout.error} /> : undefined}
                    onClose={() => setConfirm(false)}
                    onConfirm={() => logout.mutate(true)}
                />
            )}
        </div>
    );
}
