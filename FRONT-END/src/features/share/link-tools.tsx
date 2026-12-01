'use client';

import Image from 'next/image';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Copy, Download, QrCode, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Loading } from '@/components/feedback';
import { brandColor } from '@/lib/brand-assets';

/** A link as people type it: no protocol. Copying and sharing still use the full URL. */
export const displayUrl = (url: string) => url.replace(/^https?:\/\//, '');

/** Copy, native share and QR code for a public link. Key it by URL to reset the QR panel. */
export function LinkTools({ url, children }: { url: string; children?: React.ReactNode }) {
    const t = useTranslations('share');
    const common = useTranslations('common');
    const [qrOpen, setQrOpen] = useState(false);
    const qr = useQuery({
        queryKey: ['private', 'qr', url],
        enabled: qrOpen,
        queryFn: async () =>
            (await import('qrcode')).default.toDataURL(url, {
                width: 320,
                margin: 3,
                errorCorrectionLevel: 'M',
                color: { dark: brandColor, light: '#ffffff' }
            }),
        staleTime: Infinity
    });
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
        <>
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
            {children}
            {qrOpen && (
                <div className="qr-panel">
                    {qr.isPending ? (
                        <Loading />
                    ) : qr.isError ? (
                        <p role="alert">{t('qrError')}</p>
                    ) : (
                        <>
                            <Image src={qr.data} width={224} height={224} alt={t('qrAlt')} unoptimized />
                            <a className="button secondary" href={qr.data} download="roastruth-qr.png">
                                <Download size={18} />
                                {t('download')}
                            </a>
                        </>
                    )}
                </div>
            )}
        </>
    );
}
