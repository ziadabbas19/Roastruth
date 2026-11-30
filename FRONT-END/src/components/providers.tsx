'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider, useTheme } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { retryQuery } from '@/lib/queries';
import { listenForSessionChanges } from '@/lib/api';

const Toaster = dynamic(() => import('sonner').then((module) => module.Toaster), { ssr: false });
const PublicOrigin = createContext('');

export const usePublicOrigin = () => useContext(PublicOrigin);

function ThemeDetails() {
    const { resolvedTheme } = useTheme();
    useEffect(() => {
        const tag = document.querySelector('meta[name="theme-color"]');
        tag?.setAttribute(
            'content',
            resolvedTheme === 'black' ? '#000000' : resolvedTheme === 'dark' ? '#141011' : '#F7F2E9'
        );
    }, [resolvedTheme]);
    return (
        <Toaster
            theme={resolvedTheme === 'light' ? 'light' : 'dark'}
            closeButton
            toastOptions={{ className: 'roastruth-toast' }}
        />
    );
}

export default function Providers({
    children,
    locale,
    messages,
    nonce,
    origin
}: {
    children: ReactNode;
    locale: string;
    messages: React.ComponentProps<typeof NextIntlClientProvider>['messages'];
    nonce: string;
    origin: string;
}) {
    const [client] = useState(
        () =>
            new QueryClient({
                defaultOptions: {
                    queries: { staleTime: 15000, gcTime: 120000, retry: retryQuery },
                    mutations: { retry: false }
                }
            })
    );
    useEffect(
        () =>
            listenForSessionChanges((change) => {
                const queryKey = ['private'];
                if (change === 'signed-in') void client.resetQueries({ queryKey });
                else {
                    void client.cancelQueries({ queryKey });
                    client.removeQueries({ queryKey });
                }
                client.getMutationCache().clear();
            }),
        [client]
    );
    useEffect(() => {
        if (!('serviceWorker' in navigator)) return;
        void navigator.serviceWorker
            .register('/sw.js', { scope: '/', updateViaCache: 'none' })
            .catch(() => {});
    }, []);
    /* A fixed zone keeps next-intl's server and browser output identical. Dates and
       times shown to people go through LocalTime, which uses the device zone. */
    return (
        <NextIntlClientProvider locale={locale} messages={messages} timeZone="UTC">
            <ThemeProvider
                attribute="data-theme"
                themes={['light', 'dark', 'black']}
                defaultTheme="system"
                enableSystem
                enableColorScheme={false}
                nonce={nonce}
                disableTransitionOnChange
            >
                <QueryClientProvider client={client}>
                    <PublicOrigin.Provider value={origin}>{children}</PublicOrigin.Provider>
                    <ThemeDetails />
                </QueryClientProvider>
            </ThemeProvider>
        </NextIntlClientProvider>
    );
}
