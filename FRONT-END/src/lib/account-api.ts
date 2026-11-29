import { productApi, signOut } from './api';

export type Provider = 'google' | 'x';
export type EmailPurpose = 'verify' | 'otp' | 'reset' | 'change' | 'reauth';
export const authOptions = {
    queryKey: ['auth-options'],
    queryFn: async () =>
        (
            await productApi.get<{
                email: boolean;
                registrationVerification: boolean;
                providers: Provider[];
                captchaSiteKey: string | null;
            }>('/auth/options')
        ).data,
    staleTime: 0
};
export const challengeHeader = (token?: string) => (token ? { 'X-Roastruth-Challenge': token } : {});
export const connectionsQuery = {
    queryKey: ['private', 'connections'],
    queryFn: async () =>
        (
            await productApi.get<{
                providers: { provider: Provider; connectedAt: string }[];
                password: boolean;
                verified: boolean;
                recent: boolean;
                email: string | null;
            }>('/auth/connections')
        ).data
};
export const requestCode = (
    purpose: EmailPurpose,
    data: { locale: string; email?: string },
    token?: string
) => productApi.post('/auth/email/' + purpose, data, { headers: challengeHeader(token) });
export const completeCode = (
    purpose: EmailPurpose,
    data: { locale: string; email?: string; code: string; password?: string; confirmPassword?: string }
) => productApi.post('/auth/email/' + purpose + '/complete', data);
export async function startOAuth(provider: Provider, locale: string, link = false) {
    const { data } = await productApi.post<{ url: string }>('/auth/' + provider + '/start', { locale, link });
    window.location.assign(data.url);
}

export type ActiveSession = {
    id: string;
    device: {
        type: 'desktop' | 'phone' | 'tablet' | 'unknown';
        os: string | null;
        browser: string | null;
    } | null;
    current: boolean;
    createdAt: string;
    lastActiveAt: string;
    expiresAt: string;
};

export const sessionsQuery = {
    queryKey: ['private', 'sessions'],
    queryFn: async () => (await productApi.get<{ sessions: ActiveSession[] }>('/auth/sessions')).data.sessions
};

export async function revokeSession(session: ActiveSession | 'others') {
    if (session !== 'others' && session.current) {
        await signOut(false);
        return;
    }
    await productApi.delete(
        '/auth/sessions/' + (session === 'others' ? 'others' : encodeURIComponent(session.id))
    );
}
