'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Confirm } from '@/components/confirm';
import { Failure } from '@/components/feedback';
import { usePublicOrigin } from '@/components/providers';
import { checkMessageLink, getMessageLink, setMessageLink } from '@/lib/api';
import { messagePath } from '@/lib/links';
import { profileKey } from '@/lib/queries';
import { displayUrl } from './link-tools';

const linkKey = ['private', 'message-link'] as const;
/** Same rule as the server: readable, and never eight hex characters like an old random link. */
const validEnding = (value: string) =>
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) &&
    value.length >= 3 &&
    value.length <= 24 &&
    !/^[0-9a-f]{8}$/.test(value);

function useLink() {
    const client = useQueryClient();
    const origin = usePublicOrigin();
    const common = useTranslations('common');
    const link = useQuery({ queryKey: linkKey, queryFn: ({ signal }) => getMessageLink(signal) });
    const change = useMutation({
        mutationFn: setMessageLink,
        onSuccess({ link, profile }) {
            client.setQueryData(linkKey, link);
            client.setQueryData(profileKey, profile);
            // Which endings are free or bring back an old link has just changed.
            client.removeQueries({ queryKey: [...linkKey, 'check'] });
            toast.success(common('done'));
        }
    });
    const show = (handle: string) => displayUrl(new URL(messagePath(handle), origin).href);
    return { link, change, show };
}

/** For a custom or older random link: one tap back to the plain username link, with the warning in view. */
export function PlainLinkNotice() {
    const t = useTranslations('share');
    const { link, change, show } = useLink();
    if (!link.data || link.data.kind === 'plain') return null;
    const plain = show(link.data.plain);
    return (
        <div className="notice plain-link-notice">
            <p>{t(link.data.kind === 'custom' ? 'customActive' : 'legacyActive')}</p>
            <button
                type="button"
                className="button secondary"
                disabled={change.isPending}
                onClick={() => change.mutate(null)}
            >
                {t('usePlain')}
            </button>
            <p className="fine-print">{t('plainWarning', { link: '⁦' + plain + '⁩' })}</p>
            {change.isError && <Failure error={change.error} />}
        </div>
    );
}

/** Choose name~ending: live validation, availability, readable suggestions and what changes. */
export function MessageLinkEditor({ onClose }: { onClose: () => void }) {
    const t = useTranslations('share');
    const { link, change, show } = useLink();
    const [ending, setEnding] = useState('');
    const [checked, setChecked] = useState('');
    const value = ending.trim().toLowerCase();
    const valid = validEnding(value);
    useEffect(() => {
        const timer = window.setTimeout(() => setChecked(value), 300);
        return () => window.clearTimeout(timer);
    }, [value]);
    const check = useQuery({
        queryKey: [...linkKey, 'check', checked],
        queryFn: ({ signal }) => checkMessageLink(checked, signal),
        enabled: valid && checked === value
    });
    const result = check.data && checked === value ? check.data : undefined;
    const current = link.data ? show(link.data.handle) : '';
    const next = link.data && valid ? show(link.data.plain + '~' + value) : '';
    const status = !value
        ? null
        : !valid
          ? t('endingInvalid')
          : !result
            ? t('checking')
            : !result.available
              ? t('endingTaken')
              : result.restores
                ? t('restoreWarning')
                : t('endingAvailable');
    return (
        <Confirm
            title={t('changeTitle')}
            body={t('changeBody', { current: '⁦' + current + '⁩' })}
            action={t('useCustom')}
            busy={change.isPending}
            canConfirm={Boolean(result?.available)}
            error={change.isError ? <Failure error={change.error} /> : undefined}
            onClose={onClose}
            onConfirm={() => change.mutate(value, { onSuccess: onClose })}
        >
            <label className="field">
                {t('ending')}
                <span className="link-ending" dir="ltr">
                    <span>{link.data ? show(link.data.plain) + '~' : ''}</span>
                    <input
                        value={ending}
                        maxLength={24}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={Boolean(value) && (!valid || result?.available === false)}
                        aria-describedby="ending-status"
                        onChange={(event) => setEnding(event.target.value)}
                    />
                </span>
                <small id="ending-status" role="status">
                    {status}
                </small>
            </label>
            {Boolean(link.data?.suggestions.length) && (
                <div className="button-row link-suggestions" aria-label={t('suggestions')} role="group">
                    {link.data!.suggestions.map((suggestion) => (
                        <button
                            key={suggestion}
                            type="button"
                            className="button secondary small"
                            aria-pressed={value === suggestion}
                            onClick={() => setEnding(suggestion)}
                        >
                            ~{suggestion}
                        </button>
                    ))}
                </div>
            )}
            {next && result?.available && (
                <p className="fine-print">{t('changeEffect', { link: '⁦' + next + '⁩' })}</p>
            )}
        </Confirm>
    );
}
