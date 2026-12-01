'use client';

import { useEffect, useState } from 'react';
import { useIsFetching } from '@tanstack/react-query';

/**
 * True once the page has loaded and its first data has arrived, and then for good. Background
 * work such as prefetching other pages waits for it, so it never competes with the first screen.
 */
export function useSettled() {
    const fetching = useIsFetching();
    const [loaded, setLoaded] = useState(false);
    const [settled, setSettled] = useState(false);
    useEffect(() => {
        const load = () => setLoaded(true);
        if (document.readyState === 'complete') load();
        else window.addEventListener('load', load, { once: true });
        return () => window.removeEventListener('load', load);
    }, []);
    useEffect(() => {
        if (settled || !loaded || fetching) return;
        const timer = window.setTimeout(() => setSettled(true), 300);
        return () => window.clearTimeout(timer);
    }, [settled, loaded, fetching]);
    return settled;
}
