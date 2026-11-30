'use client';

import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { getOverview, type DailyPoint } from '@/lib/admin-api';
import { dateOnlyStyle, formatDateTime } from '@/lib/date-time';

const metrics = ['signups', 'messages', 'published', 'followUps', 'reports'] as const;
type Metric = (typeof metrics)[number];

/** One metric per chart, each on its own scale. Hovering or focusing a bar shows its value. */
function Trend({ metric, daily }: { metric: Metric; daily: DailyPoint[] }) {
    const t = useTranslations('admin');
    const format = useFormatter();
    const locale = useLocale();
    const [active, setActive] = useState<number>();
    const values = daily.map((point) => point[metric]);
    const max = Math.max(1, ...values);
    const total = values.reduce((sum, value) => sum + value, 0);
    const width = 100 / daily.length;
    // Days are calendar dates in the viewer's zone already; read them as UTC so none shifts.
    const day = (value: string) => formatDateTime(value + 'T00:00:00Z', locale, 'UTC', dateOnlyStyle);
    const shown = active === undefined ? undefined : daily[active];
    return (
        <figure className="panel admin-trend">
            <figcaption>
                <span>{t('trend.' + metric)}</span>
                <strong>{format.number(total)}</strong>
            </figcaption>
            <p className="admin-trend-value" aria-live="polite">
                {shown ? `${day(shown.day)}: ${format.number(shown[metric])}` : ' '}
            </p>
            <svg
                viewBox="0 0 100 40"
                preserveAspectRatio="none"
                role="img"
                aria-label={t('trend.' + metric) + ': ' + format.number(total)}
                onMouseLeave={() => setActive(undefined)}
            >
                <line x1="0" x2="100" y1="40" y2="40" className="admin-trend-axis" />
                {daily.map((point, index) => {
                    const height = (point[metric] / max) * 38;
                    return (
                        <g key={point.day} onMouseEnter={() => setActive(index)}>
                            <rect x={index * width} y="0" width={width} height="40" fill="transparent" />
                            <rect
                                x={index * width + width * 0.15}
                                y={40 - height}
                                width={width * 0.7}
                                height={height}
                                rx="0.6"
                                className={active === index ? 'admin-trend-bar active' : 'admin-trend-bar'}
                            />
                        </g>
                    );
                })}
            </svg>
            <details>
                <summary>{t('table')}</summary>
                <table className="admin-table">
                    <thead>
                        <tr>
                            <th scope="col">{t('day')}</th>
                            <th scope="col">{t('trend.' + metric)}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {daily.map((point) => (
                            <tr key={point.day}>
                                <td>{day(point.day)}</td>
                                <td>{format.number(point[metric])}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
        </figure>
    );
}

export default function AdminOverview() {
    const t = useTranslations('admin');
    const format = useFormatter();
    const [days, setDays] = useState(30);
    const overview = useQuery({
        queryKey: ['private', 'admin', 'overview', days],
        queryFn: ({ signal }) => getOverview(days, signal),
        staleTime: 60000
    });
    return (
        <div className="app-flow">
            <header className="page-heading admin-heading">
                <h1>{t('overview')}</h1>
                <label className="field">
                    {t('range')}
                    <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                        {[7, 30, 90].map((value) => (
                            <option key={value} value={value}>
                                {t('days', { count: value })}
                            </option>
                        ))}
                    </select>
                </label>
            </header>
            {overview.isPending ? (
                <Loading block />
            ) : overview.isError ? (
                <Failure error={overview.error} retry={() => void overview.refetch()} />
            ) : (
                <>
                    <dl className="owner-stats admin-totals">
                        {(Object.keys(overview.data.totals) as (keyof typeof overview.data.totals)[]).map(
                            (key) => (
                                <div key={key}>
                                    <dt>{t('total.' + key)}</dt>
                                    <dd>{format.number(overview.data.totals[key])}</dd>
                                </div>
                            )
                        )}
                    </dl>
                    <div className="admin-trends">
                        {metrics.map((metric) => (
                            <Trend key={metric} metric={metric} daily={overview.data.daily} />
                        ))}
                    </div>
                    <p className="fine-print">{t('timeZone', { zone: overview.data.timeZone })}</p>
                </>
            )}
        </div>
    );
}
