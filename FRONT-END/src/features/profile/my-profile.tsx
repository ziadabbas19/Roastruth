'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { EyeOff, ExternalLink, Inbox, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { getProfileStats, updateProfile, type Profile, type ProfileUpdate } from '@/lib/api';
import { profileKey, profileQuery } from '@/lib/queries';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicProfileFeed } from '@/features/replies/public-feed';
import { LinkTools } from '@/features/share/link-tools';
import { isOpenLink, profilePath } from '@/lib/links';

function OwnerPanel({ profile, url }: { profile: Profile; url: string }) {
    const t = useTranslations('myProfile');
    const edit = useTranslations('profileEdit');
    const reply = useTranslations('reply');
    const common = useTranslations('common');
    const format = useFormatter();
    const client = useQueryClient();
    const [confirm, setConfirm] = useState<boolean>();
    const stats = useQuery({
        queryKey: ['private', 'profile', 'stats'],
        queryFn: ({ signal }) => getProfileStats(signal)
    });
    const save = useMutation({
        mutationFn: (body: ProfileUpdate) => updateProfile(body),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            setConfirm(undefined);
            toast.success(common('done'));
        }
    });
    return (
        <section className="panel owner-panel" aria-labelledby="owner-panel-title">
            <h2 id="owner-panel-title">{t('ownerTitle')}</h2>
            {stats.isError ? (
                <Failure error={stats.error} retry={() => void stats.refetch()} />
            ) : (
                <dl className="owner-stats">
                    {(['received', 'answered', 'published'] as const).map((key) => (
                        <div key={key}>
                            <dt>{t(key)}</dt>
                            <dd>{stats.data ? format.number(stats.data[key]) : '…'}</dd>
                        </div>
                    ))}
                </dl>
            )}
            <p className="fine-print">{t('ownerOnly')}</p>
            <p className="share-url" dir="ltr">
                <span>{url}</span>
            </p>
            <LinkTools key={url} url={url} />
            <div className="form-stack">
                <label className="check-field">
                    <input
                        type="checkbox"
                        role="switch"
                        checked={profile.receiveMessages}
                        disabled={save.isPending}
                        onChange={(event) => save.mutate({ receiveMessages: event.target.checked })}
                    />
                    {t('receive')}
                </label>
                <label className="check-field">
                    <input
                        type="checkbox"
                        role="switch"
                        checked={profile.profilePublic}
                        disabled={save.isPending}
                        onChange={(event) => {
                            save.reset();
                            setConfirm(event.target.checked);
                        }}
                    />
                    {t('public')}
                </label>
                {save.isError && confirm === undefined && <Failure error={save.error} />}
            </div>
            {confirm !== undefined && (
                <Confirm
                    title={edit(confirm ? 'showProfile' : 'hideProfile')}
                    body={reply(confirm ? 'publicHelp' : 'profileHidden')}
                    action={edit(confirm ? 'showProfile' : 'hideProfile')}
                    busy={save.isPending}
                    error={save.isError ? <Failure error={save.error} /> : undefined}
                    onClose={() => setConfirm(undefined)}
                    onConfirm={() => save.mutate({ profilePublic: confirm })}
                />
            )}
        </section>
    );
}

export default function MyProfile() {
    const t = useTranslations('myProfile');
    const locale = useLocale();
    const origin = usePublicOrigin();
    const [visitor, setVisitor] = useState(false);
    const account = useQuery(profileQuery);
    const stats = useQuery({
        queryKey: ['private', 'profile', 'stats'],
        queryFn: ({ signal }) => getProfileStats(signal)
    });
    if (!account.data) return <Loading block />;
    const profile = account.data;
    // This page is the profile, so its link is the profile link; the message link lives under Share.
    const path = profilePath(profile.publicLinkId, locale);
    const url = new URL(profilePath(profile.publicLinkId), origin).href;
    const base = '/' + locale + '/app';
    const emptyFeed = (
        <div className="panel empty owner-empty">
            <Inbox size={22} aria-hidden="true" />
            <p>{t(stats.data?.received === 0 ? 'emptyNoMessages' : 'emptyFeed')}</p>
            <Link
                className="button secondary"
                href={base + (stats.data?.received === 0 ? '/share' : '/inbox')}
            >
                {t(stats.data?.received === 0 ? 'shareLink' : 'openInbox')}
            </Link>
        </div>
    );
    return (
        <div className="app-flow">
            <header className="page-heading my-profile-heading">
                <div>
                    <h1>{t('title')}</h1>
                    <p>{t(visitor ? 'visitorIntro' : 'intro')}</p>
                </div>
                <label className="check-field">
                    <input
                        type="checkbox"
                        role="switch"
                        checked={visitor}
                        onChange={(event) => setVisitor(event.target.checked)}
                    />
                    {t('preview')}
                </label>
            </header>
            {!profile.profilePublic && (
                <p role="status" className="notice">
                    <EyeOff size={18} aria-hidden="true" />
                    {t('hidden')}
                </p>
            )}
            <div className="social-flow">
                <PublicIdentity
                    locale={locale}
                    // Visitors see the message link only while it is public.
                    profile={{
                        ...profile,
                        publicHandle: isOpenLink(profile.publicHandle) ? profile.publicHandle : null
                    }}
                    linkId={profile.publicLinkId}
                    privateMedia
                    actions={
                        visitor ? undefined : (
                            <div className="button-row">
                                <Link className="button primary" href={base + '/settings#personal'}>
                                    <Pencil size={16} />
                                    {t('edit')}
                                </Link>
                                {profile.profilePublic && (
                                    <Link className="button secondary" href={path} prefetch={false}>
                                        {t('openPublic')}
                                        <ExternalLink size={16} />
                                    </Link>
                                )}
                            </div>
                        )
                    }
                />
                {!visitor && <OwnerPanel profile={profile} url={url} />}
                <PublicProfileFeed owner profile={profile} empty={visitor ? undefined : emptyFeed} />
            </div>
        </div>
    );
}
