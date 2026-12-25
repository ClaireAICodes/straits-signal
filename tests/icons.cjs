const {chromium} = require('playwright');
const {serve} = require('./serve.cjs');
(async()=>{
  const {server,url} = await serve();
  let browser;
  try {
    browser = await chromium.launch();
    for (const size of [192,512]) {
      const page = await browser.newPage({viewport:{width:size,height:size}});
      await page.goto(url+'icons/signal.svg');
      await page.screenshot({path:`icons/signal-${size}.png`});
      await page.close();
    }
  } finally { await browser?.close(); server.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
