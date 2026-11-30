export const locales = ['en', 'ar'] as const;
export type Locale = (typeof locales)[number];

export function isLocale(value: string): value is Locale {
    return locales.some((locale) => locale === value);
}

export const localeCookie = 'roastruth_locale';

/**
 * The language for a page without one in its path: the visitor's saved choice, else Arabic when the
 * browser accepts it at all, else English.
 */
export function preferredLocale(saved: string | undefined, acceptLanguage: string | null): Locale {
    if (saved && isLocale(saved)) return saved;
    const accepted = (acceptLanguage || '').split(',').some((entry) => {
        const [tag, ...params] = entry.trim().toLowerCase().split(';');
        const weight = params.find((param) => param.trim().startsWith('q='));
        return /^ar(?:-|$)/.test(tag) && (!weight || Number(weight.trim().slice(2)) > 0);
    });
    return accepted ? 'ar' : 'en';
}
