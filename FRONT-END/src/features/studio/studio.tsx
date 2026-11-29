'use client';
import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import Image from 'next/image';
import { imageSizes } from '@/features/replies/card-templates';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, ExternalLink, Image as ImageIcon, QrCode, Share2, Unlink, X } from 'lucide-react';
import { toast } from 'sonner';
import { productApi, publicApi, avatarPath } from '@/lib/api';
import { profileQuery } from '@/lib/queries';
import { usePublicOrigin } from '@/components/providers';
import { Loading, Failure } from '@/components/feedback';
import { label, type Question, type Localized } from '@/features/library/types';
import { cardArtwork, logoFile, colors, initialDesign, type Design, type Prompt, type Format } from './card';
import { cardStyles, type CardStyle } from './styles';
import { Modal } from '@/components/modal';
import { Confirm } from '@/components/confirm';
import { sharePublicLink } from '@/features/share/share-data';
import { CardShareDialog } from '@/features/share/card-share-dialog';
import { ShareDestinations, type ShareMode } from '@/features/share/share-actions';
import { imageDataUrl, useCardFile } from '@/features/share/card-file';
type Kind = 'preset' | 'custom' | 'library';
export default function Studio() {
    const [mobileTemplates, setMobileTemplates] = useState(false);
    const [shareMode, setShareMode] = useState<ShareMode>();
    const [shareAfterPublish, setShareAfterPublish] = useState<ShareMode>();
    const social = useTranslations('socialSharing');
    const locale = useLocale(),
        ar = locale === 'ar',
        other = ar ? 'en' : 'ar',
        lang = ar ? 'ar' : 'en',
        args = useSearchParams(),
        client = useQueryClient(),
        origin = usePublicOrigin();
    const [inspector, setInspector] = useState<'prompt' | 'background' | 'type' | 'layout' | 'share'>(
        args.get('share') === '1' ? 'share' : 'prompt'
    );
    const [kind, setKind] = useState<Kind>(args.get('question') ? 'library' : 'preset'),
        [source, setSource] = useState(args.get('question') || args.get('preset') || 'anonymous'),
        [design, setDesign] = useState<Design>(initialDesign),
        [question, setQuestion] = useState<Localized>({}),
        [optionText, setOptionText] = useState(''),
        [secondOpts, setSecondOpts] = useState(''),
        [otherOption, setOtherOption] = useState(true),
        [format, setFormat] = useState<Format>('story'),
        [backgroundId, setBackground] = useState(''),
        [active, setActive] = useState(''),
        [qrOpen, setQr] = useState(false);
    const account = useQuery(profileQuery),
        handle = account.data?.publicHandle || '';
    const presets = useQuery({
        queryKey: ['presets'],
        queryFn: async () => (await publicApi.get<(Question & { palette: string })[]>('/studio/presets')).data
    });
    const library = useQuery({
        queryKey: ['library-question', source],
        enabled: kind === 'library',
        queryFn: async () =>
            (await publicApi.get<Question>('/library/questions/' + encodeURIComponent(source))).data
    });
    const links = useQuery({
        queryKey: ['private', 'studio'],
        queryFn: async () => (await productApi.get<Prompt[]>('/studio/links')).data
    });
    const options = optionText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((v, i) => ({
            [lang]: v,
            ...(secondOpts.split('\n')[i]?.trim() ? { [other]: secondOpts.split('\n')[i].trim() } : {})
        }));
    const draft =
        kind === 'library'
            ? library.data
            : kind === 'preset'
              ? presets.data?.find((p) => p.id === source)
              : {
                    id: 'custom',
                    question,
                    category: { en: 'Custom prompt', ar: 'سؤال من عندك' },
                    options: [
                        ...options.map((label, i) => ({
                            id: 'choice-' + (i + 1),
                            label,
                            allowsFreeText: false
                        })),
                        ...(otherOption && options.length
                            ? [
                                  {
                                      id: 'other',
                                      label: { en: 'Other', ar: 'إجابة تانية' },
                                      allowsFreeText: true
                                  }
                              ]
                            : [])
                    ]
                };
    const selected = links.data?.find((p) => p.id === active && !p.disabled);
    const shown = selected?.snapshot || draft,
        style = selected?.design || design,
        asset = selected?.backgroundId || (!selected ? backgroundId : '');
    const url = selected ? origin + '/' + encodeURIComponent(handle) + '/' + selected.path : '';
    const bg = useQuery({
        queryKey: ['private', 'studio-image', asset],
        enabled: !!asset,
        queryFn: () => imageDataUrl('/api/studio/backgrounds/' + asset)
    });
    const logoSrc = '/' + logoFile(style.color);
    const logo = useQuery({
        queryKey: ['card-logo', logoSrc],
        queryFn: () => imageDataUrl(logoSrc),
        staleTime: Infinity
    });
    const avatar = useQuery({
        queryKey: ['private', 'card-avatar', account.data?.avatarKey],
        enabled: !!account.data?.profilePublic && !!account.data?.avatarKey && style.avatar,
        queryFn: () => imageDataUrl(avatarPath(account.data!.avatarKey!))
    });
    const card =
        shown && logo.data
            ? {
                  question: shown,
                  design: style,
                  url,
                  handle,
                  logo: logo.data,
                  background: asset ? bg.data : undefined,
                  avatar: avatar.data
              }
            : undefined;
    const artwork =
        card && (!asset || !bg.isPending) && (!style.avatar || !avatar.isFetching)
            ? cardArtwork({ ...card, format, locale })
            : undefined;
    const preview = useCardFile(undefined, artwork, format);
    const imageRoute = selected
        ? '/' + locale + '/card/' + encodeURIComponent(handle) + '/' + selected.path
        : undefined;

    const qr = useQuery({
        queryKey: ['private', 'prompt-qr', url],
        enabled: !!url && qrOpen,
        queryFn: async () => (await import('qrcode')).default.toDataURL(url, { width: 224, margin: 3 })
    });
    function edit() {
        setActive('');
        setQr(false);
    }
    function change<K extends keyof Design>(key: K, value: Design[K]) {
        edit();
        setDesign((d) => ({ ...d, [key]: value }));
    }
    function preset(id: string) {
        edit();
        setSource(id);
        setKind('preset');
        const name = presets.data?.find((p) => p.id === id)?.palette || 'wine';
        setDesign((d) => ({ ...d, palette: name, color: colors[name] }));
    }
    const publish = useMutation<{ id: string }, Error, ShareMode | undefined>({
        mutationFn: async () =>
            (
                await productApi.post<{ id: string }>('/studio/links', {
                    kind,
                    ...(kind === 'custom'
                        ? { question, ...(options.length ? { options, other: otherOption } : {}) }
                        : { source }),
                    design,
                    backgroundId: backgroundId || undefined
                })
            ).data,
        onSuccess: async (p, target) => {
            await client.invalidateQueries({ queryKey: ['private', 'studio'] });
            setActive(p.id);
            setShareAfterPublish(undefined);
            if (target) setShareMode(target);
        }
    });
    const disable = useMutation({
        mutationFn: (id: string) => productApi.delete('/studio/links/' + id),
        onSuccess: async () => {
            await links.refetch();
            edit();
        }
    });
    const upload = useMutation({
        mutationFn: async (f: File) =>
            (
                await productApi.post<{ id: string }>('/studio/backgrounds', f, {
                    headers: { 'Content-Type': f.type }
                })
            ).data,
        onSuccess: (p) => {
            edit();
            setBackground(p.id);
        }
    });
    const canPublish =
        !publish.isPending &&
        !upload.isPending &&
        !!draft &&
        !!label(draft.question, locale).trim() &&
        options.length !== 1 &&
        options.length <= 5;
    async function copyLink() {
        try {
            await navigator.clipboard.writeText(url);
            toast.success(ar ? 'اللينك اتنسخ' : 'Link copied');
        } catch {
            setShareMode('system');
        }
    }
    function shareLink() {
        if (selected)
            void sharePublicLink({ url, text: label(selected.snapshot.question, locale) }, copyLink);
    }
    function pickShare(target: ShareMode) {
        if (selected) setShareMode(target);
        else setShareAfterPublish(target);
    }
    const field = (
        title: string,
        key: 'font' | 'align' | 'size' | 'layout',
        items: string[],
        labels: string[]
    ) => (
        <label>
            {title}
            <select value={design[key]} onChange={(e) => change(key, e.target.value)}>
                {items.map((v, i) => (
                    <option value={v} key={v}>
                        {ar ? labels[i] : v}
                    </option>
                ))}
            </select>
        </label>
    );
    const templateGallery = (
        <div className="studio-template-gallery">
            {(Object.entries(cardStyles) as [CardStyle, (typeof cardStyles)[CardStyle]][]).map(
                ([id, item]) => (
                    <button
                        type="button"
                        key={id}
                        aria-pressed={design.layout === id}
                        onClick={() => {
                            edit();
                            setDesign({
                                ...design,
                                layout: id,
                                color: item.color,
                                font: item.font,
                                align: item.align
                            });
                            setMobileTemplates(false);
                        }}
                    >
                        <span className="mini-card" data-template={id} aria-hidden="true">
                            <i />
                            <b />
                            <b />
                            <em />
                        </span>
                        {item[lang]}
                    </button>
                )
            )}
        </div>
    );
    return (
        <div className="app-flow studio-workspace">
            <header className="page-heading">
                <h1>{ar ? 'استوديو روستروث' : 'Roastruth Studio'}</h1>
                <p>
                    {ar
                        ? 'اختار سؤالك، صمّم الكارت وشارك اللينك.'
                        : 'Choose a prompt, design your card and share its link.'}
                </p>
            </header>
            {mobileTemplates && (
                <Modal
                    title={ar ? 'القوالب' : 'Templates'}
                    className="studio-template-sheet"
                    onClose={() => setMobileTemplates(false)}
                    headerAction={
                        <button
                            type="button"
                            className="icon-button"
                            aria-label={ar ? 'اقفل' : 'Close'}
                            onClick={() => setMobileTemplates(false)}
                        >
                            <X size={20} />
                        </button>
                    }
                >
                    {templateGallery}
                </Modal>
            )}
            <div className="studio-grid">
                <aside className="studio-templates">
                    <button
                        className="button secondary studio-template-toggle"
                        type="button"
                        aria-haspopup="dialog"
                        onClick={() => setMobileTemplates(true)}
                    >
                        {ar ? 'القوالب' : 'Templates'}
                    </button>
                    <div className="studio-template-options">
                        <h2>{ar ? 'القوالب' : 'Templates'}</h2>
                        {templateGallery}
                    </div>
                </aside>
                <section className="studio-preview">
                    <div className="studio-canvas-header">
                        <strong>{ar ? 'معاينة' : 'Live canvas'}</strong>
                        <label>
                            {ar ? 'شكل الكارت' : 'Card format'}{' '}
                            <select value={format} onChange={(e) => setFormat(e.target.value as Format)}>
                                {['story', 'square', 'landscape'].map((v, i) => (
                                    <option key={v} value={v}>
                                        {ar ? ['ستوري', 'مربع', 'أفقي'][i] : v}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>
                    <div className="studio-stage">
                        {preview.image ? (
                            <Image
                                unoptimized
                                width={imageSizes[format][0]}
                                height={imageSizes[format][1]}
                                className={'share-preview ' + format}
                                src={preview.image.url}
                                alt={ar ? 'معاينة الكارت' : 'Share card preview'}
                            />
                        ) : preview.failed ? (
                            <p role="alert">{social('previewFailed')}</p>
                        ) : (
                            <Loading />
                        )}
                    </div>
                    <section className="share-tools studio-your-link" aria-label={social('yourLink')}>
                        <h2>{social('yourLink')}</h2>
                        <p className="fine-print" role="status">
                            {social(selected ? 'statusPublished' : 'statusDraft')}
                        </p>
                        {selected ? (
                            <>
                                <a className="text-link" href={url} dir="ltr">
                                    {url}
                                </a>
                                <div className="button-row">
                                    <button type="button" onClick={() => void copyLink()}>
                                        <Copy size={16} /> {social('copyLink')}
                                    </button>
                                    <a href={url} target="_blank" rel="noopener noreferrer">
                                        <ExternalLink size={16} /> {social('openLink')}
                                    </a>
                                    <button
                                        type="button"
                                        aria-expanded={qrOpen}
                                        onClick={() => setQr(!qrOpen)}
                                    >
                                        <QrCode size={16} /> {social('qrCode')}
                                    </button>
                                    <button type="button" onClick={shareLink}>
                                        <Share2 size={16} /> {social('shareLink')}
                                    </button>
                                </div>
                                {qrOpen && qr.data && (
                                    <Image
                                        unoptimized
                                        src={qr.data}
                                        alt={social('qrCode')}
                                        width={180}
                                        height={180}
                                    />
                                )}
                            </>
                        ) : (
                            <button
                                className="button primary"
                                disabled={!canPublish}
                                onClick={() => publish.mutate(undefined)}
                            >
                                {social('publishGetLink')}
                            </button>
                        )}
                    </section>
                    {shown && (
                        <div className="studio-share-targets">
                            <ShareDestinations onMode={pickShare} />
                            <button
                                type="button"
                                className="button secondary"
                                onClick={() => setShareMode('system')}
                            >
                                <ImageIcon size={17} /> {social('shareImage')}
                            </button>
                        </div>
                    )}
                </section>
                <section className="studio-editor">
                    <div
                        className="studio-inspector-nav"
                        role="group"
                        aria-label={ar ? 'تعديل الكارت' : 'Card inspector'}
                    >
                        {(['prompt', 'background', 'type', 'layout', 'share'] as const).map((key, i) => (
                            <button
                                type="button"
                                key={key}
                                aria-pressed={inspector === key}
                                onClick={() => setInspector(key)}
                            >
                                {
                                    (ar
                                        ? ['السؤال', 'الخلفية', 'الخط', 'التنسيق', 'المشاركة']
                                        : ['Prompt', 'Background', 'Type', 'Layout', 'Sharing'])[i]
                                }
                            </button>
                        ))}
                    </div>
                    <div className="studio-inspector-body" hidden={inspector !== 'prompt'}>
                        <h2>{ar ? 'اختار سؤال' : 'Choose a prompt'}</h2>
                        <div className="prompt-chips">
                            {presets.data?.map((p) => (
                                <button
                                    key={p.id}
                                    aria-pressed={kind === 'preset' && source === p.id}
                                    onClick={() => preset(p.id)}
                                >
                                    {label(p.category, locale)}
                                </button>
                            ))}
                            <button
                                aria-pressed={kind === 'custom'}
                                onClick={() => {
                                    edit();
                                    setKind('custom');
                                }}
                            >
                                {ar ? 'سؤال من عندك' : 'Custom prompt'}
                            </button>
                        </div>
                        <Link className="text-link" href={'/' + locale + '/app/explore'}>
                            {ar ? 'تصفح مكتبة الأسئلة' : 'Browse the question library'}
                        </Link>
                        {draft && kind !== 'custom' && (
                            <button
                                className="text-link"
                                onClick={() => {
                                    edit();
                                    setKind('custom');
                                    setQuestion({ ...draft.question });
                                    const opts = draft.options.filter((o) => !o.allowsFreeText);
                                    setOptionText(opts.map((o) => label(o.label, lang)).join('\n'));
                                    setSecondOpts(opts.map((o) => label(o.label, other)).join('\n'));
                                    setOtherOption(draft.options.some((o) => o.allowsFreeText));
                                }}
                            >
                                {ar ? 'عدّل السؤال كنسخة جديدة' : 'Edit as a custom prompt'}
                            </button>
                        )}
                        {kind === 'custom' && (
                            <>
                                <label>
                                    {ar ? 'سؤالك' : 'Question'}
                                    <textarea
                                        dir="auto"
                                        maxLength={320}
                                        value={question[lang] || ''}
                                        onChange={(e) => {
                                            edit();
                                            setQuestion({ ...question, [lang]: e.target.value });
                                        }}
                                    />
                                </label>
                                <label>
                                    {ar ? 'اختيارات، كل اختيار في سطر' : 'Choices, one per line (optional)'}
                                    <textarea
                                        value={optionText}
                                        maxLength={365}
                                        onChange={(e) => {
                                            edit();
                                            setOptionText(e.target.value);
                                        }}
                                    />
                                </label>
                                {options.length > 0 && (
                                    <label>
                                        <input
                                            type="checkbox"
                                            checked={otherOption}
                                            onChange={(e) => {
                                                edit();
                                                setOtherOption(e.target.checked);
                                            }}
                                        />
                                        {ar ? 'إجابة تانية' : 'Allow Other'}
                                    </label>
                                )}
                                <details>
                                    <summary>
                                        {ar ? 'أضف نسخة بالإنجليزي' : 'Add Egyptian Arabic version'}
                                    </summary>
                                    <label>
                                        {ar ? 'السؤال بالإنجليزي' : 'Arabic question'}
                                        <input
                                            maxLength={320}
                                            value={question[other] || ''}
                                            onChange={(e) => {
                                                edit();
                                                const next = { ...question };
                                                if (e.target.value) next[other] = e.target.value;
                                                else delete next[other];
                                                setQuestion(next);
                                            }}
                                        />
                                    </label>
                                    <label>
                                        {ar ? 'الاختيارات بالإنجليزي' : 'Arabic choices in the same order'}
                                        <textarea
                                            value={secondOpts}
                                            onChange={(e) => {
                                                edit();
                                                setSecondOpts(e.target.value);
                                            }}
                                        />
                                    </label>
                                </details>
                            </>
                        )}
                    </div>
                    <div className="studio-inspector-body" hidden={inspector === 'prompt'}>
                        <div className="editor-fields" hidden={inspector !== 'background'}>
                            <h2>{ar ? 'الخلفية والألوان' : 'Background & color'}</h2>
                            <label>
                                {ar ? 'الخلفية' : 'Background preset'}
                                <select
                                    value={design.palette}
                                    onChange={(e) => {
                                        edit();
                                        setDesign({
                                            ...design,
                                            palette: e.target.value,
                                            color: colors[e.target.value]
                                        });
                                    }}
                                >
                                    {Object.keys(colors).map((v, i) => (
                                        <option key={v} value={v}>
                                            {ar ? ['نبيتي', 'رملي', 'غابة', 'حبر'][i] : v}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <label>
                                {ar ? 'اللون' : 'Color'}
                                <input
                                    type="color"
                                    value={design.color}
                                    onChange={(e) => change('color', e.target.value)}
                                />
                            </label>
                            <label>
                                <input
                                    type="checkbox"
                                    checked={design.gradient}
                                    onChange={(e) => change('gradient', e.target.checked)}
                                />
                                {ar ? 'تدرّج' : 'Gradient'}
                            </label>
                            <label>
                                {ar ? 'ارفع خلفية' : 'Upload background'}
                                <input
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    onChange={(e) => e.target.files?.[0] && upload.mutate(e.target.files[0])}
                                />
                            </label>
                            {backgroundId && (
                                <button
                                    onClick={() => {
                                        edit();
                                        setBackground('');
                                    }}
                                >
                                    {ar ? 'شيل الخلفية' : 'Remove background'}
                                </button>
                            )}
                        </div>
                        <div className="editor-fields" hidden={inspector !== 'type'}>
                            <h2>{ar ? 'الخط' : 'Typography'}</h2>
                            {field(
                                ar ? 'الخط' : 'Font',
                                'font',
                                ['sans', 'serif', 'mono'],
                                ['بسيط', 'كلاسيكي', 'ثابت']
                            )}
                            {field(
                                ar ? 'حجم النص' : 'Text size',
                                'size',
                                ['small', 'medium', 'large'],
                                ['صغير', 'وسط', 'كبير']
                            )}
                        </div>
                        <div className="editor-fields" hidden={inspector !== 'layout'}>
                            <h2>{ar ? 'التنسيق' : 'Layout'}</h2>
                            {field(
                                ar ? 'المحاذاة' : 'Alignment',
                                'align',
                                ['start', 'center', 'end'],
                                ['البداية', 'الوسط', 'النهاية']
                            )}
                            <p>
                                {ar
                                    ? 'تقدر تغيّر شكل الكارت من القوالب.'
                                    : 'Choose a template to change the composition.'}
                            </p>
                        </div>
                        <div className="editor-fields" hidden={inspector !== 'share'}>
                            <h2>{ar ? 'ظهور الحساب والمشاركة' : 'Profile & sharing'}</h2>
                            {(['choices', 'username', 'avatar'] as const).map((k, i) => (
                                <label key={k}>
                                    <input
                                        type="checkbox"
                                        checked={design[k]}
                                        onChange={(e) => change(k, e.target.checked)}
                                    />
                                    {ar
                                        ? ['الاختيارات', 'اسم المستخدم', 'صورة البروفايل العامة'][i]
                                        : ['Show choices', 'Show username', 'Show public avatar'][i]}
                                </label>
                            ))}
                        </div>
                    </div>
                    {[presets, library, links, publish, disable, upload, bg].map((q, i) =>
                        q.isError ? <Failure error={q.error} key={i} /> : null
                    )}
                </section>
            </div>
            {shareAfterPublish && (
                <Confirm
                    title={social('publishGetLink')}
                    body={social(canPublish || publish.isPending ? 'publishToShare' : 'finishBeforePublish')}
                    action={social('publishGetLink')}
                    busy={publish.isPending}
                    canConfirm={canPublish}
                    error={publish.isError ? <Failure error={publish.error} /> : undefined}
                    onClose={() => setShareAfterPublish(undefined)}
                    onConfirm={() => publish.mutate(shareAfterPublish)}
                />
            )}
            {shareMode && shown && (
                <CardShareDialog
                    title={social(selected ? 'questionTitle' : 'templateTitle')}
                    initialFormat={format}
                    initialMode={shareMode}
                    source={imageRoute}
                    url={url || undefined}
                    caption={label(shown.question, locale)}
                    draft={
                        !selected && (!asset || !bg.isPending) && (!style.avatar || !avatar.isFetching)
                            ? card
                            : undefined
                    }
                    draftFailed={logo.isError}
                    onClose={() => setShareMode(undefined)}
                />
            )}
            <section className="active-links">
                <h2>{ar ? 'لينكاتك' : 'Your links'}</h2>
                {!links.data?.length && (
                    <p>{ar ? 'لينكاتك هتظهر هنا.' : 'Your published links will appear here.'}</p>
                )}
                {links.data?.map((p) => (
                    <div key={p.id}>
                        <span>{label(p.snapshot.question, locale)}</span>
                        {p.disabled ? (
                            <small>{ar ? 'موقوف' : 'Disabled'}</small>
                        ) : (
                            <>
                                <button
                                    onClick={() => {
                                        setActive(p.id);
                                        setQr(false);
                                    }}
                                >
                                    {ar ? 'شارك' : 'Share card'}
                                </button>
                                <button onClick={() => disable.mutate(p.id)} disabled={disable.isPending}>
                                    <Unlink size={15} />
                                    {ar ? 'وقف اللينك' : 'Disable'}
                                </button>
                            </>
                        )}
                    </div>
                ))}
            </section>
        </div>
    );
}
