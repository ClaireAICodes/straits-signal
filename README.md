# Straits Signal

Evening Watch is a mobile-first Bitcoin price tracker using Coinbase's direct BTC–SGD spot quote. Prices and alert targets are in Singapore dollars (SGD); timestamps are in Singapore time (SGT). The harbour lighthouse marks a fresh quote; the alert log stays on this device.

On the same browser profile and origin, the app reopens the original SGD IndexedDB (`straits-signal`, version 1, object store `local`, record key `state`). Existing SGD targets, triggered/dismissed states, and the last known quote remain available without migration. A quote from storage does not trigger alerts unless a fresh direct SGD quote is fetched. The USD IndexedDB (`straits-signal-usd`) is not opened, changed, converted, or displayed. Data from a different origin or profile is not imported.

## Run locally

1. Install or use an existing Node.js runtime.
2. From this folder, run `node tests/serve.cjs`.
3. Open `http://localhost:8765/straits-signal/`. Do not open `index.html` as a file.

Check the source and timestamp, then choose **Set price alert**. A target already met by a fresh quote asks for confirmation. Alerts are one-shot and persist locally. With the app open, allowed browser notifications supplement the in-app notice. There is no reliable closed-app monitoring; reopening checks the latest observed price. Brief moves may be missed. The last known price is labeled offline.

## Hosting and verification

The app is static and uses relative assets for the `/straits-signal/` GitHub Pages project path. Public deployment is separate from local verification. The new version precaches its complete scope-specific shell and waits for existing app tabs and installed windows to close before activating. Reopen after closing all app windows to pick up the update. Offline reopen uses the installed shell and labels a saved quote as last known. For a clean site build include `.nojekyll`, `index.html`, `app.css`, `app.js`, `quote.js`, `store.js`, `sw.js`, `manifest.webmanifest`, `icons/`. No keys, account, or backend are required.

With Playwright available to Node, run `node tests/browser.cjs` for live quote and separate deterministic browser cases, `node tests/update.cjs` for the offline service-worker upgrade, `node tests/background.cjs` for the desktop install and periodic sync capability probe, and `node tests/icons.cjs` to verify/re-render icon PNGs. Do not infer closed-app checks from registration alone.