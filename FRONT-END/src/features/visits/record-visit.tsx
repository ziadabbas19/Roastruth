'use client';

import { useEffect } from 'react';
import { recordVisit, type VisitedLink } from '@/lib/api';
import { useSettled } from '@/lib/settled';
import { visitSource } from './source';

/**
 * Reports one visit to this link once the page has loaded and is on screen, so link previews,
 * prerendered pages and background tabs do not count. The server decides whether it counts.
 */
export function RecordVisit({ link }: { link: VisitedLink }) {
    const settled = useSettled();
    useEffect(() => {
        if (!settled) return;
        const stop = () => document.removeEventListener('visibilitychange', report);
        function report() {
            if (document.visibilityState !== 'visible') return;
            stop();
            recordVisit(link, visitSource(document.referrer, window.location.hostname)).catch(() => {});
        }
        document.addEventListener('visibilitychange', report);
        report();
        return stop;
    }, [settled, link]);
    return null;
}
