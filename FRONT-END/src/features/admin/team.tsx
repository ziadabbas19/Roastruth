'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Failure, Loading } from '@/components/feedback';
import { changeRole, getTeam, grantRole, removeRole, type Role, type TeamMember } from '@/lib/admin-api';
import { LocalTime } from '@/components/local-time';
import { dateOnlyStyle } from '@/lib/date-time';
import { ActionDialog, adminStateKey } from './access';
import { useAdminPaths } from './paths';
import { useAdmin } from './shell';

const roles: Role[] = ['owner', 'admin', 'moderator'];
const rank = { owner: 3, admin: 2, moderator: 1 };

type Change =
    | { kind: 'grant'; username: string; role: Role }
    | { kind: 'change'; member: TeamMember; role: Role }
    | { kind: 'remove'; member: TeamMember };

export default function AdminTeam() {
    const t = useTranslations('admin');
    const { base } = useAdminPaths();
    const admin = useAdmin();
    const client = useQueryClient();
    const [username, setUsername] = useState('');
    const [role, setRole] = useState<Role>('moderator');
    const [change, setChange] = useState<Change>();
    const team = useQuery({
        queryKey: ['private', 'admin', 'team'],
        queryFn: ({ signal }) => getTeam(signal)
    });
    const manage = admin.can('team.manage');
    const own = rank[admin.role];
    // The server enforces the same rules; this only hides choices that would be refused.
    const assignable = roles.filter((item) => rank[item] <= own);
    const describe = (value: Change) =>
        value.kind === 'grant'
            ? t('confirm.grant', { username: value.username, role: t('role.' + value.role) })
            : value.kind === 'change'
              ? t('confirm.changeRole', { username: value.member.username, role: t('role.' + value.role) })
              : t('confirm.removeRole', { username: value.member.username });
    return (
        <div className="app-flow">
            <header className="page-heading">
                <h1>{t('team')}</h1>
                <p>{t('teamIntro')}</p>
            </header>
            {manage && (
                <form
                    className="admin-filters panel admin-section"
                    onSubmit={(event) => {
                        event.preventDefault();
                        setChange({ kind: 'grant', username: username.trim(), role });
                    }}
                >
                    <label className="field">
                        {t('username')}
                        <input
                            value={username}
                            maxLength={64}
                            required
                            onChange={(event) => setUsername(event.target.value)}
                        />
                    </label>
                    <label className="field">
                        {t('roleLabel')}
                        <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                            {assignable.map((item) => (
                                <option key={item} value={item}>
                                    {t('role.' + item)}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button className="button primary" disabled={!username.trim()}>
                        {t('grant')}
                    </button>
                </form>
            )}
            {team.isPending ? (
                <Loading block />
            ) : team.isError ? (
                <Failure error={team.error} retry={() => void team.refetch()} />
            ) : (
                <div className="panel admin-table-wrap">
                    <table className="admin-table admin-cards">
                        <thead>
                            <tr>
                                <th scope="col">{t('username')}</th>
                                <th scope="col">{t('roleLabel')}</th>
                                <th scope="col">{t('twoStep')}</th>
                                <th scope="col">{t('granted')}</th>
                                {manage && <th scope="col">{t('actions')}</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {team.data.map((member) => {
                                const self = member.username === admin.username;
                                const editable = manage && rank[member.role] <= own;
                                return (
                                    <tr key={member.userId}>
                                        <td>
                                            <Link
                                                className="text-link"
                                                href={`${base}/users/${member.userId}`}
                                            >
                                                <bdi>{member.username}</bdi>
                                            </Link>
                                        </td>
                                        <td data-label={t('roleLabel')}>
                                            {editable ? (
                                                <select
                                                    aria-label={t('roleFor', { username: member.username })}
                                                    value={member.role}
                                                    onChange={(event) =>
                                                        setChange({
                                                            kind: 'change',
                                                            member,
                                                            role: event.target.value as Role
                                                        })
                                                    }
                                                >
                                                    {assignable
                                                        .filter(
                                                            (item) => !self || rank[item] <= rank[member.role]
                                                        )
                                                        .map((item) => (
                                                            <option key={item} value={item}>
                                                                {t('role.' + item)}
                                                            </option>
                                                        ))}
                                                </select>
                                            ) : (
                                                t('role.' + member.role)
                                            )}
                                        </td>
                                        <td data-label={t('twoStep')}>
                                            {t(member.mfaEnrolled ? 'enrolled' : 'notEnrolled')}
                                        </td>
                                        <td data-label={t('granted')}>
                                            <LocalTime value={member.grantedAt} style={dateOnlyStyle} />
                                            {member.grantedBy && (
                                                <>
                                                    {' · '}
                                                    <bdi>{member.grantedBy}</bdi>
                                                </>
                                            )}
                                        </td>
                                        {manage && (
                                            <td data-label={t('actions')}>
                                                {editable && (
                                                    <button
                                                        type="button"
                                                        className="button secondary small"
                                                        onClick={() => setChange({ kind: 'remove', member })}
                                                    >
                                                        {t('removeRole')}
                                                    </button>
                                                )}
                                            </td>
                                        )}
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
            <p className="fine-print">{t('teamRules')}</p>
            {change && (
                <ActionDialog
                    title={t(
                        change.kind === 'grant'
                            ? 'grant'
                            : change.kind === 'change'
                              ? 'changeRole'
                              : 'removeRole'
                    )}
                    body={describe(change)}
                    action={t('confirmAction')}
                    danger={change.kind === 'remove'}
                    reason={false}
                    run={() =>
                        change.kind === 'grant'
                            ? grantRole(change.username, change.role)
                            : change.kind === 'change'
                              ? changeRole(change.member.userId, change.role)
                              : removeRole(change.member.userId)
                    }
                    onDone={() => {
                        setUsername('');
                        void client.invalidateQueries({ queryKey: ['private', 'admin', 'team'] });
                        void client.invalidateQueries({ queryKey: adminStateKey });
                    }}
                    onClose={() => setChange(undefined)}
                />
            )}
        </div>
    );
}
