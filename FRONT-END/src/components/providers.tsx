'use client';

import { useEffect, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import { NextIntlClientProvider } from 'next-intl';
import { ThemeProvider, useTheme } from 'next-themes';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { retryQuery } from '@/lib/queries';
import { listenForSessionChanges } from '@/lib/api';

const Toaster = dynamic(() => import('sonner').then((module) => module.Toaster), { ssr: false });

function ThemeDetails() {
    const { resolvedTheme } = useTheme();
    useEffect(() => {
        const tag = document.querySelector('meta[name="theme-color"]');
        tag?.setAttribute(
            'content',
            resolvedTheme === 'black' ? '#000000' : resolvedTheme === 'dark' ? '#111827' : '#F5F7FA'
        );
    }, [resolvedTheme]);
    return <Toaster theme={resolvedTheme === 'light' ? 'light' : 'dark'} closeButton />;
}

export default function Providers({
    children,
    locale,
    messages,
    nonce
}: {
    children: ReactNode;
    locale: string;
    messages: React.ComponentProps<typeof NextIntlClientProvider>['messages'];
    nonce: string;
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
            listenForSessionChanges(() => {
                void client.cancelQueries({ queryKey: ['private'] });
                client.removeQueries({ queryKey: ['private'] });
                client.getMutationCache().clear();
            }),
        [client]
    );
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
                    {children}
                    <ThemeDetails />
                </QueryClientProvider>
            </ThemeProvider>
        </NextIntlClientProvider>
    );
}
