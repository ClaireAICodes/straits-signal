const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {chromium} = require('playwright');
const {serve} = require('./serve.cjs');
const endpoint = 'https://api.coinbase.com/v2/prices/BTC-SGD/spot?';
const source = `${endpoint}*`;
const results = {fixtures:[], errors:[]};
const pass = text => { results.fixtures.push(text); console.log(text); };
const quality = (p,text) => exact(p,'#quality',text);
const exact = (p,s,text) => p.waitForFunction(([s,text])=>document.querySelector(s)?.textContent===text,[s,text]);
const rows = p => p.locator('.target');
const hit = p => p.getByRole('heading',{name:'Target reached'});
async function open(p) { await p.getByRole('button',{name:'Set price alert'}).click(); }
async function target(p,price,below) {
  if (below) {
    await p.locator('.choice label').getByText('At or below').click();
    assert.equal(await p.getByRole('radio',{name:'At or below'}).isChecked(),true);
  }
  await p.getByLabel('Target price (SGD)').fill(price);
}
async function submit(p) { await p.locator('#save').click(); }
async function layout(p,width,state,capture=true) {
  await p.setViewportSize({width,height:width===320?640:width===390?844:900});
  const overflow = await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#price,.target,#panel,.choice,.amount')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>`${e.id||e.className}: ${e.scrollWidth}/${e.clientWidth}`));
  assert.deepEqual(overflow,[],`${width} ${state}`);
  if (capture) await p.screenshot({path:`evidence/fixture-${width}-${state}.png`,fullPage:true});
}
(async()=>{
  const {server,url}=await serve();
  let b;
  await fs.mkdir('evidence',{recursive:true});
  try {
    b=await chromium.launch(); results.chromium=b.version(); results.testedAt=new Date().toISOString(); results.origin=url;
    assert.equal((await fetch(new URL('/app.js',url))).status,404);
    assert.equal(new URL(url).pathname,'/straits-signal/');
    assert.equal((await fetch(new URL('/bitcoin-price-pwa-trial/',url))).status,404);
    const live = await b.newPage({viewport:{width:390,height:844}});
    try {
    live.on('pageerror',e=>results.errors.push(String(e)));
    const [r] = await Promise.all([live.waitForResponse(r=>r.url().startsWith(endpoint)), live.goto(url)]);
    const headers = await r.allHeaders();
    results.live = {url:r.url(),status:r.status(),headers:Object.fromEntries(['access-control-allow-origin','cache-control','cf-cache-status','content-type','date','last-modified'].map(name=>[name,headers[name]])),body:await r.json()};
    assert.equal(r.status(),200);
    assert.equal(results.live.body.data.base,'BTC');
    assert.equal(results.live.body.data.currency,'SGD');
    await quality(live,'Fresh');
    results.live.ui = await live.locator('.readout').innerText();
    assert.ok(Date.now()-Date.parse(results.live.headers['last-modified']) < 90_000);
    await live.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    const liveCDP = await live.context().newCDPSession(live);
    const manifest = await liveCDP.send('Page.getAppManifest');
    results.installability = {
      manifest: JSON.parse(manifest.data),
      errors: (await liveCDP.send('Page.getInstallabilityErrors')).installabilityErrors,
      scope: await live.evaluate(async()=> (await navigator.serviceWorker.ready).scope)
    };
    assert.deepEqual(results.installability.errors,[]);
    assert.equal(results.installability.scope,url);
    assert.equal(new URL(results.installability.manifest.start_url,manifest.url).href,url);
    assert.equal(results.installability.manifest.display,'standalone');
    await live.screenshot({path:'evidence/live-390-fresh.png',fullPage:true});
    console.log('Live browser Coinbase request, dated Fresh UI, clean Chromium installability checks');
    } catch (error) {
      results.liveFailure = String(error.stack || error);
      console.error(results.liveFailure);
    } finally { await live.close(); }

    const c=await b.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',isMobile:true,hasTouch:true,deviceScaleFactor:1});
    let quote=147682.40,mode='good';
    const routes=route=>{
      const at = Date.now() + (mode==='stale'?-600_000:0);
      if (mode==='error') return route.fulfill({status:500});
      return route.fulfill({json:{data:{base:'BTC',currency:mode==='wrong currency'?'USD':'SGD',amount:quote.toFixed(2)}},headers:mode==='undated'?{}:{'Last-Modified':new Date(at).toUTCString()}});
    };
    await c.route(source,routes);
    const p=await c.newPage(); p.on('pageerror',e=>results.errors.push(String(e)));
    const cdp=await c.newCDPSession(p);
    await cdp.send('Browser.setPermission',{origin:new URL(url).origin,permission:{name:'notifications'},setting:'denied'});
    await p.goto(url); await quality(p,'Fresh');
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    assert.equal(await p.evaluate(()=>Notification.permission),'denied');
    await p.getByText('Monitoring & notifications').click();
    await p.getByText('Blocked in browser settings. In-app alerts still work.').waitFor();
    await p.getByText('Monitoring & notifications').click();
    await p.locator('#refresh').focus();
    await p.keyboard.press('Tab'); assert.equal(await p.evaluate(()=>document.activeElement.tagName),'SUMMARY');
    await p.keyboard.press('Tab'); assert.equal(await p.evaluate(()=>document.activeElement.id),'new');
    for(const width of [320,390,1440]) await layout(p,width,'fresh',width!==320);
    await p.setViewportSize({width:390,height:844});
    await p.getByRole('button',{name:'Set price alert'}).tap(); assert.equal(await p.evaluate(()=>document.activeElement.id),'editor-title');
    await p.keyboard.press('Escape'); assert.equal(await p.evaluate(()=>document.activeElement.id),'new');
    await open(p); await target(p,'0'); await submit(p); await p.getByText(/Enter a price above zero/).waitFor();
    await target(p,'149,500');
    await p.getByRole('button',{name:'Add 500 Singapore dollars'}).tap();
    assert.equal(await p.locator('#amount').inputValue(),'150,000');
    await p.getByRole('button',{name:'Subtract 500 Singapore dollars'}).tap();
    assert.equal(await p.locator('#amount').inputValue(),'149,500');
    await target(p,'150,000');
    await p.locator('#amount').blur();
    for(const width of [320,390,1440]) await layout(p,width,'setup',width!==320);
    await p.setViewportSize({width:390,height:844}); await submit(p); await rows(p).first().waitFor();
    await open(p); await target(p,'138,500',true); await submit(p);
    await p.waitForFunction(()=>document.querySelectorAll('.target').length===2);
    for(const width of [320,390,1440]) await layout(p,width,'armed',width!==320);
    await p.setViewportSize({width:390,height:844});
    await rows(p).first().tap();
    await p.getByRole('dialog',{name:'Alert details'}).getByText('Armed').waitFor();
    await layout(p,390,'detail');
    await p.getByRole('button',{name:'Done'}).tap();
    assert.equal(await p.evaluate(()=>document.activeElement.className),'target');
    pass('Focus order, Escape restoration, decimal validation, creation and denied-notification fallback');

    for (const failure of ['undated','stale','error','wrong currency']) {
      mode=failure; quote=150021.08;
      await p.locator('#refresh').click(); await quality(p,'Out of date');
      assert.equal(await hit(p).count(),0); assert.equal(await p.locator('#price').textContent(),'$147,682.40');
    }
    pass('Undated, stale, failed and USD responses cannot fire and do not overwrite the last quote');
    mode='good'; quote=150021.08;
    const other=await c.newPage(); other.on('pageerror',e=>results.errors.push(String(e)));
    await Promise.all([other.goto(url),p.reload()]);
    await Promise.all([hit(p).waitFor(),hit(other).waitFor()]);
    assert.equal(await hit(p).count(),1);
    await quality(p,'Fresh');
    for(const width of [320,390,1440]) await layout(p,width,'triggered',width!==320);
    await other.close();
    assert.equal(await p.evaluate(async()=>{
      const {state}=await import('./store.js');
      return (await state()).value.alerts.filter(a=>a.hit).length;
    }),1);
    await p.reload(); await hit(p).waitFor(); assert.equal(await hit(p).count(),1);
    await p.getByRole('button',{name:/Dismiss notice/}).click(); await hit(p).waitFor({state:'detached'});
    await p.reload(); await quality(p,'Fresh'); assert.equal(await hit(p).count(),0); await rows(p).first().getByText('Triggered').waitFor();
    pass('Two tabs/reopen see one persistent hit; dismissal persists and does not re-arm');

    await rows(p).first().click(); await p.getByRole('button',{name:'Edit alert'}).click(); await target(p,'150021.08');
    await exact(p,'#save','Save & trigger now'); assert.equal(await hit(p).count(),0);
    await submit(p); await hit(p).waitFor();
    await p.getByRole('button',{name:/Dismiss notice/}).click(); await hit(p).waitFor({state:'detached'});
    quote=138500;
    await p.locator('#refresh').click(); await hit(p).waitFor();
    await p.getByText('At or below S$138,500',{exact:false}).first().waitFor();
    await rows(p).first().click(); await p.getByRole('button',{name:'Edit alert'}).click(); await p.getByRole('button',{name:'Delete alert'}).click();
    await p.getByRole('heading',{name:'Delete alert?'}).waitFor();
    await p.getByRole('button',{name:'Keep alert'}).click();
    await p.getByRole('heading',{name:'Edit alert'}).waitFor();
    await p.getByRole('button',{name:'Delete alert'}).click(); await p.getByRole('button',{name:'Delete alert',exact:true}).click();
    await p.waitForFunction(()=>document.querySelectorAll('.target').length===1);
    pass('Above equality warns before explicit re-arm; below equality fires; edit and confirmed delete work');

    await p.getByRole('button',{name:/Dismiss notice/}).click();
    await hit(p).waitFor({state:'detached'});
    await c.unroute(source);
    await c.setOffline(true);
    // This Chromium resets navigator.onLine on a service-worker navigation
    // under legacy network emulation; pin renderer state with the dedicated CDP API.
    await cdp.send('Network.overrideNetworkState',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
    await quality(p,'Offline');
    const offlineResponse = await p.reload();
    const offlineSession = await p.evaluate(() => ({online:navigator.onLine, quality:document.querySelector('#quality')?.textContent}));
    assert.equal(offlineResponse.fromServiceWorker(),true,'offline navigation must be served by the installed worker');
    assert.equal(offlineSession.online,false,JSON.stringify(offlineSession));
    await quality(p,'Offline');
    await rows(p).first().getByText('Triggered').waitFor();
    await p.getByText(/Last known price/).waitFor();
    for(const width of [320,390,1440]) await layout(p,width,'offline',width!==320);
    await open(p); await target(p,'999999999.99'); await submit(p); await p.waitForFunction(()=>document.querySelectorAll('.target').length===2);
    await p.reload(); await p.getByText('S$999,999,999.99',{exact:true}).waitFor();
    await layout(p,320,'offline-wide',false);
    await rows(p).last().click();
    await p.getByRole('button',{name:'Edit alert'}).click();
    assert.equal(await p.getByLabel('Target price (SGD)').inputValue(),'999,999,999.99');
    await submit(p);
    await p.getByRole('heading',{name:'Edit alert'}).waitFor({state:'detached'});
    await p.reload(); await p.getByText('S$999,999,999.99',{exact:true}).waitFor();
    pass('SGD editor round-trips a grouped fractional amount unchanged at 320px');
    pass('Strict repository subpath reopens offline with cached quote and editable persisted alerts');
    await c.close();

    const isolated = await b.newContext();
    const usd = await isolated.newPage();
    usd.on('pageerror',e=>results.errors.push(String(e)));
    const legacy = {quote:{cents:12345678,at:1,observed:1},alerts:[{id:'legacy',revision:'1',cents:100,direction:'up'}]};
    const legacyPage = new URL('legacy-fixture',url).href;
    await usd.route(legacyPage,r=>r.fulfill({contentType:'text/html',body:'<title>Legacy fixture</title>'}));
    await usd.goto(legacyPage);
    const legacyState = (page, name, value) => page.evaluate(({name,value}) => new Promise((resolve,reject)=>{
      const request = indexedDB.open(name,1);
      if (value) request.onupgradeneeded = () => request.result.createObjectStore('local');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction('local',value?'readwrite':'readonly');
        const object = tx.objectStore('local');
        const operation = value ? object.put(value,'state') : object.get('state');
        tx.oncomplete = () => { db.close(); resolve(operation.result); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      };
    }),{name,value});
    const sgd = {quote:{cents:6600000,at:1,observed:1},alerts:[{id:'legacy-sgd',revision:'1',cents:8000000,direction:'up'}]};
    await legacyState(usd,'straits-signal-usd',legacy);
    await legacyState(usd,'straits-signal',sgd);
    await usd.addInitScript(()=>{
      window.channels = [];
      window.notificationsShown = [];
      window.BroadcastChannel = class extends BroadcastChannel {
        constructor(name) { super(name); window.channels.push(name); }
      };
      // Inspect the payload without depending on OS notification delivery.
      Object.defineProperty(Notification,'permission',{value:'granted'});
      ServiceWorkerRegistration.prototype.showNotification = async (title,{body}) => {
        window.notificationsShown.push({title,body});
      };
    });
    let available = false;
    await isolated.route(source,r=>available ? r.fulfill({json:{data:{base:'BTC',currency:'SGD',amount:'70000.25'}},headers:{'Last-Modified':new Date().toUTCString()}}) : r.fulfill({status:500}));
    await usd.goto(url); await quality(usd,'Out of date');
    assert.equal(await usd.locator('#price').textContent(),'$66,000.00');
    await rows(usd).getByText('S$80,000',{exact:true}).waitFor();
    assert.equal(await rows(usd).count(),1);
    assert.deepEqual(await usd.evaluate(()=>window.channels),['straits-signal']);
    await usd.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    available = true;
    await usd.locator('#refresh').click(); await quality(usd,'Fresh');
    assert.equal(await hit(usd).count(),0);
    await open(usd); await target(usd,'70000.25');
    await exact(usd,'#save','Save & trigger now'); await submit(usd);
    await hit(usd).waitFor();
    await usd.waitForFunction(()=>window.notificationsShown.length===1);
    assert.deepEqual(await usd.evaluate(()=>window.notificationsShown),[
      {title:'Straits Signal · Target reached',body:'At or above S$70,000.25 · Observed S$70,000.25'}
    ]);
    assert.deepEqual(await legacyState(usd,'straits-signal-usd'),legacy);
    assert.deepEqual((await legacyState(usd,'straits-signal')).alerts[0],sgd.alerts[0]);
    await isolated.close();
    pass('Legacy SGD survives and remains visible; USD is byte-for-value untouched and invisible; notifications and cross-tab channel use SGD');

    const limited = await b.newContext();
    const epoch = Date.parse('2026-01-01T00:00:00Z');
    await limited.clock.install({time:epoch-60_000});
    await limited.clock.pauseAt(epoch);
    const first = await limited.newPage(), openTab = await limited.newPage();
    for (const page of [first,openTab]) page.on('pageerror',e=>results.errors.push(String(e)));
    let count = 0, releaseShort;
    const retryHeaders = value => ({'Retry-After':value,'Access-Control-Expose-Headers':'Retry-After'});
    await limited.route(source, async route => {
      const n = ++count;
      if (n === 1) {
        await new Promise(resolve => { releaseShort = resolve; });
        return route.fulfill({status:503,headers:retryHeaders(new Date(epoch+60_000).toUTCString())});
      }
      if (n === 2) return route.fulfill({status:429,headers:retryHeaders('120')});
      const at = Number(new URL(route.request().url()).searchParams.get('_'));
      return route.fulfill({json:{data:{base:'BTC',currency:'SGD',amount:'138500.00'}},headers:{'Last-Modified':new Date(at).toUTCString()}});
    });
    // Seed an older shell before the current one installs; activation must remove it.
    const seed = new URL('cache-fixture',url).href;
    await first.route(seed,r=>r.fulfill({contentType:'text/html',body:'<title>Cache fixture</title>'}));
    await first.goto(seed);
    await first.evaluate(async scope => {
      const cache = await caches.open(`straits-signal-v3:${scope}`);
      await cache.put(new URL('app.js',scope),new Response('old app'));
    },url);
    const pending = openTab.waitForRequest(source);
    await openTab.goto(url); await pending;
    await first.goto(url);
    const cooldown = async page => {
      await page.locator('#quality').getByText('Rate limited',{exact:true}).waitFor();
      assert.equal(await page.locator('#refresh').getAttribute('aria-disabled'),'true');
      return page.locator('#reason').textContent();
    };
    const reason = await cooldown(first);
    assert.match(reason,/Retry after/);
    assert.equal(await cooldown(openTab),reason);
    assert.equal(count,2,'one request was already in flight before the first 429');
    assert.deepEqual(await first.evaluate(async()=>{
      const {state}=await import('./store.js'); return (await state()).value.cooldown;
    }),{until:epoch+120_000,limited:true});
    await first.evaluate(()=>{
      const listener = new BroadcastChannel('straits-signal');
      window.shortCommitted = new Promise(done=>listener.addEventListener('message',()=>{ listener.close(); done(); },{once:true}));
    });
    releaseShort(); await first.evaluate(()=>window.shortCommitted);
    assert.equal(await cooldown(openTab),reason,'late shorter 503 must not replace the 429');
    await first.evaluate(()=>navigator.serviceWorker.controller || new Promise(resolve=>navigator.serviceWorker.addEventListener('controllerchange',()=>resolve(),{once:true})));
    assert.deepEqual(await first.evaluate(()=>caches.keys()),[`straits-signal-v6:${url}`]);
    await first.locator('#refresh').evaluate(button=>button.click());
    await first.reload(); assert.equal(await cooldown(first),reason);
    await first.close();
    const late = await limited.newPage(); late.on('pageerror',e=>results.errors.push(String(e))); await late.goto(url);
    assert.equal(await cooldown(late),reason);
    await limited.clock.runFor(119_999);
    assert.equal(count,2,'manual refresh, reload, reopen and timers cannot bypass a known cooldown');
    assert.equal(await cooldown(late),reason);
    await limited.clock.runFor(2);
    await late.locator('#quality').getByText('Fresh',{exact:true}).waitFor();
    assert.ok(count>2,'requests resume at the deadline');
    assert.equal(await late.evaluate(async()=>{
      const {state}=await import('./store.js'); return (await state()).value.cooldown;
    }),undefined);
    results.cooldownRequests = {beforeDeadline:2,afterRecovery:count};
    pass('Shared 429 deadline survives manual refresh, reload, reopen and a late shorter 503; clock-driven recovery and v3 cache cleanup pass');
    await limited.close();

    const concurrent=await b.newContext();
    await concurrent.route(source,r=>r.abort());
    const a=await concurrent.newPage(), d=await concurrent.newPage();
    await Promise.all([a.goto(url),d.goto(url)]);
    await a.evaluate(async()=>{
      const {state}=await import('./store.js');
      await state(s=>{s.alerts.push({id:'fixture-race',direction:'up',cents:500});});
    });
    const race = await Promise.all([a,d].map(page=>page.evaluate(async()=>{
      const {state,recordQuote}=await import('./store.js'); const now=Date.now();
      return (await state(s=>recordQuote(s,{cents:500,at:now,observed:now}))).result?.length ?? 0;
    })));
    assert.equal(race[0]+race[1],1); results.transactionClaimsByTab=race;
    pass('Direct concurrent two-tab transaction probe: exactly one successful claim');
    assert.deepEqual(results.errors,[]);
    results.fixturesPassed=true;
    if (results.liveFailure) throw new Error('Live BTC-SGD verification failed; see liveFailure.');
    results.passed=true;
  } catch(e) { results.passed=false; results.failure=String(e.stack||e); throw e; }
  finally { await b?.close(); server.close(); await fs.writeFile('evidence/browser-results.json',JSON.stringify(results,null,2)+'\n'); }
})().catch(e=>{console.error(e);process.exitCode=1;});