import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import PrivateShell from '@/features/dashboard/shell';
import { Seeded } from '@/lib/seeded';
import { profileKey, unreadKey } from '@/lib/queries';
import type { Profile } from '@/lib/api';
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
    const request = await headers();
    const names = ['rt_access', 'rt_refresh', '__Host-rt_access', '__Host-rt_refresh'];
    if (!names.some((name) => jar.has(name))) {
        const target = request.get('x-roastruth-return');
        redirect('/' + locale + '/login' + (target ? '?next=' + encodeURIComponent(target) : ''));
    }
    // The first screen renders with what the shell shows already loaded; the browser refreshes it as usual.
    // Seed here what the shell reads: a query the shell creates first is not seeded by a page.
    return (
        <Seeded
            seeds={[
                { key: profileKey, path: 'me/profile', pick: (data: { profile: Profile }) => data.profile },
                {
                    key: unreadKey,
                    path: 'me/messages/unread-count',
                    pick: (data: { count: number }) => data.count
                }
            ]}
        >
            <PrivateShell>{children}</PrivateShell>
        </Seeded>
    );
}
