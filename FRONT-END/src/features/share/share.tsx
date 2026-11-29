'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Link2, QrCode, RefreshCw, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { brandColor } from '@/lib/brand-assets';
import { regenerateLink } from '@/lib/api';
import { profileKey, profileQuery } from '@/lib/queries';
import { ShareDestinations, type ShareMode } from './share-actions';
import { PersonalShareDialog } from './personal-share-dialog';

export default function SharePage() {
    const t = useTranslations('share');
    const common = useTranslations('common');
    const origin = usePublicOrigin();
    const client = useQueryClient();
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const [qrOpen, setQrOpen] = useState(false);
    const [destination, setDestination] = useState<ShareMode>();
    const id = account.data?.publicLinkId;
    const url = id ? new URL('/' + encodeURIComponent(account.data!.publicHandle), origin).href : '';
    const regenerate = useMutation({
        mutationFn: regenerateLink,
        onSuccess(profile) {
            client.setQueryData(profileKey, profile);
            setConfirm(false);
            setQrOpen(false);
        }
    });
    const qr = useQuery({
        queryKey: ['private', 'qr', url],
        enabled: Boolean(id && qrOpen),
        queryFn: async () =>
            (await import('qrcode')).default.toDataURL(url, {
                width: 320,
                margin: 3,
                errorCorrectionLevel: 'M',
                color: { dark: brandColor, light: '#ffffff' }
            }),
        staleTime: Infinity
    });
    if (!account.data || !id) return <Loading block />;
    async function copy() {
        try {
            await navigator.clipboard.writeText(url);
            toast.success(common('copied'));
        } catch {
            toast.error(common('unexpected'));
        }
    }
    async function nativeShare() {
        const data = { title: 'Roastruth', url };
        try {
            if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) return copy();
            await navigator.share(data);
        } catch (error) {
            if (!(error instanceof DOMException && error.name === 'AbortError'))
                toast.error(common('unexpected'));
        }
    }
    return (
        <div className="app-flow narrow-flow">
            <header className="page-heading">
                <h1>{t('title')}</h1>
                <p>{t('body')}</p>
            </header>
            <section className="panel share-panel">
                <span className="line-icon">
                    <Link2 size={24} />
                </span>
                <Link className="share-url" href={url} target="_blank" rel="noopener noreferrer" dir="ltr">
                    <span>{url}</span>
                    <ExternalLink size={16} />
                </Link>
                <div className="button-row">
                    <button type="button" className="button primary" onClick={() => void copy()}>
                        <Copy size={18} />
                        {t('copy')}
                    </button>
                    <button type="button" className="button secondary" onClick={() => void nativeShare()}>
                        <Share2 size={18} />
                        {t('native')}
                    </button>
                    <button
                        type="button"
                        className="button secondary"
                        aria-expanded={qrOpen}
                        onClick={() => setQrOpen(!qrOpen)}
                    >
                        <QrCode size={18} />
                        {t('qr')}
                    </button>
                </div>
                {account.data.receiveMessages && <ShareDestinations onMode={setDestination} />}
                {qrOpen && (
                    <div className="qr-panel">
                        {qr.isPending ? (
                            <Loading />
                        ) : qr.isError ? (
                            <p role="alert">{t('qrError')}</p>
                        ) : (
                            qr.data && (
                                <>
                                    <Image
                                        src={qr.data}
                                        width={224}
                                        height={224}
                                        alt={t('qrAlt')}
                                        unoptimized
                                    />
                                    <a
                                        className="button secondary"
                                        href={qr.data}
                                        download="roastruth-qr.png"
                                    >
                                        <Download size={18} />
                                        {t('download')}
                                    </a>
                                </>
                            )
                        )}
                    </div>
                )}
            </section>
            {destination && account.data.receiveMessages && (
                <PersonalShareDialog
                    profile={account.data}
                    url={url}
                    mode={destination}
                    onClose={() => setDestination(undefined)}
                />
            )}
            <div className="button-row">
                {account.data.profilePublic && (
                    <Link className="button secondary" href={url}>
                        {t('profile')}
                        <ExternalLink size={16} />
                    </Link>
                )}
                <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                        regenerate.reset();
                        setConfirm(true);
                    }}
                >
                    <RefreshCw size={17} />
                    {t('regenerate')}
                </button>
            </div>
            {confirm && (
                <Confirm
                    title={t('regenerateTitle')}
                    body={t('regenerateBody')}
                    action={t('regenerate')}
                    busy={regenerate.isPending}
                    error={regenerate.isError ? <Failure error={regenerate.error} /> : undefined}
                    onClose={() => setConfirm(false)}
                    onConfirm={() => regenerate.mutate()}
                />
            )}
        </div>
    );
}
