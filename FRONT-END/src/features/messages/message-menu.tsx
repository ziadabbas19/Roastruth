'use client';

import type { ReactNode } from 'react';
import { Ellipsis } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Popover } from '@/components/overlay';

/** The "…" menu for secondary and destructive actions. */
export function MessageMenu({ children, label }: { children: ReactNode; label?: string }) {
    const t = useTranslations('inbox');
    return (
        <Popover
            className="message-menu"
            summaryClassName="icon-button"
            label={label ?? t('actions')}
            panelClassName="message-menu-items"
            summary={<Ellipsis size={21} aria-hidden="true" />}
        >
            {children}
        </Popover>
    );
}
