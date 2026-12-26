const cacheName = `straits-signal-v4:${self.registration.scope}`;
const shell = ['./', './index.html', './app.css', './app.js', './quote.js', './store.js', './manifest.webmanifest', './icons/signal.svg', './icons/signal-192.png', './icons/signal-512.png'];
const urls = new Set(shell.map(path => new URL(path,self.registration.scope).href));
// Let an update wait until existing clients close. Never swap the shell beneath an open tab.
self.addEventListener('install', event => event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(shell.map(path => new Request(new URL(path,self.registration.scope), {cache:'reload'}))))));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith('straits-signal-v') && key.endsWith(`:${self.registration.scope}`) && key !== cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !urls.has(event.request.url)) return;
  event.respondWith(caches.open(cacheName).then(async cache => await cache.match(event.request) || fetch(event.request)));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing = windows.find(client => client.url.startsWith(self.registration.scope));
    if (existing) return existing.focus();
    return self.clients.openWindow(self.registration.scope);
  })());
});