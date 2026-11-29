import { cardSvg } from '@/features/studio/card';
import { anonymousCard, defaultPersonalDesign, personalCardDesign } from '@/features/share/personal-card';
import {
    imageFormat,
    imageHeaders,
    pngResponse,
    publicCardMedia,
    socialLogo
} from '@/features/share/social-image';
import { isLocale } from '@/i18n/locales';
import { publicAddress, publicProfile } from '@/lib/public-data';
import { publicOrigin } from '@/lib/site';

export const dynamic = 'force-dynamic';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ locale: string; handle: string }> }
) {
    const { locale, handle } = await params;
    const address = isLocale(locale) && (await publicAddress(handle));
    if (!address || !address.receiveMessages)
        return new Response(null, { status: 404, headers: imageHeaders });
    const format = imageFormat(request);
    if (!format) return new Response(null, { status: 400, headers: imageHeaders });
    const design = personalCardDesign(address.shareDesign ?? defaultPersonalDesign);
    const profile = design.avatar && address.profilePublic ? await publicProfile(address.publicLinkId) : null;
    const [logo, avatar] = await Promise.all([
        socialLogo(design.color),
        profile?.profile.avatarKey
            ? publicCardMedia('users/' + address.publicLinkId + '/avatar/' + profile.profile.avatarKey)
            : undefined
    ]);
    return pngResponse(
        cardSvg({
            question: anonymousCard,
            design,
            format,
            locale,
            url: publicOrigin() + '/' + encodeURIComponent(address.publicHandle),
            handle: address.publicHandle,
            logo,
            avatar
        })
    );
}
