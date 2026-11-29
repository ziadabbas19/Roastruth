'use client';

import { useEffect, useState } from 'react';
import { Check, ChevronDown, Image as ImageIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { renderCard } from './card-image';
import {
    imageSizes,
    palettes,
    templates,
    type CardColors,
    type CardTemplate,
    type ImageSize,
    type PaletteName
} from './card-templates';

const templateNames = Object.keys(templates) as CardTemplate[];
const paletteNames = Object.keys(palettes) as PaletteName[];
const formatNames = Object.keys(imageSizes) as ImageSize[];

export function TemplatePicker({
    value,
    onChange
}: {
    value: CardTemplate;
    onChange: (template: CardTemplate) => void;
}) {
    const t = useTranslations('replySharing');
    const reply = useTranslations('reply');
    const locale = useLocale();
    const [thumbnails, setThumbnails] = useState<Partial<Record<CardTemplate, string>>>({});
    const question = t('sampleQuestion');
    const answer = t('sampleAnswer');
    const questionLabel = reply('question');
    const answerLabel = reply('answer');
    const continuedLabel = t('continued');
    useEffect(() => {
        let active = true;
        const urls: Partial<Record<CardTemplate, string>> = {};
        void Promise.allSettled(
            templateNames.map(async (template) => {
                const { file } = await renderCard(
                    {
                        ...palettes[templates[template].palette],
                        template,
                        size: 'square',
                        direction: locale === 'ar' ? 'rtl' : 'ltr',
                        question,
                        answer,
                        questionLabel,
                        answerLabel,
                        continuedLabel
                    },
                    0,
                    0.24
                );
                if (active) urls[template] = URL.createObjectURL(file);
            })
        ).then(() => {
            if (active) setThumbnails(urls);
        });
        return () => {
            active = false;
            Object.values(urls).forEach((url) => URL.revokeObjectURL(url));
        };
    }, [locale, question, answer, questionLabel, answerLabel, continuedLabel]);

    return (
        <fieldset className="studio-picker">
            <legend>{t('style')}</legend>
            <div className="studio-template-grid">
                {templateNames.map((name) => (
                    <label className="studio-template-choice" key={name}>
                        <input
                            className="sr-only"
                            type="radio"
                            name="reply-template"
                            checked={value === name}
                            onChange={() => onChange(name)}
                        />
                        <span className="studio-template-picture" data-template={name}>
                            {thumbnails[name] ? (
                                // The thumbnails use the same local PNG renderer as the full-size card.
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={thumbnails[name]} alt="" width={260} height={260} />
                            ) : (
                                <ImageIcon size={20} aria-hidden="true" />
                            )}
                            {value === name && (
                                <span className="studio-selected" aria-hidden="true">
                                    <Check size={13} />
                                </span>
                            )}
                        </span>
                        <span>{t(name)}</span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

export function FormatPicker({
    value,
    onChange,
    formats = formatNames
}: {
    value: ImageSize;
    onChange: (size: ImageSize) => void;
    formats?: readonly ImageSize[];
}) {
    const t = useTranslations('replySharing');
    return (
        <fieldset className="studio-picker">
            <legend>{t('size')}</legend>
            <div className="studio-format-grid">
                {formats.map((name) => (
                    <label className="studio-format-choice" key={name}>
                        <input
                            aria-label={t(name)}
                            className="sr-only"
                            type="radio"
                            name="reply-size"
                            checked={value === name}
                            onChange={() => onChange(name)}
                        />
                        <span className="studio-aspect" aria-hidden="true">
                            <i data-size={name} />
                        </span>
                        <span>{t(name)}</span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

export function PaletteControls({
    palette,
    colors,
    custom,
    adjusted,
    onPalette,
    onColor,
    onReset
}: {
    palette: PaletteName;
    colors: CardColors;
    custom: boolean;
    adjusted: boolean;
    onPalette: (name: PaletteName) => void;
    onColor: (field: keyof CardColors, value: string) => void;
    onReset: () => void;
}) {
    const t = useTranslations('replySharing');
    return (
        <details className="studio-section">
            <summary>
                {t('colors')}
                <ChevronDown size={17} aria-hidden="true" />
            </summary>
            <div className="studio-section-body">
                <fieldset className="studio-picker">
                    <legend className="sr-only">{t('colors')}</legend>
                    <div className="studio-palette-grid">
                        {paletteNames.map((name) => (
                            <label className="studio-palette" key={name}>
                                <input
                                    className="sr-only"
                                    type="radio"
                                    name="reply-palette"
                                    checked={name === palette}
                                    onChange={() => onPalette(name)}
                                />
                                <svg viewBox="0 0 45 17" width="45" height="17" aria-hidden="true">
                                    <circle cx="8.5" cy="8.5" r="8" fill={palettes[name].background} />
                                    <circle cx="22.5" cy="8.5" r="8" fill={palettes[name].accent} />
                                    <circle cx="36.5" cy="8.5" r="8" fill={palettes[name].ink} />
                                </svg>
                                <span>{t(name)}</span>
                            </label>
                        ))}
                    </div>
                </fieldset>
                <details className="studio-custom">
                    <summary>
                        {t('customColors')}
                        <ChevronDown size={16} aria-hidden="true" />
                    </summary>
                    <div className="studio-color-inputs">
                        {(['background', 'accent', 'ink'] as const).map((field) => (
                            <label key={field}>
                                <input
                                    type="color"
                                    value={colors[field]}
                                    onChange={(event) => onColor(field, event.target.value)}
                                />
                                {t(field)}
                            </label>
                        ))}
                    </div>
                    {adjusted && <p className="fine-print">{t('contrast')}</p>}
                </details>
                {custom && (
                    <button className="quiet-button" type="button" onClick={onReset}>
                        {t('resetColors')}
                    </button>
                )}
            </div>
        </details>
    );
}

export function StudioSwitch({
    label,
    checked,
    onChange
}: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
}) {
    return (
        <button
            className="studio-switch-row"
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
        >
            <span>{label}</span>
            <span className="studio-switch-track" aria-hidden="true">
                <i />
            </span>
        </button>
    );
}
