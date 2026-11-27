'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Confirm } from '@/components/confirm';
import { Failure } from '@/components/feedback';
import {
    httpStatus,
    reportCategories,
    publicReportCategories,
    reportMessage,
    reportPublicReply
} from '@/lib/api';

const schema = z.object({
    category: z.enum(publicReportCategories),
    description: z
        .string()
        .trim()
        .refine((value) => Array.from(value).length <= 500 && !/[\u0000\uD800-\uDFFF]/u.test(value))
});

export function ReportDialog(
    props: ({ messageId: string } | { publicReplyId: string }) & { onClose: () => void }
) {
    const { onClose } = props;
    const isPublic = 'publicReplyId' in props;
    const locale = useLocale();
    const t = useTranslations('moderation');
    const [category, setCategory] = useState('');
    const [description, setDescription] = useState('');
    const [invalid, setInvalid] = useState(false);
    const report = useMutation({
        mutationFn: (body: z.output<typeof schema>) =>
            isPublic ? reportPublicReply(props.publicReplyId, body) : reportMessage(props.messageId, body),
        onSuccess() {
            toast.success(t('sent'));
            onClose();
        }
    });
    return (
        <Confirm
            title={t(isPublic ? 'reportPublic' : 'title')}
            body={t(isPublic ? 'bodyPublic' : 'body')}
            action={t('submit')}
            busy={report.isPending}
            canConfirm={Boolean(category)}
            onClose={onClose}
            onConfirm={() => {
                const values = schema.safeParse({ category, description });
                if (!values.success) {
                    setInvalid(true);
                    return;
                }
                report.mutate(values.data);
            }}
            error={
                report.isError &&
                (httpStatus(report.error) === 409 ? (
                    <p className="notice error-notice" role="alert">
                        {t('duplicate')}
                    </p>
                ) : isPublic && httpStatus(report.error) === 401 ? (
                    <Link className="text-link" href={`/${locale}/login`}>
                        {t('signinReport')}
                    </Link>
                ) : (
                    <Failure error={report.error} />
                ))
            }
        >
            <div className="form-stack">
                <label className="field">
                    {t('category')}
                    <select
                        value={category}
                        onChange={(event) => setCategory(event.target.value)}
                        disabled={report.isPending}
                    >
                        <option value="">{t('chooseCategory')}</option>
                        {(isPublic ? publicReportCategories : reportCategories).map((key) => (
                            <option key={key} value={key}>
                                {t(key)}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="field">
                    {t('description')}
                    <textarea
                        rows={3}
                        maxLength={1000}
                        dir="auto"
                        value={description}
                        aria-invalid={invalid}
                        aria-describedby={invalid ? 'report-description-error' : undefined}
                        disabled={report.isPending}
                        onChange={(event) => {
                            setDescription(event.target.value);
                            setInvalid(false);
                        }}
                    />
                    {invalid && (
                        <small id="report-description-error" className="field-error">
                            {t('invalidDescription')}
                        </small>
                    )}
                </label>
            </div>
        </Confirm>
    );
}
