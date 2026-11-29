'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { ChevronDown, Check, Globe2, Laptop, Moon, Sun, Eclipse } from 'lucide-react';
import { useRef, useSyncExternalStore } from 'react';

const options = [
    { id: 'light', icon: Sun },
    { id: 'dark', icon: Moon },
    { id: 'black', icon: Eclipse },
    { id: 'system', icon: Laptop }
] as const;
const subscribe = () => () => {};

export function LanguageLink({ compact = false }: { compact?: boolean }) {
    const locale = useLocale();
    const path = usePathname();
    const t = useTranslations('nav');
    const next = locale === 'ar' ? 'en' : 'ar';
    const localized = path.replace(/^\/(?:en|ar)(?=\/|$)/, '/' + next);
    return (
        <Link
            className={compact ? 'quiet-button' : 'button secondary'}
            href={localized === path ? path : localized}
            hrefLang={next}
            prefetch={false}
            onNavigate={(event) => {
                event.preventDefault();
                window.location.assign(
                    (localized === path ? path : localized) + window.location.search + window.location.hash
                );
            }}
            onClick={() => {
                document.cookie =
                    `roastruth_locale=${next}; Path=/; SameSite=Lax; Max-Age=31536000` +
                    (location.protocol === 'https:' ? '; Secure' : '');
            }}
        >
            <Globe2 size={17} aria-hidden="true" />
            <span lang={next}>{t('language')}</span>
        </Link>
    );
}

export function Appearance({ cards = false }: { cards?: boolean }) {
    const t = useTranslations('theme');
    const { theme, setTheme } = useTheme();
    const mounted = useSyncExternalStore(
        subscribe,
        () => true,
        () => false
    );
    const ThemeIcon = options.find((option) => option.id === (mounted ? theme : 'system'))?.icon || Laptop;
    const popover = useRef<HTMLDetailsElement>(null);
    const selected = mounted ? theme || 'system' : 'system';
    if (!cards)
        return (
            <details
                className="appearance-picker"
                ref={popover}
                onKeyDown={(e) => {
                    if (e.key === 'Escape' && popover.current?.open) {
                        e.stopPropagation();
                        popover.current.open = false;
                        popover.current.querySelector('summary')?.focus();
                    }
                }}
                onBlur={(e) => {
                    if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
                        e.currentTarget.open = false;
                }}
            >
                <summary className="quiet-button" aria-label={t('label')}>
                    <ThemeIcon size={17} />
                    <span>{t(selected)}</span>
                    <ChevronDown size={14} />
                </summary>
                <div className="appearance-list" role="group" aria-label={t('label')}>
                    {options.map(({ id, icon: Icon }) => (
                        <button
                            key={id}
                            data-mode={id}
                            type="button"
                            aria-pressed={id === selected}
                            onClick={() => {
                                setTheme(id);
                                if (popover.current) {
                                    popover.current.open = false;
                                    popover.current.querySelector('summary')?.focus();
                                }
                            }}
                        >
                            <Icon size={17} />
                            {t(id)}
                            {selected === id && <Check size={16} />}
                        </button>
                    ))}
                </div>
            </details>
        );
    return (
        <div className="theme-grid" role="group" aria-label={t('label')}>
            {options.map(({ id, icon: Icon }) => (
                <button
                    type="button"
                    className="theme-card"
                    key={id}
                    aria-pressed={mounted && theme === id}
                    onClick={() => setTheme(id)}
                >
                    <span className="theme-swatch" data-preview={id}>
                        <span />
                        <span />
                        <i />
                    </span>
                    <span className="theme-name">
                        <Icon size={16} aria-hidden="true" />
                        <strong>{t(id)}</strong>
                        {mounted && theme === id && <Check size={16} aria-hidden="true" />}
                    </span>
                    <small>{t(`${id}Hint`)}</small>
                </button>
            ))}
        </div>
    );
}
