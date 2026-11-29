'use client';

import { useId } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Globe, Lock, Share2 } from 'lucide-react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { AnonymousAvatar } from '@/components/anonymous-avatar';
import { Modal } from '@/components/modal';
import { Failure } from '@/components/feedback';
import { saveReply, type InboxMessage, type Profile, type Reply } from '@/lib/api';

export function ReplyComposer({
    message,
    profile,
    onClose,
    onSave
}: {
    message: InboxMessage;
    profile: Profile;
    onClose: () => void;
    onSave: (reply: Reply, share: boolean) => void;
}) {
    const t = useTranslations('reply');
    const common = useTranslations('common');
    const limit = profile.limits.reply;
    const textarea = useId();
    const schema = z.object({
        content: z
            .string()
            .trim()
            .refine(
                (text) =>
                    Boolean(text) && Array.from(text).length <= limit && !/[\u0000\uD800-\uDFFF]/u.test(text)
            ),
        visibility: z.enum(['public', 'private'])
    });
    const form = useForm<z.infer<typeof schema>>({
        resolver: zodResolver(schema),
        defaultValues: {
            content: message.reply?.content ?? '',
            visibility:
                message.reply?.visibility ??
                (message.publicationRestricted ? 'private' : profile.defaultReplyVisibility)
        }
    });
    const [content, visibility] = useWatch({ control: form.control, name: ['content', 'visibility'] });
    const mutation = useMutation({
        mutationFn: ({ values }: { values: z.infer<typeof schema>; share: boolean }) =>
            saveReply(message.id, Boolean(message.reply), values),
        onSuccess: (reply, { share }) => onSave(reply, share)
    });
    return (
        <Modal
            title={t(message.reply ? 'edit' : 'compose')}
            onClose={onClose}
            busy={mutation.isPending}
            className="reply-composer-dialog"
        >
            <div className="qa-question">
                <div className="composer-prompt">
                    <AnonymousAvatar />
                    <strong>{t('question')}</strong>
                </div>
                <p className="message-content" dir="auto">
                    {message.content}
                </p>
            </div>
            <form
                className="form-stack"
                onSubmit={form.handleSubmit((values, event) => {
                    if (mutation.isPending) return;
                    const submitter = (event?.nativeEvent as SubmitEvent | undefined)?.submitter;
                    mutation.mutate({ values, share: submitter?.getAttribute('value') === 'share' });
                })}
            >
                <div className="field">
                    <label htmlFor={textarea}>{t('answer')}</label>
                    <textarea
                        id={textarea}
                        dir="auto"
                        rows={5}
                        autoFocus
                        aria-invalid={Boolean(form.formState.errors.content)}
                        aria-describedby={textarea + '-help'}
                        {...form.register('content')}
                    />
                    <div className="field-note" id={textarea + '-help'}>
                        {form.formState.errors.content && (
                            <small className="field-error">{t('invalid', { limit })}</small>
                        )}
                        <small>{t('counter', { count: Array.from(content.trim()).length, limit })}</small>
                    </div>
                </div>
                <fieldset className="visibility-options">
                    <legend>{t('visibility')}</legend>
                    <label className="check-field">
                        <input type="radio" value="private" {...form.register('visibility')} />
                        <Lock size={17} />
                        {t('savePrivate')}
                    </label>
                    <label className="check-field">
                        <input
                            type="radio"
                            value="public"
                            {...form.register('visibility')}
                            disabled={message.publicationRestricted}
                        />
                        <Globe size={17} />
                        {t('publish')}
                    </label>
                </fieldset>
                <p className="fine-print">
                    {message.publicationRestricted
                        ? t('restricted')
                        : visibility === 'private'
                          ? t('privateHelp')
                          : t(profile.profilePublic ? 'publicHelp' : 'profileHidden')}
                </p>
                {content.trim() && (
                    <div className="qa-answer">
                        <strong>{t('preview')}</strong>
                        <p className="message-content" dir="auto">
                            {content}
                        </p>
                    </div>
                )}
                {mutation.isError && <Failure error={mutation.error} />}
                <div className="button-row dialog-actions">
                    <button
                        type="button"
                        className="button secondary"
                        onClick={onClose}
                        disabled={mutation.isPending}
                    >
                        {common('cancel')}
                    </button>
                    <button type="submit" className="button primary" disabled={mutation.isPending}>
                        {mutation.isPending
                            ? common('loading')
                            : t(visibility === 'public' ? 'savePublic' : 'save')}
                    </button>
                    <button
                        type="submit"
                        value="share"
                        className="button secondary"
                        disabled={mutation.isPending}
                    >
                        <Share2 size={17} />
                        {t(visibility === 'public' ? 'publishShare' : 'saveShare')}
                    </button>
                </div>
            </form>
        </Modal>
    );
}
