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

export const publicAddress = cache((handle: string) =>
    handle.length <= 128
        ? publicGet<{
              publicHandle: string;
              publicLinkId: string;
              profilePublic: boolean;
              receiveMessages: boolean;
              shareDesign: import('@/features/share/personal-card').PersonalDesign;
          }>('addresses/' + encodeURIComponent(handle))
        : null
);
export const publicPrompt = cache((handle: string, path: string) =>
    /^(?:[a-z0-9-]{1,32}|q\/[a-f0-9]{12})$/.test(path)
        ? publicGet<import('@/features/studio/card').Prompt>(
              'studio/p/' + encodeURIComponent(handle) + '/' + path
          )
        : null
);
