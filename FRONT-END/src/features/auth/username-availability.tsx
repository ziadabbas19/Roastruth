'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Check, LoaderCircle } from 'lucide-react';
import { publicApi } from '@/lib/api';

export const validUsername = (username: string) =>
    /^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} _-]{2,63}$/u.test(username.trim());

type Availability = {
    status: 'available' | 'unavailable' | 'invalid' | 'checking';
    suggestions?: string[];
};

export function useUsernameAvailability(value: string): Availability | undefined {
    const username = value.trim();
    const [debounced, setDebounced] = useState('');
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(username), 500);
        return () => clearTimeout(timer);
    }, [username]);
    const valid = validUsername(username);
    const query = useQuery({
        queryKey: ['signup-username', debounced],
        enabled: valid && username === debounced,
        queryFn: async ({ signal }) =>
            (await publicApi.get<Availability>('/auth/username', { params: { username: debounced }, signal }))
                .data
    });
    if (!username) return;
    if (!valid) return { status: 'invalid' };
    if (username !== debounced || query.isFetching) return { status: 'checking' };
    if (!query.isError) return query.data;
}

export function UsernameStatus({
    id,
    result,
    onChoose
}: {
    id: string;
    result?: Availability;
    onChoose: (username: string) => void;
}) {
    const t = useTranslations('auth');
    if (!result) return null;
    const { status, suggestions } = result;
    return (
        <div id={id}>
            <small role="status" className={'username-status ' + status}>
                {status === 'checking' && <LoaderCircle className="spin" size={14} aria-hidden="true" />}
                {status === 'available' && <Check size={15} aria-hidden="true" />}
                {t(status === 'invalid' ? 'badUsername' : status)}
            </small>
            {!!suggestions?.length && (
                <div className="button-row" aria-label={t('suggestions')}>
                    {suggestions.map((name) => (
                        <button
                            key={name}
                            type="button"
                            className="button secondary small"
                            onClick={() => onChoose(name)}
                        >
                            <bdi>{name}</bdi>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
