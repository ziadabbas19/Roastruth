'use client';

import { useOverlay } from './overlay';
import { useEffect, useId, useRef, type ReactNode } from 'react';

export function Modal({
    title,
    onClose,
    busy,
    className,
    headerAction,
    children
}: {
    title: string;
    onClose: () => void;
    busy?: boolean;
    className?: string;
    headerAction?: ReactNode;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const label = useId();
    const dismiss = () => {
        if (!busy) onClose();
    };
    useOverlay(true, dismiss, ref, 'dialog');
    useEffect(() => {
        const dialog = ref.current;
        dialog?.showModal();
        return () => dialog?.close();
    }, []);
    return (
        <dialog
            ref={ref}
            className={`dialog social-dialog${className ? ' ' + className : ''}`}
            aria-labelledby={label}
            onCancel={(event) => {
                event.preventDefault();
                dismiss();
            }}
        >
            {headerAction ? (
                <header className="dialog-header">
                    <h2 id={label}>{title}</h2>
                    {headerAction}
                </header>
            ) : (
                <h2 id={label}>{title}</h2>
            )}
            {children}
        </dialog>
    );
}
