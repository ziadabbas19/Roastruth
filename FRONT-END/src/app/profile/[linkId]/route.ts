import type { NextRequest } from 'next/server';
import { localeRedirect } from '@/lib/locale-redirect';
import { profilePath } from '@/lib/links';

export async function GET(request: NextRequest, context: { params: Promise<{ linkId: string }> }) {
    return localeRedirect(request, profilePath((await context.params).linkId));
}
