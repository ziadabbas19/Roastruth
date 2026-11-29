import { productApi } from './api';

export type Provider = 'google' | 'x';
export type EmailPurpose = 'verify' | 'otp' | 'reset' | 'change' | 'reauth';
export const authOptions = {
    queryKey: ['auth-options'],
    queryFn: async () =>
        (
            await productApi.get<{ email: boolean; providers: Provider[]; captchaSiteKey: string | null }>(
                '/auth/options'
            )
        ).data,
    staleTime: 60000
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
    data: { locale: string; email?: string; code: string; password?: string }
) => productApi.post('/auth/email/' + purpose + '/complete', data);
export async function startOAuth(provider: Provider, locale: string, link = false) {
    const { data } = await productApi.post<{ url: string }>('/auth/' + provider + '/start', { locale, link });
    window.location.assign(data.url);
}
