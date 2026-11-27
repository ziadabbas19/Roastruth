import { NextRequest, NextResponse } from 'next/server';

export async function GET(request: NextRequest, context: { params: Promise<{ linkId: string }> }) {
    const { linkId } = await context.params;
    const locale = request.cookies.get('roastruth_locale')?.value === 'ar' ? 'ar' : 'en';
    return new NextResponse(null, {
        status: 307,
        headers: {
            Location: '/' + locale + '/send/' + encodeURIComponent(linkId),
            'Cache-Control': 'private, no-store'
        }
    });
}
