'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ChevronDown, Copy, Download, Maximize2, Share2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Modal } from '@/components/modal';
import { Confirm } from '@/components/confirm';
import { platforms, SocialIcon } from '@/components/social-icon';
import { Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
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

const platformFields = ['facebookUrl', 'xUrl', 'instagramUrl', 'snapchatUrl'] as const;
type Platform = (typeof platformFields)[number];

export function ShareReply({
    question,
    answer,
    profile,
    avatar,
    publicId,
    onClose
}: {
    question: string;
    answer: string;
    profile: { username: string; displayName: string | null; publicLinkId: string; publicHandle: string };
    avatar?: string;
    publicId: string | null;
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
    const [showUrl, setShowUrl] = useState(false);
    const [showQr, setShowQr] = useState(false);
    const [shareText, setShareText] = useState(t('defaultText'));
    const [confirm, setConfirm] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const fullscreenButton = useRef<HTMLButtonElement>(null);
    const [target, setTarget] = useState<Platform>();
    const [deviceUnavailable, setDeviceUnavailable] = useState(false);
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
    const publicUrl = publicId ? `${origin}/${locale}/reply/${publicId}` : null;
    const activePalette = palette ?? templates[template].palette;
    const { background, accent, ink } = { ...palettes[activePalette], ...custom };
    const questionLabel = reply('question');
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
            messagingUrl: showUrl ? messagingUrl : undefined,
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
    const data = file ? { files: [file], title: 'Roastruth' } : null;
    const [width, height] = imageSizes[size];
    const colors = surfaces(template, options);
    const adjusted = Object.values(colors).some((surface) => contrastingInk(surface, ink) !== ink);

    async function copy(value: string) {
        try {
            await navigator.clipboard.writeText(value);
            toast.success(common('copied'));
        } catch {
            toast.error(common('offlineAction'));
        }
    }

    function invokeShare() {
        if (!data) return;
        setConfirm(false);
        void navigator.share(data).catch((error: unknown) => {
            if (!(error instanceof DOMException && error.name === 'AbortError'))
                toast.error(t('shareFailed'));
        });
    }

    function shareImage() {
        if (!data) return;
        if (typeof navigator.share !== 'function' || !navigator.canShare?.(data)) {
            setDeviceUnavailable(true);
            return;
        }
        setDeviceUnavailable(false);
        if (!publicUrl) setConfirm(true);
        else invokeShare();
    }

    function closeFullscreen() {
        setFullscreen(false);
        requestAnimationFrame(() => fullscreenButton.current?.focus({ preventScroll: true }));
    }

    function chooseSize(format: ImageSize) {
        setSize(format);
        setPage(0);
    }

    function choosePlatform(platform: Platform) {
        setTarget(platform);
        setDeviceUnavailable(false);
        if (platform === 'instagramUrl' || platform === 'snapchatUrl') chooseSize('story');
    }

    const links = publicUrl
        ? {
              facebookUrl: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(publicUrl)}`,
              xUrl: `https://x.com/intent/tweet?${new URLSearchParams({ url: publicUrl, text: shareText })}`
          }
        : undefined;
    const platformHelp =
        target === 'instagramUrl'
            ? t('instagramHelp')
            : target === 'snapchatUrl'
              ? t('snapchatHelp')
              : target
                ? t('platformImageHelp', { platform: platforms[target].title })
                : null;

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
                        <div className="studio-preview-actions">
                            {file && (
                                <a className="button primary" href={ready.url} download={file.name}>
                                    <Download size={17} aria-hidden="true" />
                                    {t('download')}
                                </a>
                            )}
                            <button
                                className="button secondary"
                                type="button"
                                disabled={!file}
                                onClick={shareImage}
                            >
                                <Share2 size={17} aria-hidden="true" />
                                {t('native')}
                            </button>
                        </div>
                        {deviceUnavailable && (
                            <p className="fine-print" role="status">
                                {t('nativeHelp')}
                            </p>
                        )}
                        <section className="studio-sharing">
                            <h3>{t('platforms')}</h3>
                            <div className="studio-platforms">
                                {platformFields.map((field) => {
                                    const content = (
                                        <>
                                            <SocialIcon field={field} />
                                            <span>{platforms[field].title}</span>
                                        </>
                                    );
                                    if (links && (field === 'facebookUrl' || field === 'xUrl')) {
                                        return (
                                            <a
                                                className="studio-platform"
                                                key={field}
                                                href={links[field]}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                            >
                                                {content}
                                            </a>
                                        );
                                    }
                                    return (
                                        <button
                                            className="studio-platform"
                                            key={field}
                                            type="button"
                                            aria-pressed={target === field}
                                            onClick={() => choosePlatform(field)}
                                        >
                                            {content}
                                        </button>
                                    );
                                })}
                            </div>
                            {!publicUrl && <p className="fine-print">{t('noPublicLink')}</p>}
                            {platformHelp && (
                                <p className="studio-help" role="status">
                                    {platformHelp}
                                </p>
                            )}
                            {publicUrl && (
                                <details className="studio-custom">
                                    <summary>
                                        {t('xText')}
                                        <ChevronDown size={16} aria-hidden="true" />
                                    </summary>
                                    <label className="field">
                                        <span className="sr-only">{t('xText')}</span>
                                        <input
                                            dir="auto"
                                            value={shareText}
                                            maxLength={256}
                                            onChange={(event) => setShareText(event.target.value)}
                                        />
                                    </label>
                                </details>
                            )}
                            <div className="button-row studio-links">
                                {publicUrl && (
                                    <button
                                        type="button"
                                        className="quiet-button"
                                        onClick={() => void copy(publicUrl)}
                                    >
                                        <Copy size={16} aria-hidden="true" />
                                        {t('copyReply')}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="quiet-button"
                                    onClick={() => void copy(messagingUrl)}
                                >
                                    <Copy size={16} aria-hidden="true" />
                                    {t('copyMessage')}
                                </button>
                            </div>
                            <p className="fine-print">{t('externalCopies')}</p>
                        </section>
                    </section>

                    <div className="studio-controls">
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
                                    label={t('messagingLink')}
                                    checked={showUrl}
                                    onChange={setShowUrl}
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
            {confirm && (
                <Confirm
                    title={t('privateTitle')}
                    body={t('privateHelp')}
                    action={t('native')}
                    onClose={() => setConfirm(false)}
                    onConfirm={invokeShare}
                />
            )}
        </>
    );
}
