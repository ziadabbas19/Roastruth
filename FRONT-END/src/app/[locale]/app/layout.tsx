import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import PrivateShell from '@/features/dashboard/shell';
import { isLocale } from '@/i18n/locales';

export const metadata: Metadata = { robots: { index: false, follow: false } };
export default async function AppLayout({
    children,
    params
}: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await params;
    if (!isLocale(locale)) notFound();
    const jar = await cookies();
    const names = ['rt_access', 'rt_refresh', '__Host-rt_access', '__Host-rt_refresh'];
    if (!names.some((name) => jar.has(name))) {
        const target = (await headers()).get('x-roastruth-return');
        redirect('/' + locale + '/login' + (target ? '?next=' + encodeURIComponent(target) : ''));
    }
    return <PrivateShell>{children}</PrivateShell>;
}
