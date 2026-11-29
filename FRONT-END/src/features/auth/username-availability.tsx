'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Check, LoaderCircle } from 'lucide-react';
import { checkUsername, httpStatus, publicApi } from '@/lib/api';

export const validUsername = (username: string) =>
    username.length >= 3 && username.length <= 64 && !/[^A-Za-z0-9_]/.test(username);

type Availability = {
    status: 'available' | 'unavailable' | 'invalid' | 'checking';
    suggestions?: string[];
};

export function useUsernameAvailability(username: string, owner = false): Availability | undefined {
    const [debounced, setDebounced] = useState('');
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(username), 500);
        return () => clearTimeout(timer);
    }, [username]);
    const valid = validUsername(username);
    const query = useQuery({
        queryKey: owner ? ['private', 'username-availability', debounced] : ['signup-username', debounced],
        enabled: valid && username === debounced,
        queryFn: async ({ signal }): Promise<Availability> => {
            if (owner) {
                try {
                    return { status: (await checkUsername(debounced, signal)) ? 'available' : 'unavailable' };
                } catch (error) {
                    if (httpStatus(error) === 400) return { status: 'unavailable' };
                    throw error;
                }
            }
            return (
                await publicApi.get<Availability>('/auth/username', {
                    params: { username: debounced },
                    signal
                })
            ).data;
        }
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
    onChoose?: (username: string) => void;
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
            {onChoose && !!suggestions?.length && (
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
