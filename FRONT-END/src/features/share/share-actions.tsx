'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Copy, Download, Link2, Share2 } from 'lucide-react';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { SocialIcon } from '@/components/social-icon';
import { canShareImage, shareImageFile, sharePublicLink, xCaption, xIntent } from './share-data';

const destinations = [
    { mode: 'instagram', icon: 'instagramUrl', label: 'instagram' },
    { mode: 'x', icon: 'xUrl', label: 'postX' },
    { mode: 'snapchat', icon: 'snapchatUrl', label: 'snapchat' },
    { mode: 'whatsapp', icon: 'whatsapp', label: 'whatsapp' }
] as const;
export type ShareMode = (typeof destinations)[number]['mode'] | 'system';
export type ShareImage = { file: File; url: string };

export function ShareDestinations({ mode, onMode }: { mode?: ShareMode; onMode: (mode: ShareMode) => void }) {
    const t = useTranslations('socialSharing');
    return (
        <div className="social-share-destinations">
            {destinations.map((target) => (
                <button
                    key={target.mode}
                    type="button"
                    className="button secondary"
                    aria-pressed={mode === undefined ? undefined : mode === target.mode}
                    onClick={() => onMode(target.mode)}
                >
                    <SocialIcon field={target.icon} /> {t(target.label)}
                </button>
            ))}
        </div>
    );
}

export function ShareActions({
    mode,
    onMode,
    image,
    url,
    caption,
    question,
    messagingUrl,
    onPublish,
    reply,
    xPending,
    instagramReady = true
}: {
    mode?: ShareMode;
    onMode: (mode: ShareMode) => void;
    image?: ShareImage;
    url?: string;
    caption: string;
    question?: string;
    messagingUrl?: string;
    onPublish?: () => void;
    reply?: boolean;
    xPending?: boolean;
    instagramReady?: boolean;
}) {
    const t = useTranslations('socialSharing');
    const legacy = useTranslations('replySharing');
    const common = useTranslations('common');
    const [includeQuestion, setIncludeQuestion] = useState(false);
    const [note, setNote] = useState('');
    const [confirm, setConfirm] = useState(false);
    const [status, setStatus] = useState<'unsupported' | 'cancelled' | 'failed'>();
    const [manualCopy, setManualCopy] = useState('');
    const sharing = useRef(false);
    // Keep the reply first so truncation never prioritizes the question over the answer.
    const text = [caption, includeQuestion ? question : undefined, note.trim()].filter(Boolean).join('\n\n');
    const post = xCaption(text);
    const withUrl = (value: string) => (url ? value + '\n' + url : value);
    const privateReply = reply && !url;
    const fileReady = Boolean(image) && (mode !== 'instagram' || instagramReady);
    const shareCaption =
        mode === 'x' && url && !xPending
            ? withUrl(post)
            : (mode === 'whatsapp' || mode === 'system') && url
              ? withUrl(text)
              : undefined;
    const shareLabel = shareCaption ? t('shareXImage') : legacy('native');
    const xAvailable = mode !== 'x' || Boolean(url && !xPending);
    const whatsappUrl =
        url && 'https://web.whatsapp.com/send?' + new URLSearchParams({ text: withUrl(text) });

    async function copy(value: string) {
        try {
            await navigator.clipboard.writeText(value);
            setManualCopy('');
            toast.success(common('copied'));
        } catch {
            setManualCopy(value);
        }
    }

    async function invokeShare() {
        if (!image || !fileReady || sharing.current) return;
        setConfirm(false);
        sharing.current = true;
        const outcome = await shareImageFile(image.file, shareCaption);
        sharing.current = false;
        setStatus(outcome === 'shared' ? undefined : outcome);
    }

    function share() {
        if (privateReply && image && !canShareImage(image.file)) setStatus('unsupported');
        else if (privateReply) setConfirm(true);
        else void invokeShare();
    }

    function select(target: ShareMode) {
        setStatus(undefined);
        setManualCopy('');
        onMode(target);
    }

    return (
        <section className="social-share-actions" aria-label={legacy('platforms')}>
            <ShareDestinations mode={mode} onMode={select} />
            {mode === 'instagram' && (
                <p className="fine-print">
                    {t('instagramHelp')} {url && t('stickerHelp')}
                </p>
            )}
            {mode === 'snapchat' && (
                <>
                    {url && (
                        <button
                            type="button"
                            className="button primary"
                            onClick={() => void sharePublicLink({ url, text }, () => copy(url))}
                        >
                            <Link2 size={17} aria-hidden="true" /> {t('shareLink')}
                        </button>
                    )}
                    <p className="fine-print">{legacy('snapchatHelp')}</p>
                </>
            )}
            {mode === 'whatsapp' && (
                <>
                    {whatsappUrl && (
                        <a
                            className="button secondary"
                            href={whatsappUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <SocialIcon field="whatsapp" /> {t('openWhatsApp')}
                        </a>
                    )}
                    <p className="fine-print">{t('whatsappHelp')}</p>
                </>
            )}
            {mode === 'x' && xPending && <p className="fine-print">{t('saveForX')}</p>}
            {mode === 'x' && !url && !reply && <p className="fine-print">{t('publishForX')}</p>}
            {mode === 'x' && url && !xPending && (
                <>
                    {question && (
                        <label className="check-field">
                            <input
                                type="checkbox"
                                checked={includeQuestion}
                                onChange={(event) => setIncludeQuestion(event.target.checked)}
                            />
                            {t('includeQuestion')}
                        </label>
                    )}
                    <a
                        className="button primary"
                        href={xIntent(post, url)}
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        <SocialIcon field="xUrl" />
                        {t('openX')}
                    </a>
                    <p className="fine-print">{t('xHelp')}</p>
                </>
            )}
            {privateReply && (
                <div className="social-share-privacy">
                    <p className="fine-print">{t('privateLink')}</p>
                    {onPublish && (
                        <button className="button secondary small" type="button" onClick={onPublish}>
                            {t('publishReply')}
                        </button>
                    )}
                </div>
            )}
            {xAvailable && (mode || reply) && (
                <button className="button secondary" type="button" disabled={!fileReady} onClick={share}>
                    <Share2 size={17} aria-hidden="true" />
                    {shareLabel}
                </button>
            )}
            {status && (
                <p className="fine-print" role="status">
                    {status === 'unsupported'
                        ? legacy('nativeHelp')
                        : status === 'failed'
                          ? legacy('shareFailed')
                          : t('cancelled')}
                </p>
            )}
            <div className="social-share-utilities">
                {url && mode !== 'snapchat' && (
                    <button
                        className="quiet-button"
                        type="button"
                        onClick={() =>
                            void sharePublicLink({ url, text: mode === 'x' ? post : text }, () => copy(url))
                        }
                    >
                        <Share2 size={17} aria-hidden="true" /> {t('shareLink')}
                    </button>
                )}
                {image && (
                    <a className="quiet-button" href={image.url} download={image.file.name}>
                        <Download size={17} aria-hidden="true" />
                        {legacy('download')}
                    </a>
                )}
                {url && (
                    <button className="quiet-button" type="button" onClick={() => void copy(url)}>
                        <Link2 size={17} aria-hidden="true" />
                        {mode === 'instagram'
                            ? t('copySticker')
                            : reply
                              ? legacy('copyReply')
                              : t('copyLink')}
                    </button>
                )}
                <button
                    className="quiet-button"
                    type="button"
                    onClick={() => void copy(withUrl(mode === 'x' ? post : text))}
                >
                    <Copy size={17} aria-hidden="true" />
                    {t('copyCaption')}
                </button>
            </div>
            {manualCopy && (
                <label className="field">
                    {t('manualCopy')}
                    <textarea
                        dir="auto"
                        rows={3}
                        readOnly
                        value={manualCopy}
                        onFocus={(event) => event.currentTarget.select()}
                    />
                </label>
            )}
            <details className="studio-section social-share-more">
                <summary>
                    {t('more')}
                    <ChevronDown size={17} aria-hidden="true" />
                </summary>
                <div className="social-share-utilities">
                    {!xAvailable && (
                        <button className="quiet-button" type="button" disabled={!image} onClick={share}>
                            <Share2 size={17} aria-hidden="true" />
                            {legacy('native')}
                        </button>
                    )}
                    <button className="quiet-button" type="button" onClick={() => select('system')}>
                        <Share2 size={17} aria-hidden="true" />
                        {t('system')}
                    </button>
                    {url && (
                        <a
                            className="quiet-button"
                            href={'https://www.facebook.com/sharer/sharer.php?u=' + encodeURIComponent(url)}
                            target="_blank"
                            rel="noopener noreferrer"
                        >
                            <SocialIcon field="facebookUrl" /> Facebook
                        </a>
                    )}
                    {messagingUrl && (
                        <button
                            className="quiet-button"
                            type="button"
                            onClick={() => void copy(messagingUrl)}
                        >
                            <Link2 size={17} aria-hidden="true" /> {legacy('copyMessage')}
                        </button>
                    )}
                </div>
                {mode === 'x' && url && question && (
                    <label className="field studio-section-body">
                        {t('addNote')}
                        <input
                            dir="auto"
                            maxLength={256}
                            value={note}
                            onChange={(event) => setNote(event.target.value)}
                        />
                    </label>
                )}
            </details>
            {reply && <p className="fine-print">{t('externalReply')}</p>}
            {confirm && (
                <Confirm
                    title={legacy('privateTitle')}
                    body={legacy('privateHelp')}
                    action={shareLabel}
                    onClose={() => setConfirm(false)}
                    onConfirm={() => void invokeShare()}
                />
            )}
        </section>
    );
}
