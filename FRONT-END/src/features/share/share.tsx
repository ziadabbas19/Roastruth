'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { PencilLine } from 'lucide-react';
import { MessageMenu } from '@/features/messages/message-menu';
import { Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { messagePath, profilePath } from '@/lib/links';
import { profileQuery } from '@/lib/queries';
import { ShareDestinations, type ShareMode } from './share-actions';
import { PersonalShareDialog } from './personal-share-dialog';
import { LinkTools, ProfileLink, ShareUrl } from './link-tools';
import { MessageLinkEditor, PlainLinkNotice } from './message-link';

/** The message link first, as the main way to share; the profile link second. */
export default function SharePage() {
    const t = useTranslations('share');
    const common = useTranslations('common');
    const origin = usePublicOrigin();
    const account = useQuery(profileQuery);
    const [editing, setEditing] = useState(false);
    const [destination, setDestination] = useState<ShareMode>();
    if (!account.data) return <Loading block />;
    const profile = account.data;
    const url = new URL(messagePath(profile.publicHandle), origin).href;
    return (
        <div className="app-flow narrow-flow">
            <header className="page-bar">
                <h1>{t('title')}</h1>
                <MessageMenu label={common('more')}>
                    <button type="button" className="quiet-button" onClick={() => setEditing(true)}>
                        <PencilLine size={17} />
                        {t('change')}
                    </button>
                </MessageMenu>
            </header>
            <section className="panel share-panel" aria-labelledby="message-link-title">
                <h2 id="message-link-title">{t('messageLink')}</h2>
                <p className="fine-print">{t('body')}</p>
                <ShareUrl url={url} />
                <LinkTools key={url} url={url}>
                    {profile.receiveMessages && <ShareDestinations onMode={setDestination} />}
                </LinkTools>
                <PlainLinkNotice />
            </section>
            <section className="panel share-panel">
                <ProfileLink
                    url={new URL(profilePath(profile.publicLinkId), origin).href}
                    hidden={!profile.profilePublic}
                />
            </section>
            {destination && profile.receiveMessages && (
                <PersonalShareDialog
                    profile={profile}
                    url={url}
                    mode={destination}
                    onClose={() => setDestination(undefined)}
                />
            )}
            {editing && <MessageLinkEditor onClose={() => setEditing(false)} />}
        </div>
    );
}
