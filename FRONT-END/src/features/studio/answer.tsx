'use client';
import { useState, useSyncExternalStore } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation } from '@tanstack/react-query';
import { useChallenge } from '@/components/challenge';
import { challengeHeader } from '@/lib/account-api';
import { publicApi } from '@/lib/api';
import Link from 'next/link';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { SentState } from '@/features/messages/sent-state';
import { PackIcon } from '@/features/library/pack-art';
import { Failure } from '@/components/feedback';
import { label, type Question } from '@/features/library/types';
import { CardShareDialog } from '@/features/share/card-share-dialog';
import { ShareDestinations, type ShareMode } from '@/features/share/share-actions';
import { usePublicOrigin } from '@/components/providers';
export type Answer = { optionId?: string; text?: string; locale: string };
const subscribeDraft = (notify: () => void) => {
    window.addEventListener('storage', notify);
    return () => window.removeEventListener('storage', notify);
};
function storedDraft(key?: string) {
    try {
        return key ? sessionStorage.getItem(key) || '' : '';
    } catch {
        return '';
    }
}
function readDraft(raw: string) {
    try {
        const value = JSON.parse(raw);
        if (typeof value.choice === 'string' && typeof value.text === 'string')
            return { choice: value.choice, text: value.text };
    } catch {}
    return null;
}
export function AnswerForm({
    q,
    submit,
    button,
    initial,
    draftKey,
    challengeAction
}: {
    q: Question;
    submit: (a: Answer, token?: string) => Promise<unknown>;
    button?: string;
    initial?: Answer;
    draftKey?: string;
    challengeAction?: string;
}) {
    const locale = useLocale(),
        ar = locale === 'ar';
    const common = useTranslations('common');
    const sent = useTranslations('sent');
    const stored = useSyncExternalStore(
        subscribeDraft,
        () => storedDraft(draftKey),
        () => ''
    );
    const challenge = useChallenge(challengeAction);
    const [edited, setEdited] = useState<{ choice: string; text: string } | null>(null);
    const draft = edited ||
        readDraft(stored) || { choice: initial?.optionId || '', text: initial?.text || '' };
    const { choice, text } = draft;
    function update(change: Partial<typeof draft>) {
        const next = { ...draft, ...change };
        setEdited(next);
        if (draftKey)
            try {
                sessionStorage.setItem(draftKey, JSON.stringify(next));
            } catch {}
    }
    const mutation = useMutation({
        mutationFn: ({ value, token }: { value: Answer; token?: string }) => submit(value, token),
        onSettled: challenge.reset,
        onSuccess: () => {
            if (draftKey)
                try {
                    sessionStorage.removeItem(draftKey);
                } catch {}
        }
    });
    const field = !q.options.length || q.options.find((o) => o.id === choice)?.allowsFreeText;
    // Duo rounds move on by themselves; public questions offer another answer and the invitation.
    if (mutation.isSuccess && !challengeAction)
        return (
            <p className="notice success-notice answer-confirmation" role="status">
                <CheckCircle2 size={24} />
                {sent('answerTitle')}
            </p>
        );
    if (mutation.isSuccess)
        return (
            <SentState
                title={sent('answerTitle')}
                body={sent('answerBody')}
                again={sent('answerAgain')}
                onAgain={() => {
                    update({ choice: '', text: '' });
                    mutation.reset();
                }}
            />
        );
    return (
        <form
            className="answer-form"
            onSubmit={(e) => {
                e.preventDefault();
                const value = {
                    locale,
                    optionId: choice || undefined,
                    text: field ? text.trim() : undefined
                };
                challenge.run((token) => mutation.mutate({ value, token }));
            }}
        >
            <fieldset>
                <legend dir="auto">{label(q.question, locale)}</legend>
                {q.options.map((o) => (
                    <label key={o.id} className="answer-choice">
                        <input
                            type="radio"
                            name="choice"
                            value={o.id}
                            checked={choice === o.id}
                            onChange={() => update({ choice: o.id })}
                            required
                        />
                        <span className="answer-radio" aria-hidden="true" />
                        <span dir="auto">{label(o.label, locale)}</span>
                    </label>
                ))}
            </fieldset>
            {field && (
                <label>
                    {ar ? 'إجابتك' : 'Your answer'}
                    <textarea
                        required
                        rows={3}
                        dir="auto"
                        maxLength={1500}
                        value={text}
                        onChange={(e) => update({ text: e.target.value })}
                    />
                </label>
            )}
            {challenge.widget}
            {mutation.isError && <Failure error={mutation.error} />}
            <button
                className="button primary"
                disabled={
                    mutation.isPending ||
                    challenge.checking ||
                    !!(field && !text.trim()) ||
                    !!(q.options.length && !choice)
                }
                aria-busy={mutation.isPending || challenge.checking}
            >
                {challenge.checking ? common('checking') : button || (ar ? 'ابعت الإجابة' : 'Send answer')}
            </button>
        </form>
    );
}
export default function PublicQuestion({
    q,
    endpoint,
    author,
    canonicalPath
}: {
    q: Question;
    endpoint: string;
    author?: string;
    canonicalPath: string;
}) {
    const locale = useLocale();
    const t = useTranslations('socialSharing');
    const origin = usePublicOrigin();
    const [mode, setMode] = useState<ShareMode>();
    return (
        <article className="question-reader public-question-reader">
            <div className={'public-question-art pack-' + (q.categoryId || 'communication')}>
                <small className="prompt-label">
                    <PackIcon id={q.categoryId || ''} size={17} />
                    {label(q.category, locale)}
                </small>
                {author && <Link href={'/' + encodeURIComponent(author)}>{author}</Link>}
            </div>
            <p className="question-private">
                <ShieldCheck size={16} />
                {locale === 'ar' ? 'إجابتك هتوصل من غير اسم.' : 'Your answer is sent anonymously.'}
            </p>
            <AnswerForm
                q={q}
                draftKey={'roastruth-question:' + endpoint}
                challengeAction="question"
                submit={(a, token) => publicApi.post(endpoint, a, { headers: challengeHeader(token) })}
            />
            <ShareDestinations onMode={setMode} />
            {mode && (
                <CardShareDialog
                    title={t('questionTitle')}
                    initialMode={mode}
                    initialFormat="story"
                    source={'/' + locale + '/card' + canonicalPath}
                    url={origin + canonicalPath}
                    caption={label(q.question, locale)}
                    onClose={() => setMode(undefined)}
                />
            )}
        </article>
    );
}
