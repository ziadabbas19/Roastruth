import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import AdminShell from '@/features/admin/shell';
import './admin.css';
import { isLocale } from '@/i18n/locales';
import { backendOrigin } from '@/lib/backend-origin';
import { adminOrigin, markedForAdminHost } from '@/lib/site';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Admin', robots: { index: false, follow: false } };

/** The backend answers 404 to everyone without a staff role. */
async function staffStatus(cookie: string) {
    const backend = backendOrigin();
    if (!backend) return undefined;
    try {
        const response = await fetch(new URL('/api/admin/state', backend), {
            headers: { cookie, accept: 'application/json' },
            cache: 'no-store',
            signal: AbortSignal.timeout(5000)
        });
        return response.status;
    } catch {
        return undefined;
    }
}

export default async function AdminLayout({
    children,
    params
}: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await params;
    const request = await headers();
    const adminHost = markedForAdminHost(request);
    // With a separate admin host, the console is served there only.
    if (!isLocale(locale) || (adminOrigin() && !adminHost)) notFound();
    const jar = await cookies();
    const names = ['rt_access', 'rt_refresh', '__Host-rt_access', '__Host-rt_refresh'];
    // The admin host exists only for staff, so it can send visitors to sign in.
    if (!names.some((name) => jar.has(name)))
        return adminHost ? redirect('/' + locale + '/login') : notFound();
    // An expired access token answers 401 here; the client refreshes it and checks again.
    if ((await staffStatus(request.get('cookie') || '')) === 404) notFound();
    return <AdminShell>{children}</AdminShell>;
}
