import {engrave} from './art.js';
import {CADENCE, MAX_AGE, fetchQuote, isFresh} from './quote.js';
import {state, meets, claim, recordQuote} from './store.js';

const $ = id => document.getElementById(id);
const panel = $('panel');
const number = new Intl.NumberFormat('en-SG');
const time = new Intl.DateTimeFormat('en-SG', {timeZone:'Asia/Singapore', dateStyle:'medium', timeStyle:'medium', hourCycle:'h23'});
const stamp = at => `${time.format(at)} SGT`;
const parts = cents => [number.format(Math.floor(cents/100)), String(cents%100).padStart(2,'0')];
const amount = (cents, full = false) => { const [whole, fraction] = parts(cents); return `${whole}${full || fraction !== '00' ? '.'+fraction : ''}`; };
const money = (cents, full = false) => `US$${amount(cents, full)}`;
const direction = a => `At or ${a.direction === 'up' ? 'above' : 'below'}`;
const note = 'Checks run while the app is active and resume on reopen. Brief moves between checks or while closed can be missed.';
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('straits-signal-usd') : null;
let saved = {alerts:[], quote:null}, live, editor, busy = false, problem = '';
let cooldown, nextCheck = 0, expiry, timer, storageError = false, listKey, suspended = false, generation = 0;
const waiting = () => cooldown?.until > Date.now();
function mergeCooldown(known, candidate) {
  return !known || candidate.until > known.until || (candidate.until === known.until && candidate.limited) ? candidate : known;
}
const desktop = matchMedia('(min-width:960px)');
const refresh = $('refresh');
engrave($('sea'));
function coast() {
  document.body.classList.toggle('editor', Boolean(editor));
  $('sea').setAttribute('viewBox', editor && !desktop.matches ? '0 69 420 68' : '0 0 420 160');
}
desktop.addEventListener('change', coast);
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
    price.className = quote ? `digits-${Math.max(0, Math.floor(quote.cents/100).toString().length-6)}` : '';
    price.innerHTML = whole + (quote ? `<small>.${fraction}</small>` : '');
  }
  putText('stamp', `Coinbase spot · ${quote ? 'Updated '+stamp(quote.at) : 'No update yet'}`);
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
    panel.innerHTML = (storageError ? '<p class="notice" role="status">Local storage is unavailable. Alert changes could not be saved.</p>' : '') +
      saved.alerts.filter(a => a.hit && !a.dismissed).map(a => `<article class="notice"><h2>Target reached</h2><p>${alertText(a)}<br>Observed ${money(a.hit.cents,true)} at ${stamp(a.hit.observed)}.</p><button id="dismiss-${a.id}" data-action="dismiss" data-id="${a.id}" aria-label="Dismiss notice: ${alertText(a)}">Dismiss</button></article>`).join('') +
      `<button id="new" class="primary" data-action="new"><span aria-hidden="true">+</span> Set price alert</button>
      <div class="row title"><h2>Price alerts</h2><span class="caption">On this device</span></div>
      ${saved.alerts.length ? saved.alerts.map(a => `<button id="row-${a.id}" class="target" data-action="edit" data-id="${a.id}"><svg class="arrow" viewBox="0 0 36 40" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><g transform="${a.direction === 'up' ? '' : 'rotate(180 18 20)'}"><path d="M18 35V6m-9 9 9-9 9 9M2 24h12m8 0h12"/></g></svg><span><span class="dir">${direction(a)}</span><b>${money(a.cents)}</b></span><span class="tag ${a.hit ? 'hit' : ''}">${a.hit ? 'Triggered' : 'Armed'}</span><span class="chev" aria-hidden="true">›</span></button>`).join('') : '<p class="empty">No alerts yet. Set a target above or below the Bitcoin price.</p>'}
      <p>${note}</p>${delivery ? `<b>Device notifications</b><p>${delivery}</p>` : '<button class="notify" id="enable" data-action="enable">Device notifications <span>Enable</span></button>'}`;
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
  return cents ? {cents, direction: panel.querySelector('input:checked').value} : null;
}
function guidance() {
  if (!editor || !$('guidance')) return;
  const target = readTarget(), quote = current();
  const immediate = Boolean(target && quote && meets(target,quote));
  const message = immediate ? 'Already met. Saving will trigger this alert now if the quote is still fresh and qualifies.' : !quote ? 'Saved on this device. Checks resume with a fresh price.' : `Alerts fire once. ${note}`;
  $('guidance').classList.toggle('notice', immediate);
  putText('guidance', message);
  putText('save', immediate ? 'Save & trigger now' : editor.original?.hit ? 'Save & re-arm' : editor.original ? 'Save changes' : 'Save alert');
  return immediate;
}
function openEditor(original, opener) {
  editor = {original, opener, deleting:false};
  coast();
  panel.innerHTML = `<form id="editor-form" novalidate><div class="row"><h2 id="editor-title" tabindex="-1">${original ? 'Edit alert' : 'New alert'}</h2><button type="button" class="close" data-action="close" aria-label="Cancel">×</button></div>
    <fieldset class="choice"><legend class="sr-only">Alert direction</legend><label><input type="radio" name="direction" value="up" ${original?.direction !== 'down' ? 'checked' : ''}><span>At or above</span></label><label><input type="radio" name="direction" value="down" ${original?.direction === 'down' ? 'checked' : ''}><span>At or below</span></label></fieldset>
    <label class="caption" for="amount">Target price (USD)</label><div class="amount"><span aria-hidden="true">US$</span><input id="amount" inputmode="decimal" autocomplete="off" aria-describedby="input-error guidance" value="${original ? amount(original.cents) : ''}"></div>
    <p id="input-error" class="hit" role="status" hidden></p><p id="guidance" aria-live="polite"></p><button class="primary" id="save" type="submit"></button>
    ${original ? '<button class="remove" type="button" data-action="ask-delete">Delete alert</button>' : ''}</form>`;
  guidance(); $('editor-title').focus();
}
function closeEditor(focus) {
  const opener = editor?.opener;
  editor = null; coast(); list(focus || opener || 'new');
}
function editorError(message) {
  $('input-error').hidden = false; putText('input-error', message);
}
panel.addEventListener('input', () => {
  if (!$('amount')) return;
  $('input-error').hidden = true; $('amount').removeAttribute('aria-invalid'); guidance();
});
panel.addEventListener('submit', async event => {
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
      return {hits:claim([alert],quote)};
    });
    apply(value);
    if (result.confirm) { editorError('A new price already meets this target. Confirm with Save & trigger now.'); return; }
    if (result.conflict) { editorError('This alert changed in another tab. Close and reopen it before editing.'); return; }
    closeEditor(); broadcast(result.hits); void notify(result.hits);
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
panel.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]');
  if (!button || editor?.pending) return;
  const {action,id} = button.dataset;
  if (action === 'new' || action === 'edit') openEditor(saved.alerts.find(a => a.id === id),button.id);
  else if (action === 'close') closeEditor();
  else if (action === 'ask-delete') {
    editor.deleting = true;
    panel.innerHTML = `<div class="row"><h2 id="editor-title" tabindex="-1">Delete alert?</h2><button class="close" data-action="keep" aria-label="Cancel deletion">×</button></div><p id="delete-copy">${alertText(editor.original)}. This removes the target from this device.</p><button class="danger" data-action="delete" data-id="${editor.original.id}">Delete alert</button><button class="remove" data-action="keep">Keep alert</button>`;
    $('editor-title').focus();
  } else if (action === 'keep') openEditor(editor.original,editor.opener);
  else if (action === 'delete' || action === 'dismiss') await changeAlert(id,action);
  else if (action === 'enable') {
    try { await Notification.requestPermission(); } catch (error) { console.warn(error); }
    list();
  }
});
window.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !editor || editor.pending) return;
  if (editor.deleting) openEditor(editor.original,editor.opener); else closeEditor();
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
