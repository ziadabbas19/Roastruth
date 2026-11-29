'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { Confirm } from '@/components/confirm';
import { Failure, Loading } from '@/components/feedback';
import { revokeSession, sessionsQuery, type ActiveSession } from '@/lib/account-api';

export function ActiveSessions() {
    const t = useTranslations('activeSessions');
    const format = useFormatter();
    const client = useQueryClient();
    const sessions = useQuery(sessionsQuery);
    const [selected, select] = useState<ActiveSession | 'others'>();
    const revoke = useMutation({
        mutationFn: revokeSession,
        onSuccess: async () => {
            select(undefined);
            await client.invalidateQueries({ queryKey: sessionsQuery.queryKey });
        }
    });
    const date = (value: string) =>
        format.dateTime(new Date(value), { dateStyle: 'medium', timeStyle: 'short' });
    const title = selected === 'others' ? t('others') : t('revoke');
    return (
        <div className="form-stack">
            <h3>{t('title')}</h3>
            {sessions.isPending && <Loading />}
            {sessions.isError && <Failure error={sessions.error} retry={() => void sessions.refetch()} />}
            {sessions.data && (
                <ul className="session-list">
                    {sessions.data.map((session) => (
                        <li className="session-item" key={session.id}>
                            <div className="session-title">
                                <strong>{t(session.device?.type || 'unknown')}</strong>
                                {session.current && <span className="fine-print">{t('current')}</span>}
                            </div>
                            <dl>
                                <dt>{t('browser')}</dt>
                                <dd>{session.device?.browser || t('unavailable')}</dd>
                                <dt>{t('os')}</dt>
                                <dd>{session.device?.os || t('unavailable')}</dd>
                                <dt>{t('activity')}</dt>
                                <dd>
                                    <time dateTime={session.lastActiveAt}>{date(session.lastActiveAt)}</time>
                                </dd>
                                <dt>{t('created')}</dt>
                                <dd>
                                    <time dateTime={session.createdAt}>{date(session.createdAt)}</time>
                                </dd>
                                <dt>{t('expires')}</dt>
                                <dd>
                                    <time dateTime={session.expiresAt}>{date(session.expiresAt)}</time>
                                </dd>
                            </dl>
                            <button
                                type="button"
                                className="button secondary"
                                onClick={() => select(session)}
                            >
                                {t('revoke')}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {sessions.data?.some((session) => !session.current) && (
                <div className="button-row">
                    <button type="button" className="button secondary" onClick={() => select('others')}>
                        {t('others')}
                    </button>
                </div>
            )}
            {selected && (
                <Confirm
                    title={title}
                    body={t(
                        selected === 'others'
                            ? 'confirmOthers'
                            : selected.current
                              ? 'confirmCurrent'
                              : 'confirmOne'
                    )}
                    action={title}
                    busy={revoke.isPending}
                    error={revoke.isError ? <Failure error={revoke.error} /> : undefined}
                    onClose={() => {
                        revoke.reset();
                        select(undefined);
                    }}
                    onConfirm={() => revoke.mutate(selected)}
                />
            )}
        </div>
    );
}
