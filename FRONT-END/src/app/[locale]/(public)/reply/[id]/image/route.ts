import { publicReply } from '@/lib/public-data';
import { isLocale } from '@/i18n/locales';
import { imageHeaders } from '@/features/share/social-image';
import { qaImagePath } from '@/features/share/qa-share';

export async function GET(request: Request, { params }: { params: Promise<{ id: string; locale: string }> }) {
    const { id, locale } = await params;
    const data = isLocale(locale) && (await publicReply(id));
    if (!data) return new Response(null, { status: 404, headers: imageHeaders });
    const { search } = new URL(request.url);
    return new Response(null, {
        status: 308,
        headers: { ...imageHeaders, Location: qaImagePath(locale, data.reply.slug) + search }
    });
}
