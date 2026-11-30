'use client';

import { SettingsGroup } from '@/features/settings/group';
import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Failure } from '@/components/feedback';
import { profileKey } from '@/lib/queries';
import { getBlockedSenders, unblockSenders, updateProfile, type Profile } from '@/lib/api';

const limits = { words: 50, length: 40 };
const blocksKey = ['private', 'blocks'];

/** One word or phrase per line or comma; duplicates are ignored regardless of case. */
function parseWords(value: string) {
    const seen = new Set<string>();
    return value
        .split(/[\n,،]/u)
        .map((word) => word.trim())
        .filter((word) => word && !seen.has(word.toLowerCase()) && seen.add(word.toLowerCase()));
}

export function SenderSafety({ profile }: { profile: Profile }) {
    const t = useTranslations('safety');
    const common = useTranslations('common');
    const client = useQueryClient();
    const [draft, setDraft] = useState(profile.blockedWords.join('\n'));
    const words = parseWords(draft);
    const invalid =
        words.length > limits.words || words.some((word) => Array.from(word).length > limits.length);
    const blocked = useQuery({ queryKey: blocksKey, queryFn: ({ signal }) => getBlockedSenders(signal) });
    const save = useMutation({
        mutationFn: () => updateProfile({ blockedWords: words }),
        onSuccess(result) {
            client.setQueryData(profileKey, result);
            setDraft(result.blockedWords.join('\n'));
            toast.success(common('done'));
        }
    });
    const unblock = useMutation({
        mutationFn: unblockSenders,
        onSuccess: () => client.setQueryData(blocksKey, 0)
    });
    return (
        <SettingsGroup id="safety" title={t('title')}>
            <p>{t('help')}</p>
            <form
                className="form-stack"
                onSubmit={(event) => {
                    event.preventDefault();
                    if (!invalid) save.mutate();
                }}
            >
                <div className="field">
                    <label htmlFor="blocked-words">{t('words')}</label>
                    <textarea
                        id="blocked-words"
                        dir="auto"
                        rows={4}
                        value={draft}
                        placeholder={t('placeholder')}
                        aria-invalid={invalid}
                        aria-describedby="blocked-words-help"
                        onChange={(event) => setDraft(event.target.value)}
                    />
                    <div className="field-note" id="blocked-words-help">
                        <small className={invalid ? 'field-error' : undefined}>
                            {t('wordsHelp', {
                                count: words.length,
                                max: limits.words,
                                length: limits.length
                            })}
                        </small>
                    </div>
                </div>
                {save.isError && <Failure error={save.error} />}
                <div className="button-row">
                    <button className="button primary" disabled={invalid || save.isPending}>
                        {save.isPending ? common('loading') : t('save')}
                    </button>
                </div>
            </form>
            <div className="button-row">
                <p role="status">
                    {blocked.isSuccess ? t('senders', { count: blocked.data }) : common('loading')}
                </p>
                {Boolean(blocked.data) && (
                    <button
                        type="button"
                        className="button secondary small"
                        disabled={unblock.isPending}
                        onClick={() => unblock.mutate()}
                    >
                        {t('unblockAll')}
                    </button>
                )}
            </div>
            {blocked.isError && <Failure error={blocked.error} retry={() => void blocked.refetch()} />}
            {unblock.isError && <Failure error={unblock.error} />}
        </SettingsGroup>
    );
}
