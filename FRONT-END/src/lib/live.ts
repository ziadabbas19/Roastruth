'use client';
import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { toast } from 'sonner';
import { getProfile, httpStatus } from './api';
import { inboxKey, unreadKey, notificationKey } from './queries';
import type { Socket } from 'socket.io-client';
export function useLive({
    session,
    inbox = false,
    enabled = true,
    guest = false
}: {
    session?: string;
    inbox?: boolean;
    enabled?: boolean;
    guest?: boolean;
}) {
    const client = useQueryClient(),
        locale = useLocale();
    const [connected, setConnected] = useState(false),
        [seats, setSeats] = useState<number[]>([]);
    useEffect(() => {
        if (!enabled) return;
        let disposed = false,
            socket: Socket | undefined,
            timer: ReturnType<typeof setTimeout> | undefined,
            reconnecting = false;
        function sync() {
            if (inbox) {
                void client.invalidateQueries({ queryKey: inboxKey });
                void client.invalidateQueries({ queryKey: unreadKey });
                void client.invalidateQueries({ queryKey: notificationKey });
            }
            if (session) void client.invalidateQueries({ queryKey: ['private', 'duo', session] });
        }
        async function renew() {
            if (disposed || reconnecting) return;
            reconnecting = true;
            try {
                if (!guest) await getProfile();
                if (!disposed) socket?.connect();
            } catch (error) {
                if (httpStatus(error) !== 401) later();
            } finally {
                reconnecting = false;
            }
        }
        function later() {
            clearTimeout(timer);
            if (!disposed) timer = setTimeout(() => void renew(), 2500);
        }
        void import('socket.io-client').then(({ io }) => {
            if (disposed) return;
            socket = io({
                path: '/api/realtime',
                addTrailingSlash: false,
                withCredentials: true,
                transports: ['polling', 'websocket'],
                reconnection: true,
                reconnectionDelayMax: 8000,
                autoConnect: false
            });
            socket.on('connect', () => {
                setConnected(true);
                sync();
                if (session)
                    socket?.emit('duo.watch', session, (result: { ok: boolean; seats?: number[] }) => {
                        if (result.ok) {
                            setSeats(result.seats || []);
                            sync();
                        }
                    });
            });
            socket.on('disconnect', (reason) => {
                setConnected(false);
                setSeats([]);
                if (reason === 'io server disconnect') later();
            });
            socket.on('connect_error', () => {
                setConnected(false);
                if (!socket?.active) later();
            });
            socket.on('inbox.changed', ({ kind }) => {
                if (inbox) {
                    sync();
                    if (kind !== 'count')
                        toast(
                            locale === 'ar'
                                ? kind === 'response'
                                    ? 'وصلتك إجابة جديدة'
                                    : 'وصلتك رسالة جديدة'
                                : kind === 'response'
                                  ? 'New question response'
                                  : 'New anonymous message'
                        );
                }
            });
            socket.on('notifications.changed', () => {
                if (inbox) void client.invalidateQueries({ queryKey: notificationKey });
            });
            socket.on('duo.changed', ({ id }) => {
                if (id === session) sync();
            });
            socket.on('duo.presence', (data) => {
                if (data.id === session) setSeats(data.seats);
            });
            socket.connect();
        });
        const resume = () => {
            if (document.visibilityState === 'visible') {
                sync();
                if (socket && !socket.connected) void renew();
            }
        };
        document.addEventListener('visibilitychange', resume);
        return () => {
            disposed = true;
            clearTimeout(timer);
            socket?.removeAllListeners();
            socket?.disconnect();
            document.removeEventListener('visibilitychange', resume);
        };
    }, [client, locale, session, inbox, enabled, guest]);
    return { connected, seats };
}
