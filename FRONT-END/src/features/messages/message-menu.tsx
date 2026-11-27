'use client';

import { useRef, type ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';

export function MessageMenu({ children }: { children: ReactNode }) {
    const t = useTranslations('inbox');
    const menu = useRef<HTMLDetailsElement>(null);
    const trigger = useRef<HTMLElement>(null);
    function close() {
        if (menu.current) menu.current.open = false;
    }
    return (
        <details
            className="message-menu"
            ref={menu}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) close();
            }}
            onKeyDown={(event) => {
                if (event.key === 'Escape' && menu.current?.open) {
                    event.preventDefault();
                    close();
                    trigger.current?.focus();
                }
            }}
        >
            <summary className="icon-button" ref={trigger} aria-label={t('actions')}>
                <Ellipsis size={21} aria-hidden="true" />
            </summary>
            <div
                className="message-menu-items"
                onClick={(event) => {
                    if ((event.target as Element).closest('button')) close();
                }}
            >
                {children}
            </div>
        </details>
    );
}
