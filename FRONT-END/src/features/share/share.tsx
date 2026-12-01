'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { MessageMenu } from '@/features/messages/message-menu';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { regenerateLink } from '@/lib/api';
import { profileKey, profileQuery } from '@/lib/queries';
import { ShareDestinations, type ShareMode } from './share-actions';
import { PersonalShareDialog } from './personal-share-dialog';
import { LinkTools, displayUrl } from './link-tools';

export default function SharePage() {
    const t = useTranslations('share');
    const common = useTranslations('common');
    const origin = usePublicOrigin();
    const client = useQueryClient();
    const account = useQuery(profileQuery);
    const [confirm, setConfirm] = useState(false);
    const [destination, setDestination] = useState<ShareMode>();
    const id = account.data?.publicLinkId;
    const url = id ? new URL('/' + encodeURIComponent(account.data!.publicHandle), origin).href : '';
    const regenerate = useMutation({
        mutationFn: regenerateLink,
        onSuccess(profile) {
            client.setQueryData(profileKey, profile);
            setConfirm(false);
        }
    });
    if (!account.data || !id) return <Loading block />;
    return (
        <div className="app-flow narrow-flow">
            <header className="page-bar">
                <h1>{t('title')}</h1>
                <MessageMenu label={common('more')}>
                    {account.data.profilePublic && (
                        <Link className="quiet-button" href={url}>
                            <ExternalLink size={17} />
                            {t('profile')}
                        </Link>
                    )}
                    <button
                        type="button"
                        className="quiet-button"
                        onClick={() => {
                            regenerate.reset();
                            setConfirm(true);
                        }}
                    >
                        <RefreshCw size={17} />
                        {t('regenerate')}
                    </button>
                </MessageMenu>
            </header>
            <section className="panel share-panel">
                <Link className="share-url" href={url} target="_blank" rel="noopener noreferrer" dir="ltr">
                    <span>{displayUrl(url)}</span>
                    <ExternalLink size={16} />
                </Link>
                <LinkTools key={url} url={url}>
                    {account.data.receiveMessages && <ShareDestinations onMode={setDestination} />}
                </LinkTools>
            </section>
            {destination && account.data.receiveMessages && (
                <PersonalShareDialog
                    profile={account.data}
                    url={url}
                    mode={destination}
                    onClose={() => setDestination(undefined)}
                />
            )}
            {confirm && (
                <Confirm
                    title={t('regenerateTitle')}
                    body={t('regenerateBody')}
                    action={t('regenerate')}
                    busy={regenerate.isPending}
                    error={regenerate.isError ? <Failure error={regenerate.error} /> : undefined}
                    onClose={() => setConfirm(false)}
                    onConfirm={() => regenerate.mutate()}
                />
            )}
        </div>
    );
}
