'use client';

import { useState } from 'react';
import { avatarPath } from '@/lib/api';

export function Avatar({
    name,
    avatarKey,
    linkId,
    path = avatarPath
}: {
    name: string;
    avatarKey: string | null;
    linkId?: string;
    /** Builds the image URL from the key; the staff console serves its own route. */
    path?: (key: string, linkId?: string) => string;
}) {
    const src = avatarKey ? path(avatarKey, linkId) : null;
    const [failed, setFailed] = useState<string>();
    const initials = name
        .trim()
        .split(/\s+/u)
        .slice(0, 2)
        .map((part) => Array.from(part)[0])
        .join('');
    return (
        <span className="profile-avatar" aria-hidden="true">
            {src && src !== failed ? (
                // The protected route checks visibility and serves the already optimized image.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={src} onError={() => setFailed(src)} width={80} height={80} alt="" />
            ) : (
                <bdi>{initials.toLocaleUpperCase()}</bdi>
            )}
        </span>
    );
}
