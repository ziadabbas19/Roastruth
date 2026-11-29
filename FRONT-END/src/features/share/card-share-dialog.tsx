'use client';

import { useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { X } from 'lucide-react';
import { Modal } from '@/components/modal';
import { Loading } from '@/components/feedback';
import { FormatPicker } from '@/features/replies/studio-controls';
import { imageSizes } from '@/features/replies/card-templates';
import { cardArtwork, type Format } from '@/features/studio/card';
import { useCardFile } from './card-file';
import { ShareActions, type ShareMode } from './share-actions';

export function CardShareDialog({
    title,
    initialFormat,
    initialMode,
    source,
    revision,
    pendingDesign,
    url,
    caption,
    draft,
    draftFailed,
    children,
    onClose
}: {
    title: string;
    initialFormat: Format;
    initialMode?: ShareMode;
    source?: string;
    revision?: string;
    pendingDesign?: boolean;
    url?: string;
    caption: string;
    draft?: Omit<Parameters<typeof cardArtwork>[0], 'format' | 'locale'>;
    draftFailed?: boolean;
    children?: ReactNode;
    onClose: () => void;
}) {
    const t = useTranslations('replySharing');
    const social = useTranslations('socialSharing');
    const common = useTranslations('common');
    const locale = useLocale();
    const [mode, setMode] = useState(initialMode);
    const [format, setFormat] = useState<Format>(
        initialMode === 'instagram' || initialMode === 'snapchat'
            ? 'story'
            : initialMode === 'x'
              ? 'landscape'
              : initialFormat
    );
    const artwork = !source && draft ? cardArtwork({ ...draft, format, locale }) : undefined;
    const { image, failed } = useCardFile(
        source ? source + '?format=' + format : undefined,
        artwork,
        format,
        revision
    );
    const [width, height] = imageSizes[format];

    function chooseFormat(next: Format) {
        setFormat(next);
        if ((mode === 'instagram' || mode === 'snapchat') && next !== 'story') setMode(undefined);
    }

    return (
        <Modal
            title={title}
            className="sharing-studio"
            onClose={onClose}
            headerAction={
                <button className="icon-button" type="button" onClick={onClose} aria-label={common('close')}>
                    <X size={20} aria-hidden="true" />
                </button>
            }
        >
            <div className="studio-layout">
                <section className="studio-preview" aria-label={t('canvas')}>
                    <div className="studio-preview-heading">
                        <div>
                            <h3>{t('canvas')}</h3>
                            <span dir="ltr">
                                {width} × {height} px
                            </span>
                        </div>
                    </div>
                    <div className="studio-stage" aria-busy={!image && !failed && !draftFailed}>
                        {image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={image.url} alt={social('cardPreview')} width={width} height={height} />
                        ) : failed || draftFailed ? (
                            <p className="notice error-notice" role="alert">
                                {t('renderFailed')}
                            </p>
                        ) : (
                            <Loading />
                        )}
                    </div>
                </section>
                <div className="studio-controls">
                    <ShareActions
                        mode={mode}
                        onMode={(target) => {
                            setMode(target);
                            if (target === 'x') setFormat('landscape');
                            if (target === 'instagram' || target === 'snapchat') setFormat('story');
                        }}
                        image={image}
                        caption={caption}
                        url={url}
                        xPending={pendingDesign}
                    />
                    {children}
                    <FormatPicker
                        value={format}
                        formats={['story', 'square', 'landscape']}
                        onChange={(next) => {
                            if (next !== 'portrait') chooseFormat(next);
                        }}
                    />
                </div>
            </div>
        </Modal>
    );
}
