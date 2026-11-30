'use client';

import { useCallback, useSyncExternalStore, type ReactNode } from 'react';
import { useLocale } from 'next-intl';
import { deviceTimeZone, formatDateTime, type DateTimeStyle } from '@/lib/date-time';

/* The device zone can change while the tab is open (travel, OS setting), so re-read it on return. */
function subscribe(update: () => void) {
    window.addEventListener('focus', update);
    document.addEventListener('visibilitychange', update);
    return () => {
        window.removeEventListener('focus', update);
        document.removeEventListener('visibilitychange', update);
    };
}

/**
 * The server cannot know the viewer's time zone, so it renders no date text and the
 * browser fills it in after hydration. Client-side renders format immediately.
 */
export function useDateTimeFormatter() {
    const locale = useLocale();
    const timeZone = useSyncExternalStore(subscribe, deviceTimeZone, () => null);
    return useCallback(
        (value: string | Date, style?: DateTimeStyle) =>
            timeZone ? formatDateTime(value, locale, timeZone, style) : '',
        [locale, timeZone]
    );
}

export function LocalTime({
    value,
    style,
    className,
    children
}: {
    value: string;
    style?: DateTimeStyle;
    className?: string;
    children?: (formatted: string) => ReactNode;
}) {
    const text = useDateTimeFormatter()(value, style);
    return (
        <time dateTime={value} className={className}>
            {text && (children ? children(text) : text)}
        </time>
    );
}
