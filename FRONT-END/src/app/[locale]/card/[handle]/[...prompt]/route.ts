import { cardSvg } from '@/features/studio/card';
import {
    imageFormat,
    imageHeaders,
    pngResponse,
    publicCardMedia,
    socialLogo
} from '@/features/share/social-image';
import { isLocale } from '@/i18n/locales';
import { publicPrompt } from '@/lib/public-data';
import { publicOrigin } from '@/lib/site';
export const dynamic = 'force-dynamic';
export async function GET(
    request: Request,
    { params }: { params: Promise<{ locale: string; handle: string; prompt: string[] }> }
) {
    const { locale, handle, prompt } = await params;
    const p = isLocale(locale) && (await publicPrompt(handle, prompt.join('/')));
    if (!p) return new Response(null, { status: 404, headers: imageHeaders });
    const format = imageFormat(request);
    if (!format) return new Response(null, { status: 400, headers: imageHeaders });
    const [logo, background, avatar] = await Promise.all([
        socialLogo(p.design.color),
        p.backgroundId
            ? publicCardMedia('studio/p/' + encodeURIComponent(p.handle) + '/' + p.path + '/background')
            : undefined,
        p.avatarKey && p.avatarLink
            ? publicCardMedia('users/' + p.avatarLink + '/avatar/' + p.avatarKey)
            : undefined
    ]);
    return pngResponse(
        cardSvg({
            question: p.snapshot,
            design: p.design,
            format,
            locale,
            url: publicOrigin() + '/' + encodeURIComponent(p.handle) + '/' + p.path,
            handle: p.handle,
            logo,
            background,
            avatar
        })
    );
}
