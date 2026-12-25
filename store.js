import {isFresh} from './quote.js';

let opening;
function database() {
  return opening ??= new Promise((resolve, reject) => {
    // Keep legacy SGD quotes and alerts untouched in their original database.
    const request = indexedDB.open('straits-signal-usd', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('local');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// All writes and alert claims share one serialized read/write transaction.
export async function state(change) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('local', change ? 'readwrite' : 'readonly');
    const store = tx.objectStore('local');
    const get = store.get('state');
    let value, result, failure;
    get.onsuccess = () => {
      value = get.result ?? {alerts: [], quote: null};
      if (!change) return;
      try {
        result = change(value);
        store.put(value, 'state');
      } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => resolve({value, result});
    tx.onabort = () => reject(failure ?? tx.error);
  });
}

export const meets = (target, quote) => target.direction === 'up' ? quote.cents >= target.cents : quote.cents <= target.cents;
export function claim(alerts, quote) {
  if (!isFresh(quote)) return [];
  return alerts.filter(alert => {
    if (alert.hit || !meets(alert, quote)) return false;
    alert.hit = {cents: quote.cents, at: quote.at, observed: quote.observed};
    return true;
  });
}

export function recordQuote(local, quote) {
  if (!isFresh(quote) || (local.quote && local.quote.at > quote.at)) return null;
  local.quote = quote;
  return claim(local.alerts, quote);
}
