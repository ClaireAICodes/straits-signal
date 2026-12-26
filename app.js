import {CADENCE, MAX_AGE, fetchQuote, isFresh} from './quote.js';
import {state, meets, claim, recordQuote} from './store.js';

const $ = id => document.getElementById(id);
const panel = $('panel'), sheet = $('sheet'), content = $('sheet-content');
const number = new Intl.NumberFormat('en-SG');
const time = new Intl.DateTimeFormat('en-SG', {timeZone:'Asia/Singapore', dateStyle:'medium', timeStyle:'medium', hourCycle:'h23'});
const stamp = at => `${time.format(at)} SGT`;
const parts = cents => [number.format(Math.floor(cents/100)), String(cents%100).padStart(2,'0')];
const amount = (cents, full = false) => { const [whole, fraction] = parts(cents); return `${whole}${full || fraction !== '00' ? '.'+fraction : ''}`; };
const money = (cents, full = false) => `S$${amount(cents, full)}`;
const direction = a => `At or ${a.direction === 'up' ? 'above' : 'below'}`;
const note = 'Checks run while the app is active and resume on reopen. Brief moves between checks or while closed can be missed.';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('straits-signal') : null;
let saved = {alerts:[], quote:null}, live, editor, busy = false, problem = '';
let cooldown, nextCheck = 0, expiry, timer, storageError = false, listKey, suspended = false, generation = 0;
const waiting = () => cooldown?.until > Date.now();
function mergeCooldown(known, candidate) {
  return !known || candidate.until > known.until || (candidate.until === known.until && candidate.limited) ? candidate : known;
}
const refresh = $('refresh');
// Deterministic decorative water texture from the approved harbour artwork.
let seed = 4;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
$('ripples').innerHTML = Array.from({length:410}, (_,i) => {
  const x = rand()*400, y = 168+rand()*53, w = rand()*26+2;
  return `<rect x="${x}" y="${y}" width="${w}" height="${rand()*1.7+.3}" fill="${Math.abs(x+w/2-124)<rand()*58?'#ffda8a':i%2?'#29345a':'#ff9c78'}" opacity="${rand()*.7+.2}"/>`;
}).join('');
const current = () => navigator.onLine && !suspended && !waiting() && isFresh(live) ? live : null;
function putText(id, text) { if ($(id).textContent !== text) $(id).textContent = text; }
function renderQuote() {
  const fresh = current(), quote = fresh || saved.quote;
  const cooling = waiting();
  const status = !navigator.onLine ? 'Offline' : cooling && cooldown.limited ? 'Rate limited' : fresh ? 'Fresh' : busy && !cooling ? 'Checking…' : quote ? 'Out of date' : problem || cooling ? 'Unavailable' : 'Checking…';
  document.body.classList.toggle('paused', !fresh);
  putText('quality', status);
  const price = $('price');
  if (price.dataset.cents !== String(quote?.cents)) {
    price.dataset.cents = String(quote?.cents);
    const [whole, fraction] = quote ? parts(quote.cents) : ['···',''];
    price.dataset.wide = String(Boolean(quote && quote.cents >= 100_000_000));
    price.innerHTML = (quote ? '<span class="currency">$</span>' : '') + whole + (quote ? `<small>.${fraction}</small>` : '');
  }
  putText('stamp', `Coinbase spot · ${quote ? stamp(quote.at) : 'No update yet'}`);
  putText('reason', fresh ? '' : `${quote ? 'Last known price.' : !navigator.onLine ? 'No saved price.' : ''} ${!navigator.onLine ? 'Checks paused until connected.' : cooling ? 'Retry after '+stamp(cooldown.until)+'.' : busy ? (quote ? 'Waiting for a new quote.' : '') : problem || (quote ? 'Refresh for a new quote.' : '')}`.trim());
  refresh.setAttribute('aria-disabled', String(busy || cooling || !navigator.onLine));
  clearTimeout(expiry);
  if (fresh) expiry = setTimeout(updateQuoteAndWarning, Math.max(1, fresh.at+MAX_AGE-Date.now()+1));
  else if (cooling) expiry = setTimeout(updateQuoteAndWarning, Math.min(2_147_000_000, Math.max(0,cooldown.until-Date.now())));
}
function updateQuoteAndWarning() { renderQuote(); guidance(); }
const notifications = () => 'Notification' in window && 'serviceWorker' in navigator ? Notification.permission : 'unavailable';
const alertText = a => `${direction(a)} ${money(a.cents)}`;
function list(focus) {
  if (editor) return;
  const key = JSON.stringify([saved.alerts, notifications(), storageError]);
  if (key !== listKey || focus) {
    const prior = focus || document.activeElement?.id;
    listKey = key;
    const permission = notifications();
    const delivery = {denied:'Blocked in browser settings. In-app alerts still work.', unavailable:'Not supported here. In-app alerts still work.', granted:'On for active checks. In-app alerts stay on.'}[permission];
    const deliveryOpen = panel.querySelector('details')?.open;
    panel.innerHTML = (storageError ? '<p class="notice" role="status">Local storage is unavailable. Alert changes could not be saved.</p>' : '') +
      saved.alerts.filter(a => a.hit && !a.dismissed).map(a => `<article class="notice"><h2>Target reached</h2><p>${alertText(a)}<br>Observed ${money(a.hit.cents,true)} at ${stamp(a.hit.observed)}.</p><button id="dismiss-${a.id}" data-action="dismiss" data-id="${a.id}" aria-label="Dismiss notice: ${alertText(a)}">Dismiss</button></article>`).join('') +
      `<div class="row title"><h2 id="log-title">Price alerts</h2><span class="caption">${saved.alerts.length ? `${saved.alerts.length} on this device` : 'On this device'}</span></div>
      ${saved.alerts.length ? saved.alerts.map(a => `<button id="row-${a.id}" class="target" data-action="detail" data-id="${a.id}"><span class="disc ${a.direction === 'down' ? 'down' : ''}" aria-hidden="true"><svg width="22" viewBox="0 0 24 24"><path d="${a.direction === 'up' ? 'M5 19L19 5M6 5h13v13' : 'M5 5l14 14M6 19h13V6'}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></span><span><span class="dir">${direction(a)}</span><b>${money(a.cents)}</b></span><span class="tag ${a.hit ? 'hit' : ''}">${a.hit ? 'Triggered' : 'Armed'}</span><span class="chev" aria-hidden="true">›</span></button>`).join('') : '<p class="empty">No alerts yet. Set a target above or below the Bitcoin price.</p>'}
      <details class="delivery" ${deliveryOpen ? 'open' : ''}><summary>Monitoring &amp; notifications</summary><p>${note}</p>${delivery ? `<b>Device notifications</b><p>${delivery}</p>` : '<button class="notify" id="enable" data-action="enable">Device notifications <span>Enable</span></button>'}</details>`;
    if (prior && prior !== 'refresh') ($(prior) || $('new')).focus({preventScroll: !focus});
  }
}
function announce(hits) {
  if (!hits.length) return;
  $('announce').textContent = `Target reached: ${hits.map(alertText).join('; ')}.`;
  document.body.classList.add('signal-hit');
  setTimeout(() => document.body.classList.remove('signal-hit'), 650);
}
function broadcast(hits = []) { channel?.postMessage(hits); announce(hits); }
async function notify(hits) {
  if (!hits.length || notifications() !== 'granted') return;
  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration?.active) await Promise.all(hits.map(a => registration.showNotification('Straits Signal · Target reached', {
      body:`${alertText(a)} · Observed ${money(a.hit.cents,true)}`, tag:`${a.id}-${a.revision}`, icon:'./icons/signal-192.png'
    })));
  } catch (error) { console.warn('Device notification unavailable', error); }
}
function apply(value) { saved = value; updateQuoteAndWarning(); list(); }
function learnCooldown(candidate) {
  if (!candidate || candidate.until <= Date.now()) return false;
  cooldown = mergeCooldown(waiting() ? cooldown : null, candidate);
  live = null;
  return true;
}
function storageFailed(error) { console.error(error); storageError = true; list(); }
channel?.addEventListener('message', async ({data}) => {
  try {
    const {value} = await state();
    const cooling = learnCooldown(value.cooldown);
    apply(value);
    if (cooling) schedule();
    announce(data);
  } catch (error) { storageFailed(error); }
});

function readTarget() {
  const input = $('amount');
  if (!input) return null;
  const text = input.value.trim();
  if (!/^(?:\d{1,9}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction=''] = text.replaceAll(',','').split('.');
  const cents = Number(whole)*100 + Number(fraction.padEnd(2,'0'));
  return cents ? {cents, direction: content.querySelector('input:checked').value} : null;
}
function guidance() {
  if (!editor || !$('guidance')) return;
  const target = readTarget(), quote = current();
  const immediate = Boolean(target && quote && meets(target,quote));
  const message = immediate ? 'Already met. Saving will trigger this alert now if the quote is still fresh and qualifies.' : !quote ? 'Saved on this device. Checks resume with a fresh price.' : 'Fires once while the app is active. Checks resume on reopen.';
  putText('reference', quote ? `Current spot: ${money(quote.cents,true)}` : 'No fresh spot quote');
  $('guidance').classList.toggle('notice', immediate);
  putText('guidance', message);
  putText('save', immediate ? 'Save & trigger now' : editor.original?.hit ? 'Save & re-arm' : editor.original ? 'Save changes' : 'Save alert');
  return immediate;
}
const sheetHeader = title => `<div class="row"><h2 id="editor-title" tabindex="-1">${title}</h2><button type="button" class="close" data-action="close" aria-label="Cancel">×</button></div>`;
function revealSheet() {
  if (!sheet.open) sheet.showModal();
  $('editor-title').focus();
}
function openDetail(original, opener) {
  editor = {original, opener, view:'detail'};
  content.innerHTML = `${sheetHeader('Alert details')}<div class="detail">
    <div class="caption">Bitcoin · ${direction(original).toLowerCase()} · SGD</div>
    <b>${money(original.cents)}</b><div class="tag ${original.hit ? 'hit' : ''}">${original.hit ? 'Triggered' : 'Armed'}</div>
    <p>${original.hit ? `Observed ${money(original.hit.cents,true)} at ${stamp(original.hit.observed)}.` : 'Fires once while the app is active. Checks resume on reopen.'}</p>
    <button class="primary" type="button" data-action="close">Done</button>
    <div class="detail-actions"><button type="button" data-action="edit">Edit alert</button><button type="button" data-action="ask-delete">Delete alert</button></div></div>`;
  revealSheet();
}
function openEditor(original, opener) {
  editor = {original, opener, view:'edit'};
  content.innerHTML = `<form id="editor-form" novalidate>${sheetHeader(original ? 'Edit alert' : 'Set price alert')}
    <fieldset class="choice"><legend class="sr-only">Alert direction</legend><label><input type="radio" name="direction" value="up" ${original?.direction !== 'down' ? 'checked' : ''}><span>At or above</span></label><label><input type="radio" name="direction" value="down" ${original?.direction === 'down' ? 'checked' : ''}><span>At or below</span></label></fieldset>
    <label class="caption" for="amount">Target price (SGD)</label><div class="step row"><button type="button" data-action="less" aria-label="Subtract 500 Singapore dollars">−</button><div class="amount"><span aria-hidden="true">$</span><input id="amount" inputmode="decimal" autocomplete="off" placeholder="0.00" aria-describedby="input-error guidance" value="${original ? amount(original.cents) : ''}"></div><button type="button" data-action="more" aria-label="Add 500 Singapore dollars">+</button></div>
    <div class="ticks" aria-hidden="true"></div><p id="reference" class="caption"></p>
    <p id="input-error" class="hit" role="status" hidden></p><p id="guidance" aria-live="polite"></p><button class="primary" id="save" type="submit"></button>
    ${original ? '<button class="remove" type="button" data-action="ask-delete">Delete alert</button>' : ''}</form>`;
  guidance(); revealSheet();
}
function closeEditor(focus) {
  const id = focus || editor?.opener || 'new';
  editor = null;
  sheet.close(); content.replaceChildren();
  list(id);
}
function editorError(message) {
  $('input-error').hidden = false; putText('input-error', message);
}
content.addEventListener('input', () => {
  if (!$('amount')) return;
  $('input-error').hidden = true; $('amount').removeAttribute('aria-invalid'); guidance();
});
content.addEventListener('submit', async event => {
  event.preventDefault();
  if (!editor || editor.pending) return;
  const target = readTarget();
  if (!target) { editorError('Enter a price above zero with up to two decimal places (up to nine whole digits).'); $('amount').setAttribute('aria-invalid','true'); $('amount').focus(); return; }
  const session = editor, original = session.original;
  const confirmed = $('save').textContent === 'Save & trigger now';
  session.pending = true;
  try {
    const {value, result} = await state(local => {
      const index = local.alerts.findIndex(a => a.id === original?.id);
      if (original && (index < 0 || local.alerts[index].revision !== original.revision)) return {conflict:true};
      const observed = current();
      const quote = observed && observed.at >= (local.quote?.at ?? 0) ? observed : null;
      if (quote && meets(target,quote) && !confirmed) return {confirm:true};
      const alert = {...target, id:original?.id ?? crypto.randomUUID(), revision:crypto.randomUUID()};
      if (index < 0) local.alerts.push(alert); else local.alerts[index] = alert;
      return {id:alert.id, hits:claim([alert],quote)};
    });
    apply(value);
    if (result.confirm) { editorError('A new price already meets this target. Confirm with Save & trigger now.'); return; }
    if (result.conflict) { editorError('This alert changed in another tab. Close and reopen it before editing.'); return; }
    closeEditor(`row-${result.hits[0]?.id ?? result.id}`); broadcast(result.hits); void notify(result.hits);
  } catch (error) { storageFailed(error); editorError('Could not save this alert on this device.'); }
  finally { session.pending = false; }
});
async function changeAlert(id, action) {
  const session = editor;
  if (session?.pending) return;
  if (session) session.pending = true;
  try {
    const {value,result} = await state(local => {
      const index = local.alerts.findIndex(a => a.id === id);
      if (index < 0) return false;
      const alert = local.alerts[index];
      if (action === 'delete') {
        if (alert.revision !== session.original.revision) return false;
        local.alerts.splice(index, 1);
      } else if (alert.hit) alert.dismissed = true;
      return true;
    });
    apply(value); broadcast();
    if (action === 'delete') { if (result) closeEditor('new'); else putText('delete-copy','This alert changed in another tab. Close and reopen the alert list.'); }
    else ($(`row-${id}`) || $('new')).focus();
  } catch (error) { storageFailed(error); if (session) putText('delete-copy','Could not delete this alert on this device.'); }
  finally { if (session) session.pending = false; }
}
$('new').addEventListener('click', () => openEditor(null, 'new'));
panel.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || editor) return;
  const {action,id} = button.dataset;
  if (action === 'detail') {
    const alert = saved.alerts.find(a => a.id === id);
    if (alert) openDetail(alert,button.id);
  } else if (action === 'dismiss') await changeAlert(id,action);
  else if (action === 'enable') {
    try { await Notification.requestPermission(); } catch (error) { console.warn(error); }
    list();
  }
});
function keepAlert() {
  const {original,opener,previous} = editor;
  if (previous === 'edit') openEditor(original,opener); else openDetail(original,opener);
}
content.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || !editor || editor.pending) return;
  const {original,opener} = editor;
  const {action,id} = button.dataset;
  if (action === 'close') closeEditor();
  else if (action === 'edit') openEditor(original,opener);
  else if (action === 'less' || action === 'more') {
    const base = readTarget()?.cents ?? current()?.cents ?? 0;
    const adjusted = base + (action === 'less' ? -50_000 : 50_000);
    if (adjusted > 0 && adjusted <= 99_999_999_999) {
      $('amount').value = amount(adjusted);
      $('amount').dispatchEvent(new Event('input', {bubbles:true}));
    }
  } else if (action === 'ask-delete') {
    editor.previous = editor.view;
    editor.view = 'delete';
    content.innerHTML = `${sheetHeader('Delete alert?')}<p id="delete-copy">${alertText(original)}. This removes the target from this device.</p><button class="primary danger" data-action="delete" data-id="${original.id}">Delete alert</button><button class="remove" data-action="keep">Keep alert</button>`;
    revealSheet();
  } else if (action === 'keep') keepAlert();
  else if (action === 'delete') await changeAlert(id,action);
});
sheet.addEventListener('cancel', event => {
  event.preventDefault();
  if (!editor || editor.pending) return;
  if (editor.view === 'delete') keepAlert(); else closeEditor();
});
sheet.addEventListener('click', event => {
  if (event.target === sheet && event.clientY < sheet.getBoundingClientRect().top && !editor?.pending) closeEditor();
});

function schedule() {
  clearTimeout(timer);
  if (!busy && !document.hidden && !suspended && navigator.onLine) {
    timer = setTimeout(check, Math.min(2_147_000_000, Math.max(0,nextCheck-Date.now(),waiting() ? cooldown.until-Date.now() : 0)));
  }
}
async function check(manual = false) {
  if (busy || suspended || document.hidden || !navigator.onLine) { updateQuoteAndWarning(); return; }
  busy = true; const version = generation;
  let attempted = false;
  try {
    try { learnCooldown((await state()).value.cooldown); } catch (error) { storageFailed(error); }
    if (version !== generation || waiting()) return;
    attempted = true; updateQuoteAndWarning();
    const quote = await fetchQuote();
    if (version !== generation || suspended || document.hidden || !navigator.onLine) return;
    let update;
    try { update = await state(local => {
      // Check and clear in the same transaction that records the quote.
      if (version !== generation || document.hidden || !navigator.onLine || local.cooldown?.until > Date.now()) return null;
      delete local.cooldown;
      return recordQuote(local,quote);
    }); }
    catch (error) { storageFailed(error); }
    if (version !== generation || suspended || document.hidden || !navigator.onLine) return;
    learnCooldown(update?.value.cooldown);
    if (waiting()) return;
    if (update && !update.result) throw new Error('Waiting for a newer spot price.');
    live = quote; problem = '';
    if (update) { apply(update.value); broadcast(update.result); void notify(update.result); }
    if (manual === true && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
      $('beam').animate([{clipPath:'inset(0 0 0 100%)'}, {clipPath:'inset(0)'}], {duration:380,easing:'cubic-bezier(.2,.7,.2,1)'});
    }
  } catch (error) {
    if (version === generation) { live = null; problem = error.message; }
    if (error.cooldown) {
      try {
        const {value} = await state(local => {
          local.cooldown = mergeCooldown(local.cooldown, error.cooldown);
        });
        learnCooldown(value.cooldown);
        broadcast();
      } catch (failure) { learnCooldown(error.cooldown); storageFailed(failure); }
    }
  } finally {
    busy = false;
    if (attempted) nextCheck = version === generation ? Date.now()+CADENCE : Date.now();
    updateQuoteAndWarning(); schedule();
  }
}
refresh.onclick = () => void check(true);
function pause() { generation++; live = null; clearTimeout(timer); updateQuoteAndWarning(); }
function resume() { pause(); if (navigator.onLine && !document.hidden) { nextCheck = Date.now(); void check(); } }
window.addEventListener('offline', pause);
window.addEventListener('online', resume);
document.addEventListener('visibilitychange', () => document.hidden ? pause() : resume());
window.addEventListener('pagehide', () => { suspended = true; pause(); });
window.addEventListener('pageshow', event => { if (event.persisted) { suspended = false; resume(); } });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(console.warn);
list();
try { const {value} = await state(); learnCooldown(value.cooldown); apply(value); } catch (error) { storageFailed(error); }
resume();