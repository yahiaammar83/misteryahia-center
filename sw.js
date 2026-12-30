/* ============================================================
   service worker — بيخلي التطبيق يفتح ويشتغل من غير نت
   النسخة بتتغير مع كل بناء، فالكاش القديم بيتشال لوحده.
   ============================================================ */
const STAMP = '20261222v2-117';
const CACHE = 'center-shell-' + STAMP;
const NET_TIMEOUT = 12000;

const SHELL = [
    './',
    'index.html',
    'manifest.json',
    'tw.css',
    'cairo.css',
    'fa.css',
    // نفس الروابط اللي الصفحة بتطلبها بالبصمة بالظبط — عشان الكاش يطابق بدون ignoreSearch
    'v2core.js?v=' + STAMP,
    'v2boot.js?v=' + STAMP,
    'qbank.js?v=' + STAMP,
    'supabase.js',
    'icon-32.png',
    'icon-180.png',
    'icon-192.png',
    'icon-512.png',
    'icon-512-maskable.png'
];

self.addEventListener('install', function (e) {
    e.waitUntil((async function () {
        const c = await caches.open(CACHE);
        await Promise.all(SHELL.map(function (u) {
            // كل ملف لوحده: لو واحد فشل الباقي بيتخزن
            return c.add(new Request(u, { cache: 'reload' })).catch(function () { });
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', function (e) {
    e.waitUntil((async function () {
        const keys = await caches.keys();
        await Promise.all(keys.filter(function (k) {
            return k.indexOf('center-shell-') === 0 && k !== CACHE;
        }).map(function (k) { return caches.delete(k); }));
        await self.clients.claim();
    })());
});

function isApi(url) {
    return /supabase\.co|supabase\.in/.test(url);
}

self.addEventListener('fetch', function (e) {
    const req = e.request;
    // أي حاجة مش GET (الرفع للسيرفر) بتعدي على الشبكة زي ما هي — مفيش كاش للكتابة
    if (req.method !== 'GET') return;
    let url;
    try { url = new URL(req.url); } catch (err) { return; }
    if (isApi(req.url)) return;                       // بيانات السيرفر مالهاش كاش خالص
    if (url.origin !== self.location.origin) return;  // ملفات خارجية (xlsx مثلاً) شبكة بس

    // فتح التطبيق نفسه: الشبكة الأول (عشان التحديثات توصل)، ولو مفيش نت نفتح من الكاش
    if (req.mode === 'navigate') {
        e.respondWith((async function () {
            const cache = await caches.open(CACHE);
            try {
                const fresh = await Promise.race([
                    fetch(req),
                    new Promise(function (_, rej) { setTimeout(function () { rej(new Error('timeout')); }, NET_TIMEOUT); })
                ]);
                if (fresh && fresh.ok) {
                    cache.put('index.html', fresh.clone()).catch(function () { });
                    return fresh;
                }
            } catch (err) { }
            const hit = (await cache.match('index.html', { ignoreSearch: true })) ||
                (await cache.match('./', { ignoreSearch: true }));
            if (hit) return hit;
            return new Response('<!doctype html><meta charset="utf-8"><h1 style="font-family:sans-serif;text-align:center;margin-top:40vh">التطبيق لسه ما اتحمّلش على الجهاز — افتحه مرة واحدة والنت شغال</h1>', {
                status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' }
            });
        })());
        return;
    }

    // باقي ملفات التطبيق: من الكاش فورًا، والتحديث في الخلفية.
    // المطابقة بالرابط كامل (بالبصمة) — لو استخدمنا ignoreSearch هنا،
    // المتصفح بيرجّع نسخة قديمة من v2core/v2boot/qbank بعد أي تحديث.
    e.respondWith((async function () {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req);
        if (hit) {
            fetch(req).then(function (r) { if (r && r.ok) cache.put(req, r.clone()); }).catch(function () { });
            return hit;
        }
        try {
            const r = await fetch(req);
            if (r && r.ok) cache.put(req, r.clone()).catch(function () { });
            return r;
        } catch (err) {
            return new Response('', { status: 504, statusText: 'offline' });
        }
    })());
});
