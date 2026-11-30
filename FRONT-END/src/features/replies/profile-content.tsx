import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { PublicIdentity } from '@/features/replies/public-identity';
import { PublicProfileFeed } from '@/features/replies/public-feed';
import { publicFeed, publicProfile } from '@/lib/public-data';
import { isLocale } from '@/i18n/locales';
import { hasSession } from '@/lib/site';

type Props = { params: Promise<{ locale: string; linkId: string }> };
export async function ProfileContent({ params, composer }: Props & { composer?: React.ReactNode }) {
    const { linkId, locale } = await params;
    if (!isLocale(locale)) notFound();
    const [data, feed, jar] = await Promise.all([publicProfile(linkId), publicFeed(linkId), cookies()]);
    const mayOwn = hasSession(jar);
    if (!data || !feed) notFound();
    return (
        <div className="container social-flow">
            <PublicIdentity
                locale={locale}
                profile={data.profile}
                linkId={linkId}
                mayOwn={mayOwn}
                composer={Boolean(composer)}
            />
            {composer}
            <PublicProfileFeed initial={feed} profile={{ ...data.profile, publicLinkId: linkId }} />
        </div>
    );
}
