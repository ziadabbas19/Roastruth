'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useTheme } from 'next-themes';
import { Check, Globe2, Laptop, Moon, Sun, Eclipse } from 'lucide-react';
import { useSyncExternalStore } from 'react';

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
            href={localized === path ? '/' + next : localized}
            hrefLang={next}
            prefetch={false}
            onNavigate={(event) => {
                event.preventDefault();
                window.location.assign(localized === path ? '/' + next : localized);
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
    if (!cards)
        return (
            <label className="quiet-button theme-select">
                <Sun size={17} aria-hidden="true" />
                <select
                    aria-label={t('label')}
                    value={mounted ? theme || 'system' : 'system'}
                    onChange={(event) => setTheme(event.target.value)}
                >
                    {options.map((option) => (
                        <option value={option.id} key={option.id}>
                            {t(option.id)}
                        </option>
                    ))}
                </select>
            </label>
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
