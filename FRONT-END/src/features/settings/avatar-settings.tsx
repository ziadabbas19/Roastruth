'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Camera, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/avatar';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { Modal } from '@/components/modal';
import { removeAvatar, uploadAvatar, uploadCover, type Profile } from '@/lib/api';
import { profileKey } from '@/lib/queries';

const supported = ['image/jpeg', 'image/png', 'image/webp'];

export function ProfileImageCrop({
    file,
    onClose,
    onSave,
    kind = 'avatar'
}: {
    file: File;
    onClose: () => void;
    onSave: (data: Profile) => void;
    kind?: 'avatar' | 'cover';
}) {
    const t = useTranslations('profileEdit');
    const common = useTranslations('common');
    const covers = useTranslations('covers');
    const isCover = kind === 'cover';
    const [targetWidth, targetHeight] = isCover ? [1500, 500] : [512, 512];
    const pixelLimit = isCover ? 32_000_000 : 25_000_000;
    const canvas = useRef<HTMLCanvasElement>(null);
    const [image, setImage] = useState<ImageBitmap | null>();
    const [zoom, setZoom] = useState(1);
    const [horizontal, setHorizontal] = useState(0);
    const [vertical, setVertical] = useState(0);
    useEffect(() => {
        let active = true;
        let decoded: ImageBitmap | undefined;
        void createImageBitmap(file, { imageOrientation: 'from-image' })
            .then((bitmap) => {
                if (!active) {
                    bitmap.close();
                    return;
                }
                if (
                    Math.max(bitmap.width, bitmap.height) > 8192 ||
                    bitmap.width * bitmap.height > pixelLimit
                ) {
                    bitmap.close();
                    setImage(null);
                    return;
                }
                decoded = bitmap;
                setImage(bitmap);
            })
            .catch(() => {
                if (active) setImage(null);
            });
        return () => {
            active = false;
            decoded?.close();
        };
    }, [file, pixelLimit]);
    useEffect(() => {
        const ctx = canvas.current?.getContext('2d');
        if (!ctx || !image) return;
        const scale = Math.max(targetWidth / image.width, targetHeight / image.height) * zoom;
        const width = image.width * scale;
        const height = image.height * scale;
        ctx.clearRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(
            image,
            ((targetWidth - width) * (horizontal + 100)) / 200,
            ((targetHeight - height) * (vertical + 100)) / 200,
            width,
            height
        );
    }, [image, zoom, horizontal, vertical, targetWidth, targetHeight]);
    const save = useMutation({
        mutationFn: async () => {
            const crop = await new Promise<Blob | null>((resolve) => {
                if (canvas.current) canvas.current.toBlob(resolve, 'image/webp', 0.93);
                else resolve(null);
            });
            if (!crop) throw new Error('Could not crop avatar.');
            return isCover ? uploadCover(crop) : uploadAvatar(crop);
        },
        onSuccess: onSave
    });
    return (
        <Modal title={isCover ? covers('crop') : t('crop')} busy={save.isPending} onClose={onClose}>
            {!image &&
                (image === null ? (
                    <p className="notice error-notice" role="alert">
                        {t('imageInvalid')}
                    </p>
                ) : (
                    <Loading />
                ))}
            {image && (
                <>
                    <canvas
                        ref={canvas}
                        width={targetWidth}
                        height={targetHeight}
                        className={isCover ? 'cover-crop-preview' : 'avatar-crop-preview'}
                        aria-label={isCover ? covers('preview') : t('avatarPreview')}
                    />
                    <label className="field">
                        {t('zoom')}
                        <input
                            type="range"
                            min="1"
                            max="3"
                            step="0.05"
                            value={zoom}
                            onChange={(event) => setZoom(event.target.valueAsNumber)}
                        />
                    </label>
                    <label className="field">
                        {t('horizontal')}
                        <input
                            type="range"
                            min="-100"
                            max="100"
                            value={horizontal}
                            dir="ltr"
                            onChange={(event) => setHorizontal(event.target.valueAsNumber)}
                        />
                    </label>
                    <label className="field">
                        {t('vertical')}
                        <input
                            type="range"
                            min="-100"
                            max="100"
                            value={vertical}
                            dir="ltr"
                            onChange={(event) => setVertical(event.target.valueAsNumber)}
                        />
                    </label>
                </>
            )}
            {save.isError && <Failure error={save.error} />}
            <div className="button-row dialog-actions">
                <button
                    type="button"
                    className="button secondary"
                    disabled={save.isPending}
                    onClick={onClose}
                >
                    {common('cancel')}
                </button>
                <button
                    type="button"
                    className="button primary"
                    disabled={!image || save.isPending}
                    onClick={() => save.mutate()}
                >
                    {save.isPending ? common('loading') : isCover ? covers('save') : t('saveAvatar')}
                </button>
            </div>
        </Modal>
    );
}

export function AvatarSettings({ profile }: { profile: Profile }) {
    const t = useTranslations('profileEdit');
    const common = useTranslations('common');
    const client = useQueryClient();
    const input = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File>();
    const [invalid, setInvalid] = useState(false);
    const [confirm, setConfirm] = useState(false);
    function update(result: Profile) {
        client.setQueryData(profileKey, result);
        setFile(undefined);
        setConfirm(false);
        toast.success(common('done'));
    }
    const remove = useMutation({ mutationFn: removeAvatar, onSuccess: update });
    return (
        <div className="profile-avatar-settings">
            <Avatar name={profile.displayName || profile.username} avatarKey={profile.avatarKey} />
            <div>
                <p>{t('avatarHelp')}</p>
                <div className="button-row">
                    <input
                        ref={input}
                        type="file"
                        aria-label={t('chooseAvatar')}
                        accept={supported.join(',')}
                        hidden
                        onChange={(event) => {
                            const selected = event.target.files?.[0];
                            event.target.value = '';
                            if (!selected) return;
                            const rejected =
                                !supported.includes(selected.type) || selected.size > 5 * 1024 * 1024;
                            setInvalid(rejected);
                            if (!rejected) setFile(selected);
                        }}
                    />
                    <button type="button" className="button secondary" onClick={() => input.current?.click()}>
                        <Camera size={17} />
                        {t(profile.avatarKey ? 'replaceAvatar' : 'chooseAvatar')}
                    </button>
                    {profile.avatarKey && (
                        <button
                            className="quiet-button destructive"
                            type="button"
                            onClick={() => {
                                remove.reset();
                                setConfirm(true);
                            }}
                        >
                            <Trash2 size={17} />
                            {t('removeAvatar')}
                        </button>
                    )}
                </div>
                {invalid && (
                    <p className="notice error-notice" role="alert">
                        {t('imageInvalid')}
                    </p>
                )}
            </div>
            {file && <ProfileImageCrop file={file} onClose={() => setFile(undefined)} onSave={update} />}
            {confirm && (
                <Confirm
                    title={t('removeAvatar')}
                    body={t('removeAvatarHelp')}
                    action={t('removeAvatar')}
                    danger
                    busy={remove.isPending}
                    error={remove.isError ? <Failure error={remove.error} /> : undefined}
                    onConfirm={() => remove.mutate()}
                    onClose={() => setConfirm(false)}
                />
            )}
        </div>
    );
}
