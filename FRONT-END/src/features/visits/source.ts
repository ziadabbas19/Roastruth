/** Where a visit came from, as coarse as the owner sees it. */
export type VisitSource = 'direct' | 'whatsapp' | 'instagram' | 'facebook' | 'x' | 'telegram' | 'other';

// Web domains, and the package names Android apps send as android-app://com.whatsapp/.
const domains: [VisitSource, RegExp][] = [
    ['whatsapp', /(^|\.)(whatsapp|wa\.me$)/],
    ['instagram', /(^|\.)instagram(\.|$)/],
    ['facebook', /(^|\.)(facebook(\.|$)|messenger\.com$|fb\.(com|me)$)/],
    ['x', /(^|\.)(x\.com$|t\.co$|twitter(\.|$))/],
    ['telegram', /(^|\.)(telegram(\.|$)|t\.me$)/]
];

/** Reads only the referrer's domain. Moving between this site's own pages is direct. */
export function visitSource(referrer: string, ownHost: string): VisitSource {
    let host;
    try {
        host = new URL(referrer).hostname;
    } catch {
        return 'direct';
    }
    if (host === ownHost) return 'direct';
    return domains.find(([, pattern]) => pattern.test(host))?.[0] ?? 'other';
}
