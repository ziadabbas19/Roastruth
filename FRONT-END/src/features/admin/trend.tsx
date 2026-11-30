'use client';

import { useState } from 'react';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { dateOnlyStyle, formatDateTime } from '@/lib/date-time';

/** Days are calendar dates in the viewer's zone already; read them as UTC so none shifts. */
export function useDayLabel() {
    const locale = useLocale();
    return (day: string) => formatDateTime(day + 'T00:00:00Z', locale, 'UTC', dateOnlyStyle);
}

/** One metric per chart, on its own scale. Hovering or focusing a bar shows its value. */
export function Trend<Day extends { day: string }>({
    label,
    daily,
    metric,
    total
}: {
    label: string;
    daily: Day[];
    metric: { [K in keyof Day]: Day[K] extends number ? K : never }[keyof Day];
    /** Shown instead of the sum when the range total isn't additive, like distinct users. */
    total?: number;
}) {
    const t = useTranslations('admin');
    const format = useFormatter();
    const dayLabel = useDayLabel();
    const [active, setActive] = useState<number>();
    const values = daily.map((point) => point[metric] as number);
    const max = Math.max(1, ...values);
    const shownTotal = total ?? values.reduce((sum, value) => sum + value, 0);
    const width = 100 / daily.length;
    return (
        <figure className="panel admin-trend">
            <figcaption>
                <span>{label}</span>
                <strong>{format.number(shownTotal)}</strong>
            </figcaption>
            <p className="admin-trend-value" aria-live="polite">
                {active === undefined
                    ? ' '
                    : `${dayLabel(daily[active].day)}: ${format.number(values[active])}`}
            </p>
            <svg
                viewBox="0 0 100 40"
                preserveAspectRatio="none"
                role="img"
                aria-label={label + ': ' + format.number(shownTotal)}
                onMouseLeave={() => setActive(undefined)}
            >
                <line x1="0" x2="100" y1="40" y2="40" className="admin-trend-axis" />
                {values.map((value, index) => {
                    const height = (value / max) * 38;
                    return (
                        <g key={daily[index].day} onMouseEnter={() => setActive(index)}>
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
                            <th scope="col">{label}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {daily.map((point, index) => (
                            <tr key={point.day}>
                                <td>{dayLabel(point.day)}</td>
                                <td>{format.number(values[index])}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </details>
        </figure>
    );
}

/** A label and value list of figures, used for totals and counts. */
export function Stats({ items }: { items: [label: string, value: React.ReactNode][] }) {
    return (
        <dl className="owner-stats admin-totals">
            {items.map(([label, value]) => (
                <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                </div>
            ))}
        </dl>
    );
}
