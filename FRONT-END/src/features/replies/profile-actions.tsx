'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Pencil, Share2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import { usePublicOrigin } from '@/components/providers';
import { profileQuery } from '@/lib/queries';

export function ProfileActions({
    linkId,
    mayOwn,
    handle
}: {
    handle: string;
    linkId: string;
    mayOwn: boolean;
}) {
    const t = useTranslations('covers');
    const common = useTranslations('common');
    const locale = useLocale();
    const origin = usePublicOrigin();
    const owner = useQuery({ ...profileQuery, enabled: mayOwn, retry: false });
    async function share() {
        const url = new URL(`/${encodeURIComponent(handle)}`, origin).href;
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
                {t('share')}
            </button>
            {mayOwn && owner.data?.publicLinkId === linkId && (
                <Link className="button secondary" href={`/${locale}/app/settings`}>
                    <Pencil size={16} />
                    {t('edit')}
                </Link>
            )}
        </>
    );
}
