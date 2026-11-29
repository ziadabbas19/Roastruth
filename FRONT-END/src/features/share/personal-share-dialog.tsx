'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Failure } from '@/components/feedback';
import { avatarPath, updateProfile, type Profile } from '@/lib/api';
import { profileKey } from '@/lib/queries';
import { label } from '@/features/library/types';
import { logoFile } from '@/features/studio/card';
import { cardStyles, type CardStyle } from '@/features/studio/styles';
import { StudioSwitch } from '@/features/replies/studio-controls';
import { CardShareDialog } from './card-share-dialog';
import { anonymousCard, defaultPersonalDesign, personalCardDesign } from './personal-card';
import { imageDataUrl } from './card-file';
import type { ShareMode } from './share-actions';

export function PersonalShareDialog({
    profile,
    url,
    mode,
    onClose
}: {
    profile: Profile;
    url: string;
    mode: ShareMode;
    onClose: () => void;
}) {
    const t = useTranslations('socialSharing');
    const sharing = useTranslations('replySharing');
    const common = useTranslations('common');
    const locale = useLocale();
    const client = useQueryClient();
    const savedDesign = profile.shareDesign ?? defaultPersonalDesign;
    const [choice, setChoice] = useState(savedDesign);
    const dirty = JSON.stringify(choice) !== JSON.stringify(savedDesign);
    const design = personalCardDesign(choice);
    const logoPath = '/' + logoFile(design.color);
    const avatarUrl =
        choice.avatar && profile.profilePublic && profile.avatarKey
            ? avatarPath(profile.avatarKey, profile.publicLinkId)
            : undefined;
    const logo = useQuery({
        queryKey: ['card-logo', logoPath],
        queryFn: () => imageDataUrl(logoPath),
        enabled: dirty,
        staleTime: Infinity
    });
    const avatar = useQuery({
        queryKey: ['private', 'personal-card-avatar', avatarUrl],
        queryFn: () => imageDataUrl(avatarUrl!),
        enabled: dirty && Boolean(avatarUrl)
    });
    const save = useMutation({
        mutationFn: () => updateProfile({ shareDesign: choice }),
        onSuccess(updated) {
            client.setQueryData(profileKey, updated);
            toast.success(common('done'));
        }
    });

    return (
        <CardShareDialog
            title={t('personalTitle')}
            initialFormat="story"
            initialMode={mode}
            pendingDesign={dirty || save.isPending}
            source={!dirty ? '/' + locale + '/card/' + encodeURIComponent(profile.publicHandle) : undefined}
            revision={JSON.stringify(savedDesign)}
            url={url}
            caption={label(anonymousCard.question, locale)}
            draft={
                logo.data && (!avatarUrl || avatar.isSuccess || avatar.isError)
                    ? {
                          question: anonymousCard,
                          design,
                          url,
                          handle: profile.publicHandle,
                          logo: logo.data,
                          avatar: avatar.data
                      }
                    : undefined
            }
            draftFailed={logo.isError}
            onClose={onClose}
        >
            <div className="studio-design">
                <label className="field">
                    {sharing('style')}
                    <select
                        value={choice.layout}
                        disabled={save.isPending}
                        onChange={(event) =>
                            setChoice({ ...choice, layout: event.target.value as CardStyle })
                        }
                    >
                        {Object.entries(cardStyles).map(([id, item]) => (
                            <option value={id} key={id}>
                                {locale === 'ar' ? item.ar : item.en}
                            </option>
                        ))}
                    </select>
                </label>
                <fieldset className="studio-picker" disabled={save.isPending}>
                    <legend>{sharing('cardDetails')}</legend>
                    {profile.profilePublic && profile.avatarKey && (
                        <StudioSwitch
                            label={sharing('avatar')}
                            checked={choice.avatar}
                            onChange={(value) => setChoice({ ...choice, avatar: value })}
                        />
                    )}
                    <StudioSwitch
                        label={sharing('username')}
                        checked={choice.username}
                        onChange={(value) => setChoice({ ...choice, username: value })}
                    />
                </fieldset>
                {dirty && (
                    <button
                        type="button"
                        className="button secondary"
                        disabled={save.isPending}
                        onClick={() => save.mutate()}
                    >
                        {t('saveDesign')}
                    </button>
                )}
                {save.isError && <Failure error={save.error} />}
            </div>
        </CardShareDialog>
    );
}
