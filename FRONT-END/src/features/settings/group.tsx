'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/** A collapsible settings section. A link to `#id` opens it and scrolls it into view. */
export function SettingsGroup({ id, title, children }: { id: string; title: string; children: ReactNode }) {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const follow = () => {
            if (window.location.hash !== '#' + id) return;
            setOpen(true);
            requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView({ block: 'start' }));
        };
        follow();
        window.addEventListener('hashchange', follow);
        return () => window.removeEventListener('hashchange', follow);
    }, [id]);
    return (
        <details
            className="panel settings-panel settings-group"
            id={id}
            open={open}
            onToggle={(event) => setOpen(event.currentTarget.open)}
        >
            <summary>
                <h2>{title}</h2>
                <ChevronDown size={20} aria-hidden="true" />
            </summary>
            <div className="settings-group-body">{children}</div>
        </details>
    );
}
