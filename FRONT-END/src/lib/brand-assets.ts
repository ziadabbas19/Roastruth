export const brandColor = '#660000';

export const brandLogo = {
    light: '/logo-light.svg',
    dark: '/logo-dark.svg',
    width: 762,
    height: 410
} as const;

export const navbarBrandLogo = {
    light: '/logo-navbar-light.svg',
    dark: '/logo-navbar-dark.svg',
    width: 181,
    height: 40
} as const;

export const brandIcons = {
    favicon: '/favicon.svg',
    app: '/app-icon.svg',
    small: '/icon-192.png',
    large: '/icon-512.png',
    apple: '/apple-touch-icon.png'
} as const;

export const brandSocialImage = (locale: string) => ({
    url: `/og-${locale === 'ar' ? 'ar' : 'en'}.png`,
    width: 1200,
    height: 630,
    alt: 'Roastruth'
});
