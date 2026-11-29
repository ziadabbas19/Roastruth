import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { GeistSans } from 'geist/font/sans';
import { GeistMono } from 'geist/font/mono';
import '@fontsource-variable/alexandria';
import '../styles.css';
import '../card-fonts.css';
import '../refinement.css';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';
import { isLocale } from '@/i18n/locales';
import Providers from '@/components/providers';
import { brandIcons, brandSocialImage } from '@/lib/brand-assets';
import { publicOrigin } from '@/lib/site';

export async function generateMetadata({
    params
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    const { locale } = await params;
    const t = locale === 'ar' ? ar : en;
    return {
        metadataBase: new URL(publicOrigin()),
        title: { default: 'Roastruth', template: '%s · Roastruth' },
        description: t.home.intro,
        icons: {
            icon: { url: brandIcons.favicon, type: 'image/svg+xml', sizes: 'any' },
            apple: { url: brandIcons.apple, type: 'image/png', sizes: '180x180' }
        },
        manifest: '/manifest.webmanifest',
        openGraph: {
            title: 'Roastruth',
            description: t.home.intro,
            locale: locale === 'ar' ? 'ar' : 'en_US',
            type: 'website',
            images: [brandSocialImage(locale)]
        }
    };
}
export const viewport: Viewport = {
    width: 'device-width',
    initialScale: 1,
    viewportFit: 'cover',
    interactiveWidget: 'resizes-content',
    themeColor: '#F7F2E9'
};

export default async function LocaleLayout({
    children,
    params
}: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await params;
    if (!isLocale(locale)) notFound();
    const messages = locale === 'ar' ? ar : en;
    const nonce = (await headers()).get('x-roastruth-nonce') || '';
    return (
        <html
            lang={locale}
            dir={locale === 'ar' ? 'rtl' : 'ltr'}
            suppressHydrationWarning
            data-scroll-behavior="smooth"
            className={`${GeistSans.variable} ${GeistMono.variable}`}
        >
            <body>
                <a className="skip-link" href="#main">
                    {messages.nav.skip}
                </a>
                <Providers locale={locale} messages={messages} nonce={nonce} origin={publicOrigin()}>
                    {children}
                </Providers>
            </body>
        </html>
    );
}
