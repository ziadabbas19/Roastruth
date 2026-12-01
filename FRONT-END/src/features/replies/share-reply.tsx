'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDown, Maximize2, X } from 'lucide-react';
import { Modal } from '@/components/modal';
import { Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { messagePath } from '@/lib/links';
import { qaPath } from '@/features/share/qa-share';
import { qaAnswerLabel, qaDomain } from '@/features/share/qa-layout';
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
    /** publicHandle is null while a custom message link keeps it off public pages. */
    profile: {
        username: string;
        displayName: string | null;
        publicLinkId: string;
        publicHandle: string | null;
    };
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
    const [showDomain, setShowDomain] = useState(true);
    const [showBrand, setShowBrand] = useState(true);
    const [showQr, setShowQr] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenButton = useRef<HTMLButtonElement>(null);
    const [mode, setMode] = useState<ShareMode>();
    const [rendered, setRendered] = useState<{ options: ImageOptions; file?: File; url?: string }>();
    const messagingUrl = profile.publicHandle ? origin + messagePath(profile.publicHandle) : undefined;
    const publicUrl = publicId ? origin + qaPath(locale, publicId) : null;
    const activePalette = palette ?? templates[template].palette;
    const { background, accent, ink } = { ...palettes[activePalette], ...custom };
    const questionLabel = structured ? t('structuredQuestion') : reply('question');
    const shownName = (showName && profile.displayName) || (showUsername ? '@' + profile.username : '');
    const answerLabel = shownName ? qaAnswerLabel(reply.raw('answeredBy'), shownName) : reply('answer');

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
            direction: locale === 'ar' ? 'rtl' : 'ltr',
            avatar: showAvatar ? avatar : undefined,
            displayName: showName ? (profile.displayName ?? undefined) : undefined,
            username: showUsername ? profile.username : undefined,
            hideBrand: !showBrand,
            domain: showDomain ? qaDomain(origin) : undefined,
            qrUrl: showQr ? (messagingUrl ?? publicUrl ?? undefined) : undefined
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
            locale,
            showAvatar,
            avatar,
            showName,
            profile.displayName,
            showUsername,
            profile.username,
            showDomain,
            origin,
            showBrand,
            showQr,
            messagingUrl,
            publicUrl
        ]
    );

    useEffect(() => {
        let active = true;
        let url: string | undefined;
        void renderCard(options)
            .then((file) => {
                if (!active) return;
                url = URL.createObjectURL(file);
                setRendered({ options, file, url });
            })
            .catch(() => {
                if (active) setRendered({ options });
            });
        return () => {
            active = false;
            if (url) URL.revokeObjectURL(url);
        };
    }, [options]);

    const ready = rendered?.options === options ? rendered : undefined;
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
    ) : ready ? (
        <p className="notice error-notice" role="alert">
            {t('renderFailed')}
        </p>
    ) : (
        <Loading block />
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
                                disabled={!file}
                                onClick={() => setFullscreen(true)}
                            >
                                <Maximize2 size={19} aria-hidden="true" />
                            </button>
                        </div>
                        <div className="studio-stage" aria-busy={!ready}>
                            {preview}
                        </div>
                    </section>

                    <div className="studio-controls">
                        <ShareActions
                            mode={mode}
                            onMode={chooseMode}
                            image={file && ready?.url ? { file, url: ready.url } : undefined}
                            url={publicUrl ?? undefined}
                            caption={question}
                            messagingUrl={messagingUrl}
                            onPublish={onPublish}
                            reply
                            instagramReady={size === 'story'}
                        />
                        <section className="studio-design">
                            <TemplatePicker value={template} onChange={setTemplate} />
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
                                <StudioSwitch
                                    label={t('siteAddress')}
                                    checked={showDomain}
                                    onChange={setShowDomain}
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
                </Modal>
            )}
        </>
    );
}
