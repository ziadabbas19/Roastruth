'use client';

import { SettingsGroup } from '@/features/settings/group';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { ImagePlus, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { ProfileCover } from '@/components/profile-cover';
import { Failure } from '@/components/feedback';
import { Modal } from '@/components/modal';
import { chooseCover, resetCover, type Profile } from '@/lib/api';
import { coverPresets, defaultCover, type CoverPreset } from '@/lib/covers';
import { profileKey } from '@/lib/queries';
import { ProfileImageCrop } from './avatar-settings';

export function CoverSettings({ profile }: { profile: Profile }) {
    const t = useTranslations('covers');
    const common = useTranslations('common');
    const client = useQueryClient();
    const upload = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File>();
    const [draft, setDraft] = useState<CoverPreset>();
    const [invalid, setInvalid] = useState(false);
    function update(data: Profile) {
        client.setQueryData(profileKey, data);
        setFile(undefined);
        setDraft(undefined);
        toast.success(common('done'));
    }
    const save = useMutation({
        mutationFn: (preset: CoverPreset | null) => (preset ? chooseCover(preset) : resetCover()),
        onSuccess: update
    });

    return (
        <SettingsGroup id="cover" title={t('title')}>
            <p>{t('help')}</p>
            <ProfileCover coverKey={profile.coverKey} coverPreset={profile.coverPreset} />
            <div className="button-row cover-controls">
                <button
                    type="button"
                    className="button secondary"
                    disabled={save.isPending}
                    onClick={() => {
                        save.reset();
                        setDraft(profile.coverPreset ?? defaultCover);
                    }}
                >
                    {t('choose')}
                </button>
                <button
                    type="button"
                    className="button secondary"
                    disabled={save.isPending}
                    onClick={() => upload.current?.click()}
                >
                    <ImagePlus size={17} />
                    {t(profile.coverKey ? 'replace' : 'upload')}
                </button>
                {(profile.coverKey || profile.coverPreset) && (
                    <button
                        type="button"
                        className="quiet-button"
                        disabled={save.isPending}
                        onClick={() => save.mutate(null)}
                    >
                        <RotateCcw size={16} />
                        {t('reset')}
                    </button>
                )}
            </div>
            <input
                ref={upload}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                aria-label={t('upload')}
                onChange={(event) => {
                    const image = event.target.files?.[0];
                    event.target.value = '';
                    if (!image) return;
                    const supported = ['image/jpeg', 'image/png', 'image/webp'].includes(image.type);
                    setInvalid(!supported || image.size > 8 * 1024 * 1024);
                    if (supported && image.size <= 8 * 1024 * 1024) setFile(image);
                }}
            />
            {invalid && (
                <p className="notice error-notice" role="alert">
                    {t('invalid')}
                </p>
            )}
            {save.isError && !draft && <Failure error={save.error} />}
            {file && (
                <ProfileImageCrop
                    kind="cover"
                    file={file}
                    onSave={update}
                    onClose={() => setFile(undefined)}
                />
            )}
            {draft && (
                <Modal title={t('choose')} onClose={() => setDraft(undefined)} busy={save.isPending}>
                    <ProfileCover coverPreset={draft} />
                    <fieldset className="cover-options">
                        <legend className="sr-only">{t('choose')}</legend>
                        {coverPresets.map((preset) => (
                            <label key={preset}>
                                <input
                                    className="sr-only"
                                    type="radio"
                                    name="cover-preset"
                                    checked={draft === preset}
                                    disabled={save.isPending}
                                    onChange={() => setDraft(preset)}
                                />
                                <ProfileCover coverPreset={preset} />
                                <span>{t(preset)}</span>
                            </label>
                        ))}
                    </fieldset>
                    {save.isError && <Failure error={save.error} />}
                    <div className="button-row dialog-actions">
                        <button
                            type="button"
                            className="button secondary"
                            disabled={save.isPending}
                            onClick={() => setDraft(undefined)}
                        >
                            {common('cancel')}
                        </button>
                        <button
                            type="button"
                            className="button primary"
                            disabled={save.isPending}
                            onClick={() => save.mutate(draft)}
                        >
                            {save.isPending ? common('loading') : t('save')}
                        </button>
                    </div>
                </Modal>
            )}
        </SettingsGroup>
    );
}
