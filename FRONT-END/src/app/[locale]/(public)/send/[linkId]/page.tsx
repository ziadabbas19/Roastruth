import { notFound, redirect } from 'next/navigation';
import { messagePath } from '@/lib/links';
import { linkAddress } from '@/lib/public-data';

type Props = { params: Promise<{ linkId: string }> };

/** Older /send/{id} links open the account's message link while that link is public. */
export default async function SendPage({ params }: Props) {
    const address = await linkAddress((await params).linkId);
    if (!address) notFound();
    redirect(messagePath(address.publicHandle));
}
