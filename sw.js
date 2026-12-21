/* مفتاح إيقاف للنسخة القديمة على GitHub Pages.
   التطبيق بقى على https://misteryahia-center-v2.surge.sh/ — السويسر ده بيلغي نفسه
   ويمسح أي كاش قديم، عشان محدش يفضل على نسخة قديمة من العنوان ده. */
self.addEventListener('install', function () {
    self.skipWaiting();
});

self.addEventListener('activate', function (e) {
    e.waitUntil((async function () {
        try { await self.registration.unregister(); } catch (err) { }
        try {
            const keys = await caches.keys();
            await Promise.all(keys.map(function (k) { return caches.delete(k); }));
        } catch (err) { }
        try { await self.clients.claim(); } catch (err) { }
    })());
});

self.addEventListener('fetch', function () { });
