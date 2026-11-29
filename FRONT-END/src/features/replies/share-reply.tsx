'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDown, Maximize2, X } from 'lucide-react';
import { Modal } from '@/components/modal';
import { Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { qaPath } from '@/features/share/qa-share';
import { ShareActions, type ShareMode } from '@/features/share/share-actions';
import { renderCard, type ImageOptions } from './card-image';
import {
    contrastingInk,
    imageSizes,
    palettes,
    surfaces,
    templates,
    type CardColors,
    type CardTemplate,
    type ImageSize,
    type PaletteName
} from './card-templates';
import { FormatPicker, PaletteControls, StudioSwitch, TemplatePicker } from './studio-controls';

export function ShareReply({
    question,
    answer,
    profile,
    avatar,
    publicId,
    structured,
    onPublish,
    onClose
}: {
    question: string;
    answer: string;
    profile: { username: string; displayName: string | null; publicLinkId: string; publicHandle: string };
    avatar?: string;
    publicId: string | null;
    structured?: boolean;
    onPublish?: () => void;
    onClose: () => void;
}) {
    const t = useTranslations('replySharing');
    const reply = useTranslations('reply');
    const common = useTranslations('common');
    const locale = useLocale();
    const origin = usePublicOrigin();
    const [size, setSize] = useState<ImageSize>('square');
    const [template, setTemplate] = useState<CardTemplate>('signature');
    const [palette, setPalette] = useState<PaletteName>();
    const [custom, setCustom] = useState<Partial<CardColors>>({});
    const [showAvatar, setShowAvatar] = useState(Boolean(avatar));
    const [showName, setShowName] = useState(true);
    const [showUsername, setShowUsername] = useState(true);
    const [showUrl, setShowUrl] = useState(true);
    const [showMessageUrl, setShowMessageUrl] = useState(false);
    const [showBrand, setShowBrand] = useState(true);
    const [showQr, setShowQr] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenButton = useRef<HTMLButtonElement>(null);
    const [mode, setMode] = useState<ShareMode>();
    const [page, setPage] = useState(0);
    const [rendered, setRendered] = useState<{
        options: ImageOptions;
        page: number;
        index: number;
        total: number;
        file?: File;
        url?: string;
    }>();
    const messagingUrl = `${origin}/${encodeURIComponent(profile.publicHandle)}`;
    const publicUrl = publicId ? origin + qaPath(locale, publicId) : null;
    const activePalette = palette ?? templates[template].palette;
    const { background, accent, ink } = { ...palettes[activePalette], ...custom };
    const questionLabel = structured ? t('structuredQuestion') : reply('question');
    const answerLabel = reply('answer');
    const continuedLabel = t('continued');

    const options = useMemo<ImageOptions>(
        () => ({
            size,
            template,
            background,
            accent,
            ink,
            question,
            answer,
            questionLabel,
            answerLabel,
            continuedLabel,
            direction: locale === 'ar' ? 'rtl' : 'ltr',
            avatar: showAvatar ? avatar : undefined,
            displayName: showName ? (profile.displayName ?? undefined) : undefined,
            username: showUsername ? profile.username : undefined,
            hideBrand: !showBrand,
            publicUrl: showUrl ? (publicUrl ?? undefined) : undefined,
            messagingUrl: showMessageUrl ? messagingUrl : undefined,
            qrUrl: showQr ? messagingUrl : undefined
        }),
        [
            size,
            template,
            background,
            accent,
            ink,
            question,
            answer,
            questionLabel,
            answerLabel,
            continuedLabel,
            locale,
            showAvatar,
            avatar,
            showName,
            profile.displayName,
            showUsername,
            profile.username,
            showUrl,
            showMessageUrl,
            showBrand,
            publicUrl,
            showQr,
            messagingUrl
        ]
    );

    useEffect(() => {
        let active = true;
        let url: string | undefined;
        void renderCard(options, page)
            .then((result) => {
                if (!active) return;
                url = URL.createObjectURL(result.file);
                setRendered({ options, page, ...result, url });
            })
            .catch(() => {
                if (active) setRendered({ options, page, index: 0, total: 0 });
            });
        return () => {
            active = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [options, page]);

    const current = rendered?.options === options ? rendered : undefined;
    const ready = current?.page === page ? current : undefined;
    const pageIndex = ready?.index ?? page;
    const file = ready?.file;
    const [width, height] = imageSizes[size];
    const colors = surfaces(template, options);
    const adjusted = Object.values(colors).some((surface) => contrastingInk(surface, ink) !== ink);

    function closeFullscreen() {
        setFullscreen(false);
        requestAnimationFrame(() => fullscreenButton.current?.focus({ preventScroll: true }));
    }

    function chooseSize(format: ImageSize) {
        setSize(format);
        setPage(0);
        if (format !== 'story' && (mode === 'instagram' || mode === 'snapchat')) setMode(undefined);
    }

    function chooseMode(target: ShareMode) {
        setMode(target);
        if (target === 'instagram' || target === 'snapchat') chooseSize('story');
    }

    const preview = file ? (
        // The preview and download both reference the same local, full-resolution PNG.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={ready.url} width={width} height={height} alt={t('preview')} />
    ) : ready?.total === 0 ? (
        <p className="notice error-notice" role="alert">
            {t('renderFailed')}
        </p>
    ) : (
        <Loading block />
    );
    const pagination = current && current.total > 1 && (
        <div className="button-row studio-pagination">
            <button
                type="button"
                className="button secondary small"
                disabled={pageIndex === 0}
                onClick={() => setPage(pageIndex - 1)}
            >
                {t('previous')}
            </button>
            <span role="status">{t('page', { page: pageIndex + 1, total: current.total })}</span>
            <button
                type="button"
                className="button secondary small"
                disabled={pageIndex + 1 >= current.total}
                onClick={() => setPage(pageIndex + 1)}
            >
                {t('next')}
            </button>
        </div>
    );

    return (
        <>
            <Modal
                title={t('title')}
                onClose={onClose}
                className="sharing-studio"
                headerAction={
                    <button
                        className="icon-button"
                        type="button"
                        aria-label={common('close')}
                        onClick={onClose}
                    >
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
                            <button
                                className="icon-button"
                                type="button"
                                aria-label={t('fullPreview')}
                                title={t('fullPreview')}
                                ref={fullscreenButton}
                                disabled={!current?.file}
                                onClick={() => setFullscreen(true)}
                            >
                                <Maximize2 size={19} aria-hidden="true" />
                            </button>
                        </div>
                        <div className="studio-stage" aria-busy={!ready}>
                            {preview}
                        </div>
                        {pagination}
                    </section>

                    <div className="studio-controls">
                        <ShareActions
                            mode={mode}
                            onMode={chooseMode}
                            image={file && ready.url ? { file, url: ready.url } : undefined}
                            url={publicUrl ?? undefined}
                            caption={question}
                            messagingUrl={messagingUrl}
                            onPublish={onPublish}
                            reply
                            instagramReady={size === 'story'}
                        />
                        <section className="studio-design">
                            <TemplatePicker
                                value={template}
                                onChange={(name) => {
                                    setTemplate(name);
                                    setPage(0);
                                }}
                            />
                            <FormatPicker value={size} onChange={chooseSize} />
                        </section>
                        <PaletteControls
                            palette={activePalette}
                            colors={options}
                            custom={Boolean(palette || Object.keys(custom).length)}
                            adjusted={adjusted}
                            onPalette={(name) => {
                                setPalette(name);
                                setCustom({});
                            }}
                            onColor={(field, value) =>
                                setCustom((current) => ({ ...current, [field]: value }))
                            }
                            onReset={() => {
                                setPalette(undefined);
                                setCustom({});
                            }}
                        />
                        <details className="studio-section">
                            <summary>
                                {t('cardDetails')}
                                <ChevronDown size={17} aria-hidden="true" />
                            </summary>
                            <div className="studio-details">
                                {avatar && (
                                    <StudioSwitch
                                        label={t('avatar')}
                                        checked={showAvatar}
                                        onChange={setShowAvatar}
                                    />
                                )}
                                {profile.displayName && (
                                    <StudioSwitch
                                        label={t('displayName')}
                                        checked={showName}
                                        onChange={setShowName}
                                    />
                                )}
                                <StudioSwitch
                                    label={t('username')}
                                    checked={showUsername}
                                    onChange={setShowUsername}
                                />
                                <StudioSwitch
                                    label={t('branding')}
                                    checked={showBrand}
                                    onChange={setShowBrand}
                                />
                                {publicUrl && (
                                    <StudioSwitch
                                        label={t('replyLink')}
                                        checked={showUrl}
                                        onChange={setShowUrl}
                                    />
                                )}
                                <StudioSwitch
                                    label={t('messagingLink')}
                                    checked={showMessageUrl}
                                    onChange={setShowMessageUrl}
                                />
                                <StudioSwitch label={t('qr')} checked={showQr} onChange={setShowQr} />
                            </div>
                        </details>
                    </div>
                </div>
            </Modal>
            {fullscreen && (
                <Modal
                    title={t('fullPreview')}
                    className="studio-fullscreen"
                    onClose={closeFullscreen}
                    headerAction={
                        <button
                            className="icon-button"
                            type="button"
                            aria-label={common('close')}
                            onClick={closeFullscreen}
                        >
                            <X size={22} aria-hidden="true" />
                        </button>
                    }
                >
                    <div className="studio-stage" aria-busy={!ready}>
                        {preview}
                    </div>
                    {pagination}
                </Modal>
            )}
        </>
    );
}
