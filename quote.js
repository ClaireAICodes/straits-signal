export const CADENCE = 60_000;
export const MAX_AGE = 90_000;
export function isFresh(quote, now = Date.now()) {
  return Boolean(quote && quote.at <= now + 5000 && now - quote.at <= MAX_AGE);
}
export async function fetchQuote() {
  const response = await fetch(`https://api.coinbase.com/v2/prices/BTC-USD/spot?_=${Date.now()}`, {
    cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) {
    const error = new Error('Coinbase did not return a price.');
    if (response.status === 429 || response.status === 503) {
      const retry = response.headers.get('Retry-After');
      const now = Date.now();
      const until = retry && /^\d+$/.test(retry) ? now+Number(retry)*1000 : Date.parse(retry);
      error.cooldown = {until: Number.isFinite(until) && until <= 8.64e15 ? until : now+CADENCE, limited: response.status === 429};
    }
    throw error;
  }
  const {data} = await response.json();
  const at = Date.parse(response.headers.get('Last-Modified'));
  const observed = Date.now();
  const parts = /^(\d{1,9})(?:\.(\d+))?$/.exec(data?.amount);
  if (!parts || data.base !== 'BTC' || data.currency !== 'USD') throw new Error('Coinbase returned an invalid BTC–USD price.');
  const fraction = (parts[2] || '').padEnd(3, '0');
  const cents = Number(parts[1])*100 + Number(fraction.slice(0,2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
  if (!cents || !isFresh({at}, observed)) throw new Error('Coinbase did not supply a recent, dated spot price.');
  return {cents, at, observed};
}
