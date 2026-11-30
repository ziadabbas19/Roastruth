import { useLocale } from 'next-intl';
import { useSite } from '@/components/providers';

/**
 * Console links. With ADMIN_ORIGIN the console has its own host with clean paths (/{locale}/users);
 * otherwise it lives at /{locale}/admin on the main site.
 */
export function useAdminPaths() {
    const locale = useLocale();
    const { origin, admin, adminHost } = useSite();
    return {
        /** Console root on the current host. */
        base: '/' + locale + (adminHost ? '' : '/admin'),
        /** Prefix for links to main-site pages. */
        site: adminHost ? origin : '',
        /** Where the main app links to the console. */
        entry: admin ? admin + '/' + locale : '/' + locale + '/admin'
    };
}
