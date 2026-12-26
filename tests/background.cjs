const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const {serve} = require('./serve.cjs');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
(async()=>{
  const {server,url} = await serve();
  const result = {testedAt:new Date().toISOString(),url,profile:'fresh persistent headed Chromium, default permissions, no forced background events',simulatedEvents:false};
  let context, profile;
  try {
    profile = await fs.mkdtemp(path.join(process.env.TMPDIR || process.env.TEMP,'straits-chromium-'));
    context = await chromium.launchPersistentContext(profile,{headless:false,ignoreDefaultArgs:['--disable-background-networking','--disable-background-timer-throttling','--disable-backgrounding-occluded-windows','--disable-renderer-backgrounding','--disable-component-update','--disable-sync']});
    const p = context.pages()[0]; p.setDefaultTimeout(12_000);
    await p.goto(url);
    await p.waitForFunction(()=>Boolean(navigator.serviceWorker.controller));
    const cdp = await context.newCDPSession(p);
    result.browser = await cdp.send('Browser.getVersion');
    result.install = {errors:(await cdp.send('Page.getInstallabilityErrors')).installabilityErrors};
    const probe = page => page.evaluate(async()=>{
      const registration = await navigator.serviceWorker.ready;
      const observed = {secure:isSecureContext,mode:matchMedia('(display-mode:standalone)').matches?'standalone':'browser',api:Boolean(registration.periodicSync),notifications:Notification.permission};
      try { observed.permission=(await navigator.permissions.query({name:'periodic-background-sync'})).state; } catch(e) { observed.permissionError=String(e); }
      if (observed.api) {
        try { await registration.periodicSync.register('straits-signal-capability',{minInterval:12*60*60*1000}); observed.registration='succeeded'; } catch(e) { observed.registration=String(e); }
        try { observed.tags=await registration.periodicSync.getTags(); } catch(e) { observed.tagsError=String(e); }
      }
      return observed;
    });
    result.periodic = await probe(p);
    try {
      await cdp.send('PWA.install',{manifestId:url,installUrlOrBundleUrl:url});
      result.install.installed = true;
      await cdp.send('PWA.changeAppUserSettings',{manifestId:url,displayMode:'standalone'});
      const newPage = context.waitForEvent('page',{timeout:4000}).catch(()=>null);
      const launch = await cdp.send('PWA.launch',{manifestId:url});
      result.install.launch = launch;
      const app = await newPage;
      if (!app) throw new Error('No launched application page was observed.');
      await app.waitForFunction(()=>matchMedia('(display-mode:standalone)').matches,{},{timeout:3500});
      result.install.standalone = true;
      const edge = app.locator('#status-edge');
      const measureEdge = () => edge.evaluate(el => {
        const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
        return [rect.top,rect.left,Math.abs(rect.width-document.documentElement.clientWidth)<1,rect.height,css.position,css.backgroundColor,css.pointerEvents];
      });
      assert.deepEqual(await measureEdge(),[0,0,true,12,'fixed','rgb(16, 29, 57)','none']);
      const appCDP = await context.newCDPSession(app);
      await appCDP.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:47}});
      await app.waitForFunction(()=>document.querySelector('#status-edge').offsetHeight===59);
      assert.deepEqual(await measureEdge(),[0,0,true,59,'fixed','rgb(16, 29, 57)','none']);
      await appCDP.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0}});
      result.install.navyEdgeWithAndWithoutInset = true;
      result.installedPeriodic = await probe(app);
      await fs.mkdir('evidence',{recursive:true});
      await app.locator('#new').waitFor();
      await app.waitForFunction(()=>document.querySelector('#quality').textContent==='Fresh');
      await app.screenshot({path:'evidence/desktop-installed.png'});
      await app.close();
    } catch (e) { result.install.attemptError=String(e); }
    const blank=await context.newPage();
    await Promise.all(context.pages().filter(page=>page!==blank).map(page=>page.close()));
    result.appTabsClosed = context.pages().length===1 && context.pages()[0]===blank;
    result.closedWaitMs=3000; await wait(result.closedWaitMs);
    result.actualClosedEvent = 'Not verified; no forced event or test event handler was used.';
    if (result.install.errors.length || !result.install.standalone || result.install.attemptError) process.exitCode=1;
    if (result.install.installed) {
      const cleanupCDP=await context.newCDPSession(blank);
      await cleanupCDP.send('PWA.uninstall',{manifestId:url});
      result.install.uninstalledAfterProbe = true;
    }
  } catch(e) { result.failure=String(e.stack||e); process.exitCode=1; }
  finally {
    await context?.close(); server.close();
    if (profile) await fs.rm(profile,{recursive:true,force:true,maxRetries:5}).catch(()=>{});
    await fs.mkdir('evidence',{recursive:true});
    await fs.writeFile('evidence/background-results.json',JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(result,null,2));
  }
})().catch(e=>{console.error(e);process.exitCode=1;});