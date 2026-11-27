'use client';

import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { useTranslations } from 'next-intl';

type InstallPrompt = Event & { prompt: () => Promise<unknown> };

export function InstallButton() {
    const t = useTranslations('nav');
    const [install, setInstall] = useState<InstallPrompt>();
    useEffect(() => {
        const receive = (event: Event) => {
            event.preventDefault();
            setInstall(event as InstallPrompt);
        };
        const clear = () => setInstall(undefined);
        window.addEventListener('beforeinstallprompt', receive);
        window.addEventListener('appinstalled', clear);
        return () => {
            window.removeEventListener('beforeinstallprompt', receive);
            window.removeEventListener('appinstalled', clear);
        };
    }, []);
    if (!install) return null;
    return (
        <button
            className="quiet-button"
            type="button"
            onClick={() => {
                void install.prompt().catch(() => undefined);
                setInstall(undefined);
            }}
        >
            <Download size={17} />
            {t('install')}
        </button>
    );
}
