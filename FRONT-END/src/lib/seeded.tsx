import { dehydrate, HydrationBoundary, QueryClient, type QueryKey } from '@tanstack/react-query';
import { headers } from 'next/headers';
import { privateGet } from './public-data';

export interface Seed {
    key: QueryKey;
    /** The API path under /api, read with the browser's cookies. */
    path: string;
    /** The part of the response the query holds. */
    pick?: (data: never) => unknown;
}

/**
 * Renders its children with the signed-in account's data already in the query cache, read on the
 * server in parallel, so the first screen needs no spinner. A missing answer is fetched in the browser.
 */
export async function Seeded({ seeds, children }: { seeds: Seed[]; children: React.ReactNode }) {
    const cookie = (await headers()).get('cookie') || '';
    const client = new QueryClient();
    await Promise.all(
        seeds.map(async ({ key, path, pick }) => {
            const data = await privateGet(path, cookie);
            if (data !== null) client.setQueryData(key, pick ? pick(data as never) : data);
        })
    );
    return <HydrationBoundary state={dehydrate(client)}>{children}</HydrationBoundary>;
}
