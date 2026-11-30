import { redirect } from 'next/navigation';

export default async function ModerationPage({ params }: { params: Promise<{ locale: string }> }) {
    redirect('/' + (await params).locale + '/admin/reports');
}
