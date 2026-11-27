'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { LockKeyhole, LogOut, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { Appearance, LanguageLink } from '@/components/preferences';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { profileKey, profileQuery } from '@/lib/queries';
import { signOut, updateProfile, type Profile } from '@/lib/api';

function PublicSettings({ profile }: { profile: Profile }) {
    const t = useTranslations('settings');
    const common = useTranslations('common');
    const client = useQueryClient();
    const form = useForm({
        defaultValues: {
            displayName: profile.displayName || '',
            bio: profile.bio || '',
            profilePublic: profile.profilePublic,
            receiveMessages: profile.receiveMessages
        }
    });
    const save = useMutation({
        mutationFn: (values: typeof form.formState.defaultValues) => updateProfile(values || {}),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            form.reset({
                displayName: result.displayName || '',
                bio: result.bio || '',
                profilePublic: result.profilePublic,
                receiveMessages: result.receiveMessages
            });
            toast.success(common('done'));
        }
    });
    return (
        <section className="panel settings-panel">
            <div className="panel-heading">
                <h2>{t('profileTitle')}</h2>
                <UserRound size={21} />
            </div>
            <p>{t('profileHelp')}</p>
            <form
                className="form-stack"
                onSubmit={form.handleSubmit((values) =>
                    save.mutate({
                        ...values,
                        displayName: values.displayName.trim(),
                        bio: values.bio.trim()
                    })
                )}
            >
                <label className="field">
                    {t('display')}
                    <input dir="auto" maxLength={160} {...form.register('displayName')} />
                </label>
                <label className="field">
                    {t('bio')}
                    <textarea dir="auto" rows={4} maxLength={1000} {...form.register('bio')} />
                </label>
                <label className="check-field">
                    <input type="checkbox" {...form.register('profilePublic')} />
                    {t('public')}
                </label>
                <label className="check-field">
                    <input type="checkbox" {...form.register('receiveMessages')} />
                    {t('receive')}
                </label>
                {save.isError && <Failure error={save.error} />}
                <button className="button primary" disabled={!form.formState.isDirty || save.isPending}>
                    {save.isPending ? common('loading') : common('save')}
                </button>
            </form>
        </section>
    );
}

export default function Settings() {
    const t = useTranslations('settings');
    const dashboard = useTranslations('dashboard');
    const share = useTranslations('share');
    const locale = useLocale();
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const logout = useMutation({ mutationFn: signOut });
    if (!account.data) return <Loading block />;
    return (
        <div className="app-flow narrow-flow">
            <header className="page-heading">
                <h1>{t('title')}</h1>
                <p>{t('intro')}</p>
            </header>
            <PublicSettings profile={account.data} />
            <section className="panel settings-panel">
                <h2>{share('title')}</h2>
                <p>{share('body')}</p>
                <Link className="button secondary" href={`/${locale}/app/share`}>
                    {share('title')}
                </Link>
            </section>
            <section className="panel settings-panel">
                <h2>{t('appearance')}</h2>
                <Appearance cards />
            </section>
            <section className="panel settings-panel">
                <h2>{t('language')}</h2>
                <LanguageLink />
            </section>
            <section className="panel settings-panel">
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
                <p>{t('email')}</p>
                <p>{t('sessionsHelp')}</p>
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
