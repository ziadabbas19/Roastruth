import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import PublicMessage from '@/features/messages/public-message';
import { isPublicLink } from '@/lib/links';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

type Props = { params: Promise<{ locale: string; linkId: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
    return {
        title: ((await params).locale === 'ar' ? ar : en).send.profileTitle,
        robots: { index: false, follow: false }
    };
}
export default async function ProfilePage({ params }: Props) {
    const { linkId } = await params;
    if (!isPublicLink(linkId)) notFound();
    return <PublicMessage id={linkId} profileOnly />;
}
