'use client';

import Link from 'next/link';
import { ArrowLeft, ChevronRight, CircleHelp, Eye, MessageCircle, UserRound } from 'lucide-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { Failure, Loading } from '@/components/feedback';
import { LocalTime, useDateTimeFormatter } from '@/components/local-time';
import { label } from '@/features/library/types';
import { getVisits, type Visit } from '@/lib/api';
import { dateOnlyStyle, daysAgo } from '@/lib/date-time';
import { visitCountQuery, visitsKey } from '@/lib/queries';

/** Each kind of link, with the page where its owner manages it. */
const kinds = {
    message: [MessageCircle, '/share'],
    profile: [UserRound, '/profile'],
    question: [CircleHelp, '/studio']
} as const;

function VisitRow({ visit, base }: { visit: Visit; base: string }) {
    const t = useTranslations('visits');
    const locale = useLocale();
    const [Icon, path] = kinds[visit.kind];
    const link = (
        <>
            {t(visit.kind)}
            {visit.ending && (
                <>
                    {' '}
                    <bdi>~{visit.ending}</bdi>
                </>
            )}
        </>
    );
    return (
        <li>
            <Link href={base + path} prefetch={false}>
                <Icon className="visit-icon" size={20} aria-hidden="true" />
                <span className="visit-link">
                    {visit.question ? (
                        <>
                            <strong dir="auto">{label(visit.question, locale)}</strong>
                            <small>{link}</small>
                        </>
                    ) : (
                        <strong>{link}</strong>
                    )}
                    <small>{t('source.' + visit.source)}</small>
                </span>
                <LocalTime value={visit.visitedAt} style={{ timeStyle: 'short' }} />
                <ChevronRight className="directional" size={18} aria-hidden="true" />
            </Link>
        </li>
    );
}

export function Visits() {
    const t = useTranslations('visits');
    const common = useTranslations('common');
    const base = '/' + useLocale() + '/app';
    const number = useFormatter().number;
    const date = useDateTimeFormatter();
    const week = useQuery(visitCountQuery('week'));
    const list = useInfiniteQuery({
        queryKey: [...visitsKey, 'items'],
        initialPageParam: null as string | null,
        queryFn: ({ pageParam, signal }) => getVisits(pageParam, signal),
        getNextPageParam: (last) => last.next
    });
    const visits = list.data?.pages.flatMap((page) => page.items);
    const days = new Map<string, Visit[]>();
    for (const visit of visits ?? []) {
        const day = date(visit.visitedAt, dateOnlyStyle);
        days.set(day, [...(days.get(day) ?? []), visit]);
    }
    const recent = new Map([
        [date(daysAgo(1), dateOnlyStyle), t('yesterday')],
        [date(daysAgo(0), dateOnlyStyle), t('today')]
    ]);
    return (
        <div className="app-flow narrow-flow">
            <header className="visits-heading">
                <Link className="icon-button" href={base} aria-label={t('back')}>
                    <ArrowLeft className="directional" size={22} />
                </Link>
                <h1>{t('title')}</h1>
            </header>
            <section className="panel visits-total">
                <Eye size={22} aria-hidden="true" />
                <span>{t('week')}</span>
                <strong className="metric">{week.data === undefined ? '–' : number(week.data)}</strong>
            </section>
            {list.isPending && <Loading block />}
            {list.isError && <Failure error={list.error} retry={() => void list.refetch()} />}
            {visits?.length === 0 && (
                <section className="panel empty owner-empty">
                    <Eye size={28} aria-hidden="true" />
                    <h2>{t('emptyTitle')}</h2>
                    <p>{t('empty')}</p>
                    <Link className="button primary" href={base + '/share'}>
                        {t('share')}
                    </Link>
                </section>
            )}
            {[...days].map(([day, items]) => (
                <section key={day} className="visits-day">
                    <h2>{recent.get(day) ?? date(items[0].visitedAt, { dateStyle: 'full' })}</h2>
                    <ul className="panel">
                        {items.map((visit) => (
                            <VisitRow key={visit.id} visit={visit} base={base} />
                        ))}
                    </ul>
                </section>
            ))}
            {list.hasNextPage && (
                <button
                    type="button"
                    className="button secondary"
                    disabled={list.isFetchingNextPage}
                    onClick={() => void list.fetchNextPage()}
                >
                    {list.isFetchingNextPage ? common('loading') : t('more')}
                </button>
            )}
            <p className="fine-print">{t('note')}</p>
        </div>
    );
}
