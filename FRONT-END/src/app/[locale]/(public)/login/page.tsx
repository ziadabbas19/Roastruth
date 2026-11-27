import type { Metadata } from 'next';
import { LoginForm } from '@/features/auth/forms';
import en from '@/i18n/en.json';
import ar from '@/i18n/ar.json';

export async function generateMetadata({
    params
}: {
    params: Promise<{ locale: string }>;
}): Promise<Metadata> {
    return {
        title: ((await params).locale === 'ar' ? ar : en).auth.login,
        robots: { index: false, follow: false }
    };
}
export default function Login() {
    return <LoginForm />;
}
