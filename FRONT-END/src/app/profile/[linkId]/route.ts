import type { NextRequest } from 'next/server';
import { localeRedirect } from '@/lib/locale-redirect';

export async function GET(request: NextRequest, context: { params: Promise<{ linkId: string }> }) {
    return localeRedirect(request, '/profile/' + encodeURIComponent((await context.params).linkId));
}
