'use client';

import Link from 'next/link';
import { ActiveSessions } from './active-sessions';
import { ConnectedAccounts } from './connected-accounts';
import { NotificationPreferences } from '@/features/notifications/preferences';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import {
    LockKeyhole,
    LogOut,
    Globe,
    Lock,
    Image,
    Ban,
    Languages,
    Palette,
    Reply,
    ShieldCheck,
    UserRound
} from 'lucide-react';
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
        <section className="panel settings-panel" id="privacy">
            <h2>{edit('privacy')}</h2>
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
        </section>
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
        <section className="panel settings-panel" id="reply-preferences">
            <h2>{t('preferences')}</h2>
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
        </section>
    );
}

export default function Settings() {
    const t = useTranslations('settings');
    const edit = useTranslations('profileEdit');
    const cover = useTranslations('covers');
    const reply = useTranslations('reply');
    const dashboard = useTranslations('dashboard');
    const share = useTranslations('share');
    const safety = useTranslations('safety');
    const locale = useLocale();
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const logout = useMutation({ mutationFn: signOut });
    const sections = [
        ['personal', UserRound, edit('title')],
        ['cover', Image, cover('title')],
        ['privacy', ShieldCheck, edit('privacy')],
        ['safety', Ban, safety('title')],
        ['reply-preferences', Reply, reply('preferences')],
        ['appearance', Palette, t('appearance')],
        ['language', Languages, t('language')],
        ['security', LockKeyhole, t('sessions')]
    ] as const;
    if (account.isError) return <Failure error={account.error} retry={() => void account.refetch()} />;
    if (!account.data) return <Loading block />;
    return (
        <div className="app-flow narrow-flow settings-flow">
            <header className="page-heading">
                <h1>{t('title')}</h1>
                <p>{t('intro')}</p>
            </header>
            <nav className="settings-sections" aria-label={t('title')}>
                {sections.map(([id, Icon, label]) => (
                    <a key={id} href={`#${id}`} className="quiet-button">
                        <Icon size={16} aria-hidden="true" />
                        {label}
                    </a>
                ))}
            </nav>
            <EditProfile profile={account.data} />
            <CoverSettings profile={account.data} />
            <PrivacySettings profile={account.data} />
            <SenderSafety profile={account.data} />
            <ReplyPreferences profile={account.data} />
            <section className="panel settings-panel">
                <h2>{share('title')}</h2>
                <p>{share('body')}</p>
                <Link className="button secondary" href={`/${locale}/app/share`}>
                    {share('title')}
                </Link>
            </section>
            <section className="panel settings-panel" id="appearance">
                <h2>{t('appearance')}</h2>
                <Appearance cards />
            </section>
            <section className="panel settings-panel" id="language">
                <h2>{t('language')}</h2>
                <LanguageLink />
            </section>
            <section className="panel settings-panel" id="security">
                <div className="panel-heading">
                    <h2>{t('sessions')}</h2>
                    <LockKeyhole size={21} />
                </div>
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
            </section>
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
