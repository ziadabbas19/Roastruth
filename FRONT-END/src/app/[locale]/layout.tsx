import type { Metadata, Viewport } from 'next';
import { cookies, headers } from 'next/headers';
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
import { brandIcons } from '@/lib/brand-assets';
import { adminOrigin, hasSession, markedForAdminHost, publicOrigin } from '@/lib/site';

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
        manifest: markedForAdminHost(await headers()) ? undefined : '/manifest.webmanifest',
        openGraph: {
            title: 'Roastruth',
            description: t.home.intro,
            locale: locale === 'ar' ? 'ar' : 'en_US',
            type: 'website'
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
    const request = await headers();
    const nonce = request.get('x-roastruth-nonce') || '';
    const site = {
        origin: publicOrigin(),
        admin: adminOrigin() || '',
        adminHost: markedForAdminHost(request),
        signedIn: hasSession(await cookies())
    };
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
                <Providers locale={locale} messages={messages} nonce={nonce} site={site}>
                    {children}
                </Providers>
            </body>
        </html>
    );
}
