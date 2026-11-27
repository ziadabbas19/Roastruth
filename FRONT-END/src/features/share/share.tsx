'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Download, ExternalLink, Link2, QrCode, RefreshCw, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { regenerateLink } from '@/lib/api';
import { profileKey, profileQuery } from '@/lib/queries';

export default function SharePage() {
    const t = useTranslations('share');
    const common = useTranslations('common');
    const locale = useLocale();
    const client = useQueryClient();
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const [qrOpen, setQrOpen] = useState(false);
    const id = account.data?.publicLinkId;
    const url = () => new URL('/send/' + id, window.location.origin).toString();
    const regenerate = useMutation({
        mutationFn: regenerateLink,
        onSuccess(profile) {
            client.setQueryData(profileKey, profile);
            setConfirm(false);
            setQrOpen(false);
        }
    });
    const qr = useQuery({
        queryKey: ['private', 'qr', id],
        enabled: Boolean(id && qrOpen),
        queryFn: async () =>
            (await import('qrcode')).default.toDataURL(url(), {
                width: 320,
                margin: 3,
                errorCorrectionLevel: 'M',
                color: { dark: '#101828', light: '#ffffff' }
            }),
        staleTime: Infinity
    });
    if (!account.data || !id) return <Loading block />;
    const path = '/send/' + id;
    async function copy() {
        try {
            await navigator.clipboard.writeText(url());
            toast.success(common('copied'));
        } catch {
            toast.error(common('unexpected'));
        }
    }
    async function nativeShare() {
        if (!navigator.share) return copy();
        try {
            await navigator.share({ title: 'Roastruth', url: url() });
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
                <Link className="share-url" href={path} target="_blank" rel="noopener noreferrer" dir="ltr">
                    {path}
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
            <div className="button-row">
                {account.data.profilePublic && (
                    <Link className="button secondary" href={`/${locale}/profile/${id}`}>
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
