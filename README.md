# Straits Signal

A mobile-first Bitcoin price tracker using Coinbase's direct BTC-USD spot quote. Prices and alert targets are in US dollars (USD); timestamps remain in Singapore time (SGT). The lighthouse beam marks a fresh quote; the paper log keeps alerts on this device.

USD quotes and alerts start in a separate local store. Older SGD quotes and targets are left untouched and are not shown, converted, or reused as USD. Set new USD targets if you previously used SGD alerts.

## Run locally

1. Install or use an existing Node.js runtime.
2. From this folder, run `node tests/serve.cjs`.
3. Open `http://localhost:8765/straits-signal/`. Do not open `index.html` as a file.

Check the source and timestamp, then choose **Set price alert**. A target already met by a fresh quote asks for confirmation. Alerts are one-shot and persist locally. With the app open, allowed browser notifications supplement the in-app notice. There is no reliable closed-app monitoring; reopening checks the latest observed price. Brief moves may be missed. The last known price is labeled offline.

## Hosting and verification

The app is static and uses relative assets for the `/straits-signal/` GitHub Pages project path. Public deployment is separate from local verification. For a clean site build include `.nojekyll`, `index.html`, `app.css`, `app.js`, `art.js`, `quote.js`, `store.js`, `sw.js`, `manifest.webmanifest`, `icons/`, and `design/plate.css`. No keys, account, or backend are required.

With Playwright available to Node, run `node tests/browser.cjs` for live quote and separate deterministic browser cases, and `node tests/background.cjs` for the desktop install and periodic sync capability probe. Do not infer closed-app checks from registration alone.
