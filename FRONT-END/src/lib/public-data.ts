import { cache } from 'react';
import type { PublicFeed, PublicProfile, PublicReply } from './api';
import { isPublicLink, isPublicReplyKey } from './links';
import { backendOrigin } from './backend-origin';

export async function publicGet<T>(path: string) {
    const backend = backendOrigin();
    if (!backend) throw new Error('BACKEND_API_URL is required to load public content.');
    const response = await fetch(new URL('/api/' + path, backend), {
        cache: 'no-store',
        signal: AbortSignal.timeout(6500)
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Public content could not be loaded.');
    return (await response.json()) as T;
}

/**
 * The signed-in account's data, read on the server with the browser's cookies, so the app opens with
 * its content instead of a spinner. Null when the access token needs a refresh in the browser.
 */
export const privateGet = cache(async (path: string, cookie: string): Promise<unknown> => {
    const backend = backendOrigin();
    if (!backend || !cookie) return null;
    try {
        const response = await fetch(new URL('/api/' + path, backend), {
            headers: { cookie, accept: 'application/json' },
            cache: 'no-store',
            signal: AbortSignal.timeout(1500)
        });
        return response.ok ? await response.json() : null;
    } catch {
        return null;
    }
});

export const publicProfile = cache((linkId: string) =>
    isPublicLink(linkId) ? publicGet<{ profile: PublicProfile }>('users/' + linkId) : null
);
export const publicFeed = cache((linkId: string) =>
    isPublicLink(linkId) ? publicGet<PublicFeed>('replies/profile/' + linkId) : null
);
export const publicReply = cache((key: string) =>
    isPublicReplyKey(key) ? publicGet<{ reply: PublicReply }>('replies/' + key) : null
);

export const publicCategories = cache(() =>
    publicGet<{ categories: { id: string; name: { en: string; ar: string }; count: number }[] }>(
        'library/categories'
    )
);

export const publicQuestions = cache((category?: string) =>
    publicGet<{ questions: import('@/features/library/types').Question[]; total: number }>(
        'library/questions?' +
            new URLSearchParams({ page: '1', discover: 'true', ...(category && { category }) })
    )
);

/** An active message link; the display name and avatar are set only for a public profile. */
export interface PublicAddress {
    publicHandle: string;
    publicLinkId: string;
    profilePublic: boolean;
    receiveMessages: boolean;
    shareDesign: import('@/features/share/personal-card').PersonalDesign;
    username: string;
    displayName: string | null;
    avatarKey: string | null;
}
export const publicAddress = cache((handle: string) =>
    handle.length <= 128 ? publicGet<PublicAddress>('addresses/' + encodeURIComponent(handle)) : null
);
/** A public profile by current or earlier username, for /u/{username}. */
export const profileByName = cache((name: string) =>
    name.length <= 128
        ? publicGet<{ publicLinkId: string; username: string }>('users/by-name/' + encodeURIComponent(name))
        : null
);
/** The message link behind an older /send/{id} link, while that link is still public. */
export const linkAddress = (linkId: string) =>
    isPublicLink(linkId) ? publicGet<{ publicHandle: string }>('users/' + linkId + '/address') : null;
export const publicPrompt = cache((handle: string, path: string) =>
    /^(?:[a-z0-9-]{1,32}|q\/[a-f0-9]{12})$/.test(path)
        ? publicGet<import('@/features/studio/card').Prompt>(
              'studio/p/' + encodeURIComponent(handle) + '/' + path
          )
        : null
);
