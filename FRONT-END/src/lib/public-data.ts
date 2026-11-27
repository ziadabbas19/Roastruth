import { cache } from 'react';
import type { PublicFeed, PublicProfile, PublicReply } from './api';
import { isPublicLink, isPublicReplyId } from './links';

async function publicGet<T>(path: string) {
    const backend = process.env.BACKEND_API_URL || 'http://127.0.0.1:9000';
    const response = await fetch(new URL('/api/' + path, backend), {
        cache: 'no-store',
        signal: AbortSignal.timeout(6500)
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Public content could not be loaded.');
    return (await response.json()) as T;
}

export const publicProfile = cache((linkId: string) =>
    isPublicLink(linkId) ? publicGet<{ profile: PublicProfile }>('users/' + linkId) : null
);
export const publicFeed = cache((linkId: string) =>
    isPublicLink(linkId) ? publicGet<PublicFeed>('replies/profile/' + linkId) : null
);
export const publicReply = cache((id: string) =>
    isPublicReplyId(id) ? publicGet<{ reply: PublicReply }>('replies/' + id) : null
);

export function publicOrigin() {
    const url = new URL(process.env.ROASTRUTH_PUBLIC_ORIGIN || 'http://localhost:3000');
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== url.href.slice(0, -1)) {
        throw new Error('ROASTRUTH_PUBLIC_ORIGIN must be an HTTP(S) origin.');
    }
    return url.origin;
}
