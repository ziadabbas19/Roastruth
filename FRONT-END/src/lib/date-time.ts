/**
 * The API sends instants as UTC ISO strings. They are shown in the viewer's device
 * time zone, resolved by IANA name so daylight saving rules apply on every date.
 */
export type DateTimeStyle = Pick<Intl.DateTimeFormatOptions, 'dateStyle' | 'timeStyle'>;

export const defaultDateTimeStyle: DateTimeStyle = { dateStyle: 'medium', timeStyle: 'short' };

export const dateOnlyStyle: DateTimeStyle = { dateStyle: 'medium' };

/** The start of the device's day, today or a number of days ago. */
export function daysAgo(days: number) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - days);
    return date;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

export function formatDateTime(
    value: string | Date,
    locale: string,
    timeZone: string,
    style: DateTimeStyle = defaultDateTimeStyle
): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const key = [locale, timeZone, style.dateStyle, style.timeStyle].join('|');
    let formatter = formatters.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(locale, { ...style, timeZone });
        formatters.set(key, formatter);
    }
    return formatter.format(date);
}

export function deviceTimeZone(): string {
    try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
        return 'UTC';
    }
}
