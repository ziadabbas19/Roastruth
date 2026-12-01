import Overview from '@/features/dashboard/overview';
import { inboxPageSize } from '@/lib/api';
import { recentInbox, recentQuery } from '@/lib/queries';
import { Seeded } from '@/lib/seeded';

/** The app home opens with its newest messages; the layout already seeds the account and unread count. */
export default function Dashboard() {
    const recent = new URLSearchParams({ ...recentInbox, limit: String(inboxPageSize) });
    return (
        <Seeded seeds={[{ key: recentQuery.queryKey, path: 'me/messages?' + recent }]}>
            <Overview />
        </Seeded>
    );
}
