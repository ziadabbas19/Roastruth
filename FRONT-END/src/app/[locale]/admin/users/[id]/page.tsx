import AdminUser from '@/features/admin/user-detail';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
    return <AdminUser id={(await params).id} />;
}
