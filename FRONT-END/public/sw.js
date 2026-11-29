self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
    let data;
    try {
        data = event.data?.json();
    } catch {
        data = {};
    }
    const rtl = data?.locale === 'ar';
    event.waitUntil(
        self.registration.showNotification('Roastruth', {
            body: rtl ? 'عندك إشعار جديد.' : 'You have a new notification.',
            icon: '/icon-192.png',
            badge: '/icon-192.png',
            tag: 'roastruth',
            dir: rtl ? 'rtl' : 'ltr',
            lang: rtl ? 'ar' : 'en',
            data: { locale: rtl ? 'ar' : 'en' }
        })
    );
});

self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    const path = '/' + (event.notification.data?.locale === 'ar' ? 'ar' : 'en') + '/app/notifications';
    const url = new URL(path, self.location.origin).href;
    event.waitUntil(
        self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clients) => {
            const existing = clients.find((client) => client.url === url);
            if (existing) await existing.focus();
            else await self.clients.openWindow(url);
        })
    );
});
