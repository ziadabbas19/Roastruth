import { publicReply } from '@/lib/public-data';
import { isLocale } from '@/i18n/locales';
import { imageHeaders, versionedPng } from '@/features/share/social-image';
import { qaImageSvg, qaImageVersion } from '@/features/share/qa-image';

export const dynamic = 'force-dynamic';

export async function GET(
    request: Request,
    { params }: { params: Promise<{ slug: string; locale: string }> }
) {
    const { slug, locale } = await params;
    const format = new URL(request.url).searchParams.get('format') === 'story' ? 'story' : 'social';
    const data = isLocale(locale) && (await publicReply(slug));
    if (!data) return new Response(null, { status: 404, headers: imageHeaders });
    return versionedPng(request, `${qaImageVersion(data.reply, locale)}-${format}`, () =>
        qaImageSvg(data.reply, locale, format)
    );
}
