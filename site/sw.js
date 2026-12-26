const CACHE='langblue-community-v6-independent-messaging';
const SHELL=['/','/index.html','/messages.html','/assets/css/community.css','/assets/css/messages.css','/assets/js/messages.js','/assets/css/seasonal-themes.css','/assets/js/seasonal-themes.js'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
 const request=event.request;if(request.method!=='GET')return;
 const url=new URL(request.url);if(url.origin!==self.location.origin)return;
 if(request.mode==='navigate'){event.respondWith(fetch(request).catch(()=>caches.match(request).then(cached=>cached||caches.match('/index.html'))));return;}
 if(SHELL.includes(url.pathname)){event.respondWith(fetch(request).then(response=>{if(response.ok){const copy=response.clone();caches.open(CACHE).then(cache=>cache.put(request,copy));}return response;}).catch(()=>caches.match(request)));}
});
