'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Share2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { usePublicOrigin } from '@/components/providers';
import { profileQuery } from '@/lib/queries';
import { CardShareDialog } from '@/features/share/card-share-dialog';
import { anonymousCard } from '@/features/share/personal-card';
import { label } from '@/features/library/types';

export function ProfileActions({
    linkId,
    mayOwn,
    handle,
    receiveMessages
}: {
    handle: string;
    linkId: string;
    mayOwn: boolean;
    receiveMessages: boolean;
}) {
    const t = useTranslations('covers');
    const common = useTranslations('common');
    const locale = useLocale();
    const origin = usePublicOrigin();
    const owner = useQuery({ ...profileQuery, enabled: mayOwn, retry: false });
    const [dialog, setDialog] = useState(false);
    const publicPath = '/' + encodeURIComponent(handle);
    const url = new URL(publicPath, origin).href;
    async function share() {
        if (receiveMessages) {
            setDialog(true);
            return;
        }
        try {
            if (navigator.share && (!navigator.canShare || navigator.canShare({ url }))) {
                await navigator.share({ url });
            } else {
                await navigator.clipboard.writeText(url);
                toast.success(common('copied'));
            }
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'AbortError')) {
                try {
                    await navigator.clipboard.writeText(url);
                    toast.success(common('copied'));
                } catch {
                    toast.error(common('offlineAction'));
                }
            }
        }
    }

    return (
        <>
            <button className="button secondary" type="button" onClick={() => void share()}>
                <Share2 size={16} />
                <span className="action-label">{t('share')}</span>
            </button>
            {mayOwn && owner.data?.publicLinkId === linkId && (
                <Link className="button secondary" href={`/${locale}/app/settings`}>
                    <Pencil size={16} />
                    <span className="action-label">{t('edit')}</span>
                </Link>
            )}
            {dialog && (
                <CardShareDialog
                    title={t('share')}
                    initialFormat="landscape"
                    initialMode="system"
                    source={'/' + locale + '/card' + publicPath}
                    url={url}
                    caption={label(anonymousCard.question, locale)}
                    onClose={() => setDialog(false)}
                />
            )}
        </>
    );
}
