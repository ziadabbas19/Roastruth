'use client';

import { useState } from 'react';
import { coverPath } from '@/lib/api';
import { defaultCover, presetCoverPath, type CoverPreset } from '@/lib/covers';

export function ProfileCover({
    coverKey,
    coverPreset,
    linkId,
    path = coverPath
}: {
    coverKey?: string | null;
    coverPreset?: CoverPreset | null;
    linkId?: string;
    path?: (key: string, linkId?: string) => string;
}) {
    const [failed, setFailed] = useState<string>();
    const custom = coverKey ? path(coverKey, linkId) : null;
    const source = custom && custom !== failed ? custom : presetCoverPath(coverPreset ?? defaultCover);
    return (
        <div className="profile-cover">
            {/* Public custom covers are served only through the profile visibility check. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={source} width={1200} height={400} alt="" onError={() => setFailed(source)} />
        </div>
    );
}
