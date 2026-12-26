const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {serve} = require('./serve.cjs');

// A minimal v5 shell using the same scope, cache key and waiting-worker lifecycle.
const previousCache = 'straits-signal-v5:';
const currentCache = 'straits-signal-v6:';
const previousWorker = `
  const scope = self.registration.scope;
  const oldCache = '${previousCache}' + scope;
  self.addEventListener('install', event => event.waitUntil(caches.open(oldCache).then(c => c.add(scope))));
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
  self.addEventListener('fetch', event => {
    if (event.request.url === scope) event.respondWith(caches.open(oldCache).then(c => c.match(scope)));
  });`;

(async () => {
  let previous = true;
  const {server,url} = await serve(0, file => previous ? {
    'sw.js': previousWorker,
    'index.html': '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><h1>Previous SGD shell</h1><script>navigator.serviceWorker.register("./sw.js")</script>'
  }[file] : undefined);
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext();
    await context.route('https://api.coinbase.com/**',route => route.abort());
    const old = await context.newPage();
    await old.goto(url);
    await old.waitForFunction(() => navigator.serviceWorker.controller);
    const unrelated = `${previousCache}${new URL('/other-project/',url)}`;
    await old.evaluate(key => caches.open(key).then(() => {}), unrelated);
    previous = false;
    await old.evaluate(async () => (await navigator.serviceWorker.ready).update().then(() => {}));
    await old.waitForFunction(async () => Boolean((await navigator.serviceWorker.ready).waiting));
    assert.deepEqual((await old.evaluate(() => caches.keys())).sort(), [unrelated, previousCache+url, currentCache+url].sort());

    const next = await context.newPage();
    await next.goto(new URL('/observer',url).href);
    await context.setOffline(true);
    assert.equal((await old.reload()).fromServiceWorker(),true);
    await old.getByRole('heading',{name:'Previous SGD shell'}).waitFor();
    // Keep an out-of-scope observer alive to await activation without creating
    // a fresh client of the old worker during its shutdown.
    await old.close();
    await next.waitForFunction(async ([scope,oldKey]) => {
      const registration = await navigator.serviceWorker.getRegistration(scope);
      return registration?.active?.state === 'activated' && !registration.waiting &&
        !(await caches.has(oldKey));
    },[url,previousCache+url]);
    // The complete waiting shell can activate and reopen without network.
    await next.goto(url);
    assert.equal(await next.locator('meta[name="apple-mobile-web-app-status-bar-style"]').count(),0);
    assert.equal(await next.locator('#status-edge').count(),1);
    await next.getByText('BTC / SGD').waitFor();
    await next.getByRole('button',{name:'Set price alert'}).click();
    await next.getByRole('dialog',{name:'Set price alert'}).waitFor();
    assert.deepEqual((await next.evaluate(() => caches.keys())).sort(), [unrelated, currentCache+url].sort());
    console.log('The old shell still works offline while the update waits; the new shell opens offline with revised iOS markup and preserves other scopes.');
  } finally { await browser?.close(); server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });