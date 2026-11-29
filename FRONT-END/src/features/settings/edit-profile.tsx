'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure } from '@/components/feedback';
import { Modal } from '@/components/modal';
import { platforms, SocialIcon } from '@/components/social-icon';
import { PublicIdentity } from '@/features/replies/public-identity';
import { profileKey } from '@/lib/queries';
import {
    changeUsername,
    checkUsername,
    httpStatus,
    socialFields,
    updateProfile,
    type Profile
} from '@/lib/api';
import { AvatarSettings } from './avatar-settings';

export function useUnsavedChanges(dirty: boolean, prompt: string) {
    useEffect(() => {
        if (!dirty) return;
        const beforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        function whenLink(event: MouseEvent) {
            const anchor = (event.target as HTMLElement | null)?.closest?.('a[href]');
            if (
                !anchor ||
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                anchor.getAttribute('target') === '_blank' ||
                anchor.getAttribute('href')?.startsWith('#')
            )
                return;
            if (!window.confirm(prompt)) event.preventDefault();
        }
        window.addEventListener('beforeunload', beforeUnload);
        document.addEventListener('click', whenLink, true);
        return () => {
            window.removeEventListener('beforeunload', beforeUnload);
            document.removeEventListener('click', whenLink, true);
        };
    }, [dirty, prompt]);
}

const usernameSchema = z.object({
    username: z
        .string()
        .trim()
        .refine(
            (value) =>
                value.length >= 3 &&
                Array.from(value).length <= 64 &&
                !/[\uD800-\uDFFF\p{Cc}\p{Bidi_Control}]/u.test(value)
        )
});
const profileText = (limit: number) =>
    z
        .string()
        .trim()
        .refine((value) => Array.from(value).length <= limit && !/[\u0000\uD800-\uDFFF]/u.test(value));
const httpsUrl = z
    .string()
    .trim()
    .refine((value) => {
        if (!value) return true;
        try {
            const parsed = new URL(value);
            return (
                /^https:\/\/[^/]/i.test(value) &&
                !/[\s\\\p{Cc}]/u.test(value) &&
                !value.split('/')[2].includes('@') &&
                parsed.hostname.includes('.') &&
                !parsed.username &&
                !parsed.password &&
                value.length <= 512
            );
        } catch {
            return false;
        }
    });

function UsernameSettings({ profile }: { profile: Profile }) {
    const t = useTranslations('profileEdit');
    const common = useTranslations('common');
    const format = useFormatter();
    const client = useQueryClient();
    const [confirmed, setConfirmed] = useState<string>();
    const form = useForm({
        resolver: zodResolver(usernameSchema),
        defaultValues: { username: profile.username }
    });
    const requested = useWatch({ control: form.control, name: 'username' }).trim();
    const cooldown =
        profile.usernameChangeAvailableAt && new Date(profile.usernameChangeAvailableAt) > new Date()
            ? new Date(profile.usernameChangeAvailableAt)
            : null;
    const availability = useMutation({
        mutationFn: async (username: string) => ({ username, available: await checkUsername(username) })
    });
    const change = useMutation({
        mutationFn: changeUsername,
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            form.reset({ username: result.username });
            availability.reset();
            setConfirmed(undefined);
            toast.success(common('done'));
        }
    });
    useUnsavedChanges(form.formState.isDirty, t('unsaved'));
    const canSave =
        !cooldown &&
        requested !== profile.username &&
        availability.data?.username === requested &&
        availability.data.available;
    return (
        <div className="profile-subsection">
            <h3>{t('username')}</h3>
            <p>
                {t('currentUsername')} <bdi>@{profile.username}</bdi>
            </p>
            <p>{t('usernameHelp', { days: profile.limits.usernameCooldownDays })}</p>
            {cooldown && (
                <p className="notice">
                    {t('cooldown', {
                        date: format.dateTime(cooldown, {
                            dateStyle: 'medium',
                            timeStyle: 'short',
                            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                        })
                    })}
                </p>
            )}
            <form
                className="form-stack"
                onSubmit={form.handleSubmit(({ username }) => {
                    if (canSave) {
                        change.reset();
                        setConfirmed(username);
                    } else if (username !== profile.username && !cooldown) availability.mutate(username);
                })}
            >
                <label className="field">
                    {t('requested')}
                    <input
                        dir="auto"
                        autoComplete="off"
                        aria-invalid={Boolean(form.formState.errors.username)}
                        disabled={Boolean(cooldown) || change.isPending}
                        {...form.register('username', {
                            onChange: () => availability.reset()
                        })}
                    />
                    {form.formState.errors.username && (
                        <small className="field-error">{t('usernameInvalid')}</small>
                    )}
                </label>
                {availability.isError &&
                    (httpStatus(availability.error) === 400 ? (
                        <p className="notice error-notice" role="alert">
                            {t('usernameReserved')}
                        </p>
                    ) : (
                        <Failure error={availability.error} />
                    ))}
                {availability.data?.username === requested && (
                    <p className="notice" role="status">
                        {t(availability.data.available ? 'available' : 'taken')}
                    </p>
                )}
                <div className="button-row">
                    <button
                        type="button"
                        className="button secondary"
                        disabled={
                            Boolean(cooldown) ||
                            requested === profile.username ||
                            availability.isPending ||
                            change.isPending
                        }
                        onClick={form.handleSubmit(({ username }) => availability.mutate(username))}
                    >
                        {availability.isPending ? common('loading') : t('check')}
                    </button>
                    <button className="button primary" disabled={!canSave || change.isPending}>
                        {t('saveUsername')}
                    </button>
                    <button
                        type="button"
                        className="quiet-button"
                        disabled={!form.formState.isDirty || change.isPending}
                        onClick={() => {
                            form.reset();
                            availability.reset();
                        }}
                    >
                        {common('cancel')}
                    </button>
                </div>
            </form>
            {confirmed && (
                <Confirm
                    title={t('saveUsername')}
                    body={t('usernameConfirm', { name: confirmed })}
                    action={t('saveUsername')}
                    busy={change.isPending}
                    error={change.isError ? <Failure error={change.error} /> : undefined}
                    onClose={() => setConfirmed(undefined)}
                    onConfirm={() => change.mutate(confirmed)}
                />
            )}
        </div>
    );
}

function profileValues(profile: Profile) {
    return {
        displayName: profile.displayName ?? '',
        bio: profile.bio ?? '',
        facebookUrl: profile.facebookUrl ?? '',
        xUrl: profile.xUrl ?? '',
        instagramUrl: profile.instagramUrl ?? '',
        snapchatUrl: profile.snapchatUrl ?? '',
        websiteUrl: profile.websiteUrl ?? ''
    };
}

export function EditProfile({ profile }: { profile: Profile }) {
    const t = useTranslations('profileEdit');
    const settings = useTranslations('settings');
    const common = useTranslations('common');
    const locale = useLocale();
    const client = useQueryClient();
    const [preview, setPreview] = useState(false);
    const schema = z.object({
        // Existing accounts can keep longer legacy values while editing unrelated fields.
        displayName: z.union([z.literal(profile.displayName ?? ''), profileText(profile.limits.displayName)]),
        bio: z.union([z.literal(profile.bio ?? ''), profileText(profile.limits.bio)]),
        facebookUrl: httpsUrl,
        xUrl: httpsUrl,
        instagramUrl: httpsUrl,
        snapchatUrl: httpsUrl,
        websiteUrl: httpsUrl
    });
    const form = useForm({ resolver: zodResolver(schema), defaultValues: profileValues(profile) });
    const draft = useWatch({ control: form.control });
    const save = useMutation({
        mutationFn: (values: z.infer<typeof schema>) =>
            updateProfile(
                Object.fromEntries(
                    Object.entries(values).filter(
                        ([field]) => form.formState.dirtyFields[field as keyof typeof values]
                    )
                )
            ),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            form.reset(profileValues(result));
            toast.success(common('done'));
        }
    });
    useUnsavedChanges(form.formState.isDirty, t('unsaved'));
    return (
        <section className="panel settings-panel" id="personal">
            <h2>{t('title')}</h2>
            <AvatarSettings profile={profile} />
            <UsernameSettings profile={profile} />
            <form
                className="form-stack profile-subsection"
                onSubmit={form.handleSubmit((values) => save.mutate(values))}
            >
                <label className="field">
                    {settings('display')}
                    <input
                        dir="auto"
                        autoComplete="name"
                        aria-invalid={Boolean(form.formState.errors.displayName)}
                        {...form.register('displayName')}
                    />
                    {form.formState.errors.displayName && (
                        <small className="field-error">
                            {t('length', { limit: profile.limits.displayName })}
                        </small>
                    )}
                </label>
                <label className="field">
                    {settings('bio')}
                    <textarea
                        rows={4}
                        dir="auto"
                        aria-invalid={Boolean(form.formState.errors.bio)}
                        {...form.register('bio')}
                    />
                    {form.formState.errors.bio && (
                        <small className="field-error">{t('length', { limit: profile.limits.bio })}</small>
                    )}
                </label>
                <h3>{t('links')}</h3>
                <p className="fine-print">{t('linksHelp')}</p>
                {socialFields.map((field) => (
                    <label className="field" key={field}>
                        <span className="social-label">
                            <SocialIcon field={field} />
                            {field === 'websiteUrl' ? t('website') : platforms[field].title}
                        </span>
                        <input
                            type="url"
                            dir="ltr"
                            autoComplete="off"
                            placeholder="https://"
                            aria-invalid={Boolean(form.formState.errors[field])}
                            {...form.register(field)}
                        />
                        {form.formState.errors[field] && (
                            <small className="field-error">{t('urlInvalid')}</small>
                        )}
                    </label>
                ))}
                {save.isError &&
                    (httpStatus(save.error) === 400 ? (
                        <p className="notice error-notice" role="alert">
                            {t('invalidProfile')}
                        </p>
                    ) : (
                        <Failure error={save.error} />
                    ))}
                <div className="button-row">
                    <button className="button primary" disabled={!form.formState.isDirty || save.isPending}>
                        {save.isPending ? common('loading') : t('saveProfile')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        disabled={!form.formState.isDirty || save.isPending}
                        onClick={() => form.reset()}
                    >
                        {common('cancel')}
                    </button>
                    <button type="button" className="button secondary" onClick={() => setPreview(true)}>
                        {t('previewDraft')}
                    </button>
                    {profile.profilePublic && (
                        <Link
                            className="text-link"
                            href={`/${encodeURIComponent(profile.publicHandle)}`}
                            prefetch={false}
                        >
                            {t('preview')}
                        </Link>
                    )}
                </div>
            </form>
            {preview && (
                <Modal title={t('previewDraft')} onClose={() => setPreview(false)}>
                    <PublicIdentity
                        preview
                        locale={locale}
                        linkId={profile.publicLinkId}
                        profile={{ ...profile, ...draft, displayName: draft.displayName?.trim() || null }}
                    />
                    <div className="button-row dialog-actions">
                        <button type="button" className="button secondary" onClick={() => setPreview(false)}>
                            {common('close')}
                        </button>
                    </div>
                </Modal>
            )}
        </section>
    );
}
