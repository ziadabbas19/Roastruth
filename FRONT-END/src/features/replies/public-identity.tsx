import Link from 'next/link';
import { Send } from 'lucide-react';
import { Avatar } from '@/components/avatar';
import { ProfileCover } from '@/components/profile-cover';
import { ProfileActions } from './profile-actions';
import { platforms, SocialIcon } from '@/components/social-icon';
import { socialFields, type PublicAuthor, type PublicProfile } from '@/lib/api';
import { messagePath, profilePath } from '@/lib/links';

import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export function PublicIdentity({
    profile,
    linkId,
    locale,
    preview,
    showProfileLink,
    mayOwn = false,
    privateMedia = false,
    actions
}: {
    profile: PublicProfile | PublicAuthor;
    linkId: string;
    locale: string;
    preview?: boolean;
    showProfileLink?: boolean;
    mayOwn?: boolean;
    /** Load avatar and cover through the owner's routes, which work while the profile is hidden. */
    privateMedia?: boolean;
    /** Replaces the visitor buttons. */
    actions?: React.ReactNode;
}) {
    const { reply, send } = locale === 'ar' ? ar : en;
    const name = profile.displayName || profile.username;
    const full = 'coverKey' in profile;
    const mediaLink = preview || privateMedia ? undefined : linkId;
    return (
        <header className={`panel social-identity${full ? ' social-identity-covered' : ''}`}>
            {full && (
                <ProfileCover
                    coverKey={profile.coverKey}
                    coverPreset={profile.coverPreset}
                    linkId={mediaLink}
                />
            )}
            <div className="social-identity-body">
                <div className="social-identity-main">
                    <Avatar name={name} avatarKey={profile.avatarKey} linkId={mediaLink} />
                    <div>
                        <h1 dir="auto">{name}</h1>
                        <bdi className="profile-handle">@{profile.username}</bdi>
                    </div>
                </div>
                {'bio' in profile && profile.bio && (
                    <p dir="auto" className="message-content">
                        {profile.bio}
                    </p>
                )}
                {'bio' in profile && socialFields.some((field) => profile[field]) && (
                    <div className="button-row profile-socials">
                        {socialFields.map((field) => {
                            const url = profile[field];
                            if (!url) return null;
                            const label = field === 'websiteUrl' ? reply.website : platforms[field].title;
                            const content = (
                                <>
                                    <SocialIcon field={field} />
                                    {label}
                                </>
                            );
                            if (preview)
                                return (
                                    <span key={field} className="button secondary small">
                                        {content}
                                    </span>
                                );
                            return (
                                <a
                                    key={field}
                                    href={url}
                                    target="_blank"
                                    rel="noopener noreferrer me"
                                    className="button secondary small"
                                >
                                    {content}
                                </a>
                            );
                        })}
                    </div>
                )}
                {actions}
                {!preview && !actions && (
                    <div className="button-row">
                        {/* A custom message link stays off the profile: no handle, nothing to send to. */}
                        {profile.publicHandle &&
                            (profile.receiveMessages ? (
                                <Link
                                    className="button primary"
                                    href={messagePath(profile.publicHandle)}
                                    prefetch={false}
                                >
                                    <Send size={17} className="directional" />
                                    {send.submit}
                                </Link>
                            ) : (
                                <span className="fine-print">{send.paused}</span>
                            ))}
                        {full && (
                            <ProfileActions
                                username={profile.username}
                                handle={profile.publicHandle}
                                linkId={linkId}
                                mayOwn={mayOwn}
                                receiveMessages={profile.receiveMessages}
                            />
                        )}
                        {showProfileLink && (
                            <Link
                                className="button secondary"
                                href={profilePath(profile.username, locale)}
                                prefetch={false}
                            >
                                {send.profile}
                            </Link>
                        )}
                    </div>
                )}
            </div>
        </header>
    );
}
