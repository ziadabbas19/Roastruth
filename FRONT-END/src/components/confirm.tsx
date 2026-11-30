'use client';

import { useOverlay } from './overlay';
import { useEffect, useId, useRef } from 'react';
import { useTranslations } from 'next-intl';
import { animate } from 'motion/mini';

export function Confirm({
    title,
    body,
    action,
    danger = false,
    busy,
    canConfirm = true,
    children,
    error,
    onClose,
    onConfirm
}: {
    title: string;
    body: string;
    action: string;
    danger?: boolean;
    busy?: boolean;
    canConfirm?: boolean;
    children?: React.ReactNode;
    error?: React.ReactNode;
    onClose: () => void;
    onConfirm: () => void;
}) {
    const t = useTranslations('common');
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const bodyId = useId();
    const dismiss = () => {
        if (!busy) onClose();
    };
    useOverlay(true, dismiss, ref, 'dialog');
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        const animation =
            dialog && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
                ? animate(dialog, { opacity: [0.82, 1] }, { duration: 0.13 })
                : undefined;
        return () => {
            animation?.stop();
            dialog?.close();
        };
    }, []);
    return (
        <dialog
            ref={ref}
            className="dialog"
            aria-labelledby={titleId}
            aria-describedby={bodyId}
            onCancel={(event) => {
                event.preventDefault();
                dismiss();
            }}
        >
            <h2 id={titleId}>{title}</h2>
            <p id={bodyId}>{body}</p>
            {children}
            {error}
            <div className="button-row dialog-actions">
                <button
                    type="button"
                    className="button secondary"
                    autoFocus
                    disabled={busy}
                    onClick={onClose}
                >
                    {t('cancel')}
                </button>
                <button
                    type="button"
                    className={danger ? 'button danger' : 'button primary'}
                    disabled={busy || !canConfirm}
                    onClick={onConfirm}
                >
                    {busy ? t('loading') : action}
                </button>
            </div>
        </dialog>
    );
}
