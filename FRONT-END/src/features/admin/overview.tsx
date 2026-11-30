'use client';

import { useState } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { getOverview, type Overview, type OverviewRange } from '@/lib/admin-api';
import { Stats, Trend, useDayLabel } from './trend';

const presets = [7, 30, 90, 365];
const metrics = [
    'signups',
    'activeUsers',
    'messages',
    'followUps',
    'answers',
    'published',
    'reports',
    'deliveryFailures'
] as const;

function RangePicker({
    value,
    onChange
}: {
    value: OverviewRange;
    onChange: (range: OverviewRange) => void;
}) {
    const t = useTranslations('admin');
    const [custom, setCustom] = useState('from' in value);
    const [dates, setDates] = useState({ from: '', to: '' });
    // The server accepts up to a year of days.
    const valid =
        dates.from &&
        dates.to &&
        dates.from <= dates.to &&
        Date.parse(dates.to) - Date.parse(dates.from) < 366 * 86400000;
    return (
        <form
            className="admin-filters"
            onSubmit={(event) => {
                event.preventDefault();
                if (valid) onChange(dates);
            }}
        >
            <label className="field">
                {t('range')}
                <select
                    value={custom ? 'custom' : 'days' in value ? value.days : ''}
                    onChange={(event) => {
                        const next = event.target.value;
                        setCustom(next === 'custom');
                        if (next !== 'custom') onChange({ days: Number(next) });
                    }}
                >
                    {presets.map((days) => (
                        <option key={days} value={days}>
                            {t('days', { count: days })}
                        </option>
                    ))}
                    <option value="custom">{t('customRange')}</option>
                </select>
            </label>
            {custom && (
                <>
                    {(['from', 'to'] as const).map((key) => (
                        <label className="field" key={key}>
                            {t(key)}
                            <input
                                type="date"
                                required
                                value={dates[key]}
                                onChange={(event) => setDates({ ...dates, [key]: event.target.value })}
                            />
                        </label>
                    ))}
                    <button className="button secondary" disabled={!valid}>
                        {t('apply')}
                    </button>
                </>
            )}
        </form>
    );
}

function Summary({ data }: { data: Overview }) {
    const t = useTranslations('admin');
    const format = useFormatter();
    const number = (value: number) => format.number(value);
    const { totals, period } = data;
    const failures = period.delivery.map((row) => t('channels.' + row.channel) + ' ' + number(row.failed));
    return (
        <>
            <section className="admin-flow" aria-labelledby="admin-now">
                <h2 id="admin-now">{t('now')}</h2>
                <Stats
                    items={[
                        [t('total.users'), number(totals.users)],
                        [t('total.suspended'), number(totals.suspended)],
                        [t('total.openReports'), number(totals.openReports)],
                        ...(['password', 'google', 'x'] as const).map(
                            (method) =>
                                [t('method.' + method), number(totals.signIn[method])] as [string, string]
                        ),
                        ...(['verified', 'pending', 'none'] as const).map(
                            (status) =>
                                [t('emailState.' + status), number(totals.emails[status])] as [string, string]
                        )
                    ]}
                />
            </section>
            <section className="admin-flow" aria-labelledby="admin-period">
                <h2 id="admin-period">{t('inRange')}</h2>
                <Stats
                    items={[
                        ...metrics.map(
                            (metric) => [t('trend.' + metric), number(period[metric])] as [string, string]
                        ),
                        [
                            t('answerRate'),
                            period.answerRate === null
                                ? t('notAvailable')
                                : format.number(period.answerRate, {
                                      style: 'percent',
                                      maximumFractionDigits: 1
                                  })
                        ]
                    ]}
                />
                {failures.length > 0 && <p className="fine-print">{failures.join(' · ')}</p>}
            </section>
        </>
    );
}

export default function AdminOverview() {
    const t = useTranslations('admin');
    const dayLabel = useDayLabel();
    const [range, setRange] = useState<OverviewRange>({ days: 30 });
    const overview = useQuery({
        queryKey: ['private', 'admin', 'overview', range],
        queryFn: ({ signal }) => getOverview(range, signal),
        placeholderData: keepPreviousData,
        staleTime: 60000
    });
    return (
        <div className="app-flow">
            <header className="page-heading admin-heading">
                <div>
                    <h1>{t('overview')}</h1>
                    {overview.data && (
                        <p>
                            {dayLabel(overview.data.range.from)} – {dayLabel(overview.data.range.to)}
                        </p>
                    )}
                </div>
                <RangePicker value={range} onChange={setRange} />
            </header>
            {overview.isPending ? (
                <Loading block />
            ) : overview.isError ? (
                <Failure error={overview.error} retry={() => void overview.refetch()} />
            ) : (
                <>
                    <Summary data={overview.data} />
                    <div className="admin-trends">
                        {metrics.map((metric) => (
                            <Trend
                                key={metric}
                                label={t('trend.' + metric)}
                                metric={metric}
                                daily={overview.data.daily}
                                total={
                                    metric === 'activeUsers' ? overview.data.period.activeUsers : undefined
                                }
                            />
                        ))}
                    </div>
                    <p className="fine-print">
                        {t('timeZone', { zone: overview.data.timeZone })} {t('activeNote')}
                    </p>
                </>
            )}
        </div>
    );
}
