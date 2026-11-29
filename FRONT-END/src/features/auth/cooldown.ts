import { useEffect, useState } from 'react';

export function useCodeCooldown() {
    const [seconds, setSeconds] = useState(0);
    useEffect(() => {
        if (!seconds) return;
        const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
        return () => clearTimeout(timer);
    }, [seconds]);
    return { seconds, start: () => setSeconds(60) };
}
