'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Check, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { displayUrl } from '@/lib/links';

/** Copies a URL and confirms it; returns whether it worked. */
export function useCopy() {
    const common = useTranslations('common');
    return async (url: string) => {
        try {
            await navigator.clipboard.writeText(url);
            toast.success(common('copied'));
            return true;
        } catch {
            toast.error(common('unexpected'));
            return false;
        }
    };
}

/**
 * A link on one line, cut with an ellipsis when it is long, with a copy button for the full URL.
 * Use it wherever a link is shown, so a long link never widens the page.
 */
export function CopyLink({ url, label }: { url: string; label?: string }) {
    const common = useTranslations('common');
    const copy = useCopy();
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = window.setTimeout(() => setCopied(false), 2000);
        return () => window.clearTimeout(timer);
    }, [copied]);
    return (
        <div className="copy-link">
            <a className="copy-link-url" href={url} target="_blank" rel="noopener noreferrer" dir="ltr">
                {displayUrl(url)}
            </a>
            <button
                type="button"
                className="icon-button"
                aria-label={label ?? common('copyLink')}
                onClick={async () => setCopied(await copy(url))}
            >
                {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
            </button>
        </div>
    );
}
