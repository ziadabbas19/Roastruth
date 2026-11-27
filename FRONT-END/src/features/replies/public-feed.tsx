'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { getPublicFeed, httpStatus, type PublicAuthor, type PublicFeed } from '@/lib/api';
import { Failure } from '@/components/feedback';
import { PublicAnswerCard } from './public-answer';

export function PublicProfileFeed({ initial, profile }: { initial: PublicFeed; profile: PublicAuthor }) {
    const t = useTranslations('reply');
    const common = useTranslations('common');
    const query = useInfiniteQuery({
        queryKey: ['public', 'feed', profile.publicLinkId],
        initialPageParam: null as string | null,
        initialData: { pages: [initial], pageParams: [null] },
        queryFn: ({ pageParam, signal }) => getPublicFeed(profile.publicLinkId, pageParam, signal),
        getNextPageParam: (page) => page.nextCursor,
        staleTime: 0,
        gcTime: 0
    });
    if (httpStatus(query.error) === 404) return <p className="panel empty">{t('unavailable')}</p>;
    const answers = new Map(
        query.data.pages.flatMap((page) =>
            page.replies.map((answer) => [answer.publicReplyId, answer] as const)
        )
    );
    return (
        <section className="public-feed">
            <h2>{t('publishedTitle')}</h2>
            {answers.size ? (
                [...answers.values()].map((answer) => (
                    <PublicAnswerCard key={answer.publicReplyId} answer={answer} profile={profile} />
                ))
            ) : (
                <p className="panel empty">{t('emptyFeed')}</p>
            )}
            {query.isError && <Failure error={query.error} retry={() => void query.refetch()} />}
            {query.hasNextPage && (
                <button
                    className="button secondary load-more"
                    type="button"
                    disabled={query.isFetching}
                    onClick={() => void query.fetchNextPage()}
                >
                    {query.isFetchingNextPage ? common('loading') : t('more')}
                </button>
            )}
        </section>
    );
}
