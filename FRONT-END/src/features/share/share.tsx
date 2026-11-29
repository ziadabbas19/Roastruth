'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Link2, RefreshCw } from 'lucide-react';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { regenerateLink } from '@/lib/api';
import { profileKey, profileQuery } from '@/lib/queries';
import { ShareDestinations, type ShareMode } from './share-actions';
import { PersonalShareDialog } from './personal-share-dialog';
import { LinkTools } from './link-tools';

export default function SharePage() {
    const t = useTranslations('share');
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
            <header className="page-heading">
                <h1>{t('title')}</h1>
                <p>{t('body')}</p>
            </header>
            <section className="panel share-panel">
                <span className="line-icon">
                    <Link2 size={24} />
                </span>
                <Link className="share-url" href={url} target="_blank" rel="noopener noreferrer" dir="ltr">
                    <span>{url}</span>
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
            <div className="button-row">
                {account.data.profilePublic && (
                    <Link className="button secondary" href={url}>
                        {t('profile')}
                        <ExternalLink size={16} />
                    </Link>
                )}
                <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                        regenerate.reset();
                        setConfirm(true);
                    }}
                >
                    <RefreshCw size={17} />
                    {t('regenerate')}
                </button>
            </div>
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
