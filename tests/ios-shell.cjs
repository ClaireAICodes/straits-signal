const assert = require('node:assert/strict');
const {chromium, devices} = require('playwright');
const {serve} = require('./serve.cjs');

// Checks the iOS launch contract and emulated inset layout, not Apple's native status bar.
(async () => {
  const local = process.env.STRAITS_URL ? null : await serve();
  const url = process.env.STRAITS_URL || local.url;
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({...devices['iPhone 13'], serviceWorkers:'block'});
    await context.route('https://api.coinbase.com/**', route => route.abort());
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:47}});
    assert.equal((await page.goto(url)).status(),200);
    const meta = name => page.locator(`meta[name="${name}"]`).evaluateAll(tags => tags.map(tag => tag.content));
    assert.match((await meta('viewport'))[0], /viewport-fit=cover/);
    assert.deepEqual(await meta('apple-mobile-web-app-capable'), ['yes']);
    assert.deepEqual(await meta('apple-mobile-web-app-status-bar-style'), []);
    const edge = page.locator('#status-edge');
    await edge.waitFor({state:'attached'});
    assert.equal(await edge.isVisible(), false, 'normal browser chrome does not need a fixed edge');
    const measure = () => page.evaluate(() => {
      const sky = document.querySelector('#sky');
      const header = document.querySelector('#sky header');
      return {skyTop:sky.getBoundingClientRect().top, headerTop:header.getBoundingClientRect().top,
        padding:getComputedStyle(sky).paddingTop, background:getComputedStyle(sky).backgroundColor,
        theme:document.querySelector('meta[name="theme-color"]').content};
    });
    assert.deepEqual(await measure(), {skyTop:0,headerTop:61,padding:'61px',background:'rgb(16, 29, 57)',theme:'#101d39'});
    await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:0}});
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#sky')).paddingTop === '14px');
    assert.equal((await measure()).headerTop,14);
    console.log('iOS launch metadata and header clearance pass in mobile emulation; the edge is hidden in browser mode.');
  } finally { await browser?.close(); local?.server.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
