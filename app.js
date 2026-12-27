'use strict';

const $ = id => document.getElementById(id);
const config = window.GREVING_BUDGETS;
const demoAvailable = new URLSearchParams(location.search).has('demo') || !config.supabaseUrl;
const sessionKey = 'grevingbudgets.session.v1';
const demoKey = 'grevingbudgets.demo.v1';
const appearanceKey = 'grevingbudgets.appearance.v1';
const schemeLabels = ['Energy', 'Lavender', 'Lagoon', 'Apricot', 'Verdelia', 'Noctara', 'Iriselle', 'Marea', 'Rosavelle'];
const money = new Intl.NumberFormat('de-DE', {style:'currency', currency:'EUR'});
const dayFormat = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Berlin', year:'numeric', month:'2-digit', day:'2-digit'});
const today = () => dayFormat.format(new Date());
const euros = cents => money.format((cents ?? 0) / 100);
const dateLabel = day => day.split('-').reverse().join('.');
const nextMonth = () => {
  const [year, month] = today().split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0,10);
};
const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char]);

function read(key) {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}

let session = demoAvailable ? null : read(sessionKey);
let demoRole = null;
let children = [];
let childId = null;
let budgetId = null;
let settings = false;
let edit = null;
let busy = false;
let lastSync=null,lastSyncError='';
let worker;
let installPrompt;
window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); installPrompt = event; });
window.addEventListener('appinstalled', () => { installPrompt = null; $('install').hidden = true; });
let updating = false;

const savedAppearance = read(appearanceKey) ?? {};
let preferences = {
  scheme: schemeLabels.some(label => label.toLowerCase() === savedAppearance.scheme) ? savedAppearance.scheme : 'energy',
  theme: savedAppearance.theme === 'dark' ? 'dark' : 'light',
  font: savedAppearance.font === 'large' ? 'large' : 'standard',
  density: savedAppearance.density === 'compact' ? 'compact' : 'comfortable',
  startPage: savedAppearance.startPage === 'settings' ? 'settings' : 'budgets'
};
settings = preferences.startPage === 'settings';
function appearance() {
  preferences=window.GrevingUX?.display('budgets',session?.user?.id,preferences)||preferences;
  for (const key of ['scheme','theme','font','density']) document.documentElement.dataset[key] = preferences[key];
  for (const key of ['scheme','font','density']) $(key).value = preferences[key];
  $('start-page').value = preferences.startPage;
  $('theme').textContent = preferences.theme === 'dark' ? '☀️ Helles Design' : '🌙 Dunkles Design';
  document.querySelector('meta[name=theme-color]').content =
    getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
}
function saveAppearance(toggleTheme = false) {
  const next = {...preferences, ...Object.fromEntries(new FormData($('appearance')))};
  if (toggleTheme) next.theme = preferences.theme === 'dark' ? 'light' : 'dark';
  try {
    window.GrevingUX?.saveDevice('budgets',session?.user?.id,next);
    localStorage.setItem(appearanceKey, JSON.stringify(next));
    preferences = next;
    appearance();
    $('appearance-status').textContent = 'Einstellungen gespeichert.';
    window.GrevingUX?.clean(document.querySelector('#appearance'));
  } catch { $('appearance-status').textContent = 'Die Einstellungen konnten nicht gespeichert werden.'; }
}
function accountInfo() {
  if (demoRole) return {name:demoRole === 'parent' ? 'Eltern' : 'Tochter', email:'Vorschau mit Beispieldaten', key:null};
  let user = session?.user;
  if (!user && session?.access_token) {
    try {
      const part = session.access_token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
      // JWT contents are used only for the display label, never for authorization.
      user = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), c => c.charCodeAt(0))));
    } catch { user = {}; }
  }
  const key = user?.id || user?.sub;
  const meta = user?.user_metadata ?? {};
  return {key, email:user?.email ?? '', name:(key && read('grevingbudgets.profile:' + key)?.firstName)
    || meta.first_name || meta.full_name || session?.displayName || user?.email?.split('@')[0] || 'Konto'};
}

function notice(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

function keepSession(data) {
  session = {access_token:data.access_token, refresh_token:data.refresh_token,
    expires_at:data.expires_at ?? Math.floor(Date.now()/1000) + data.expires_in,
    user:data.user ?? session?.user, displayName:session?.displayName, lastActive:Date.now()};
  localStorage.setItem(sessionKey, JSON.stringify(session));
}

async function request(path, body, token, method = 'POST') {
  const headers = {apikey:config.publishableKey, 'Content-Type':'application/json'};
  if (token) headers.Authorization = 'Bearer ' + token;
  let response;
  try { response = await fetch(config.supabaseUrl.replace(/\/$/, '') + path, {
    method, headers, body:method === 'GET' ? undefined : JSON.stringify(body), cache:'no-store'
  }); } catch { throw new Error(navigator.onLine ? 'Keine Verbindung zum Server. Bitte später erneut versuchen.' : 'Keine Internetverbindung.'); }
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const error = new Error(result?.code === '23505' ? 'Ein Budget mit diesem Namen gibt es bereits.' :
      result?.code === '42501' ? 'Für diese Änderung fehlt die Berechtigung.' :
      path.endsWith('password') ? 'Anmeldung fehlgeschlagen. Prüfe E-Mail und Passwort.' :
      'Supabase meldet einen Fehler (' + response.status + ').');
    error.status = response.status;
    error.code = result?.code || result?.error_code;
    throw error;
  }
  return result;
}

async function ensureSession() {
  if (!session || demoRole) throw new Error('Melde dich zuerst mit deinem Konto an.');
  if (session.expires_at * 1000 < Date.now() + 60_000) {
    try {
      keepSession(await request('/auth/v1/token?grant_type=refresh_token', {refresh_token:session.refresh_token}));
    } catch (error) {
      if ([400,401,403].includes(error.status)) {
        clearSession();
        throw new Error('Deine Sitzung ist abgelaufen. Melde dich erneut an.');
      }
      throw error;
    }
  }
}

async function rpc(name, body = {}) {
  await ensureSession();
  const result = await request('/rest/v1/rpc/greving_budgets_' + name, body, session.access_token);
  session.lastActive = Date.now();
  localStorage.setItem(sessionKey, JSON.stringify(session));
  return result;
}

function clearPasswordForm() {
  $('password-form').reset();
  $('password-verification').hidden = true;
  $('password-form').elements.nonce.required = false;
  $('password-status').textContent = '';
}
function passwordError(error) {
  const messages = {
    current_password_mismatch:'Das aktuelle Passwort ist nicht korrekt.',
    invalid_credentials:'Das aktuelle Passwort ist nicht korrekt.',
    weak_password:'Das neue Passwort erfüllt die Passwortregeln deines Kontos nicht. Wähle ein längeres Passwort mit unterschiedlichen Zeichen.',
    same_password:'Wähle ein anderes Passwort als bisher.',
    reauthentication_needed:'Fordere einen Bestätigungscode an und gib ihn zusammen mit deinen Passwörtern ein.',
    reauthentication_not_valid:'Der Bestätigungscode ist ungültig oder abgelaufen. Fordere einen neuen Code an.',
    over_email_send_rate_limit:'Zu viele Code-Anfragen. Bitte versuche es später erneut.',
    over_sms_send_rate_limit:'Zu viele Code-Anfragen. Bitte versuche es später erneut.',
    over_request_rate_limit:'Zu viele Versuche. Bitte versuche es später erneut.',
    insufficient_aal:'Für dieses Konto ist eine Anmeldung mit Zwei-Faktor-Bestätigung erforderlich.',
    session_not_found:'Deine Sitzung ist abgelaufen. Melde dich erneut an.',
    refresh_token_not_found:'Deine Sitzung ist abgelaufen. Melde dich erneut an.'
  };
  return messages[error.code] || (error.status === 429 ? 'Zu viele Versuche. Bitte versuche es später erneut.' :
    error.status === 401 ? 'Deine Sitzung ist abgelaufen. Melde dich erneut an.' :
    error.status ? 'Die Passwortänderung konnte nicht abgeschlossen werden. Bitte versuche es erneut.' :
    error instanceof TypeError ? 'Keine Verbindung zu Supabase. Prüfe deine Internetverbindung.' : error.message);
}
function clearSession() {
  clearPasswordForm();
  session = demoRole = childId = budgetId = null;
  localStorage.removeItem(sessionKey);
  children = [];
}

function demoData() {
  return read(demoKey) ?? [
    {id:'demo-a', name:'Mia', budgets:[
      {id:'demo-clothes',name:'Kleidung',monthly:7000,nextMonthly:null,entries:[
        {id:'demo-credit',day:today().slice(0,7)+'-01',cents:7000,note:'Monatlicher Zufluss',monthly:true},
        {id:'demo-jeans',day:today(),cents:-2490,note:'Jeans',monthly:false}]},
      {id:'demo-food',name:'Auswärts essen',monthly:1500,nextMonthly:null,entries:[
        {id:'demo-food-credit',day:today().slice(0,7)+'-01',cents:1500,note:'Monatlicher Zufluss',monthly:true}]}]},
    {id:'demo-b', name:'Lea', budgets:[]}
  ];
}

async function loadDisplayName() {
  if (session.displayName) return;
  try {
    // Die Datenbank ordnet dem angemeldeten Konto den Vornamen zu; nur für die Anzeige.
    await ensureSession();
    const current = session;
    const name = await request('/rest/v1/rpc/shopping_actor_name', {}, current.access_token);
    if (session !== current || typeof name !== 'string' || !name || name === 'Unbekannt') return;
    session.displayName = name;
    localStorage.setItem(sessionKey, JSON.stringify(session));
  } catch { /* Ohne Namen bleibt die bisherige Ersatzanzeige; Budgets laden trotzdem. */ }
}

async function load() {
  if (demoRole) {
    children = demoData().filter(child => demoRole === 'parent' || child.id === 'demo-a')
      .map(child => ({...child,role:demoRole}));
  } else if (session) {await loadDisplayName();try{children = await rpc('load');lastSync=Date.now();lastSyncError='';}catch(error){lastSyncError=error.message;throw error;}}
}

const child = () => children.find(item => item.id === childId);
const budget = () => child()?.budgets.find(item => item.id === budgetId);
const balance = item => item.entries.reduce((sum, entry) => sum + entry.cents, 0);

function render() {
  const signedIn = Boolean(session || demoRole);
  $('gate').hidden = signedIn || settings;
  $('login').hidden = demoAvailable || signedIn;
  $('login-intro').hidden = demoAvailable;
  $('demo').hidden = !demoAvailable;
  $('settings').hidden = !settings;
  $('dashboard').hidden = !signedIn || settings;
  $('logout').hidden = !signedIn;
  $('password-panel').hidden = !session || Boolean(demoRole);
  const account = accountInfo();
  $('password-username').value = session ? account.email : '';
  $('profile').textContent = signedIn ? Array.from(account.name)[0].toUpperCase() : '?';
  $('profile').title = signedIn ? account.name + ' · Startseite öffnen' : 'Nicht angemeldet · Startseite öffnen';
  $('profile').setAttribute('aria-label', $('profile').title);
  $('account-status').textContent = signedIn ? (demoRole ? account.email + ' · ' + account.name : 'Angemeldet als ' + account.name + (account.email ? ' · ' + account.email : '')) : 'Nicht angemeldet';
  $('cloud-reload').hidden = !signedIn;
  $('profile-name-form').hidden = !session || !account.key;
  if (document.activeElement !== $('profile-name-form').elements.firstName) $('profile-name-form').elements.firstName.value = session ? account.name : '';
  $('sync').classList.toggle('sync-connected', Boolean(session));
  $('cloud-check').hidden = !session;
  $('budgets-nav').classList.toggle('active', !settings);
  $('settings-nav').classList.toggle('active', settings);
  $('budgets-nav').toggleAttribute('aria-current', !settings);
  $('settings-nav').toggleAttribute('aria-current', settings);
  if (!signedIn) {
    $('dashboard').replaceChildren();
    return;
  }
  if (!child()) childId = children[0]?.id ?? null;
  const active = child();
  if (!active) {
    $('dashboard').innerHTML = '<div class="panel"><h1>Budgets</h1><p>' + (demoRole || lastSync ? 'Für dieses Konto ist kein Kind freigeschaltet.' : lastSyncError ? 'Die Budgets konnten nicht geladen werden. Sie erscheinen, sobald wieder eine Verbindung besteht.' : 'Budgets werden geladen …') + '</p></div>';
    return;
  }
  if (!budget()) budgetId = active.budgets[0]?.id ?? null;
  const selected = budget();
  const parent = active.role === 'parent';
  const selector = children.length < 2 ? '' : children.length < 4
    ? `<div class="child-switch" role="group" aria-label="Kind">${children.map(item =>
      `<button data-child="${safe(item.id)}" aria-pressed="${item.id===childId}">${safe(item.name)}</button>`).join('')}</div>`
    : `<label class="picker">Kind<select id="child-select">${children.map(item =>
      `<option value="${safe(item.id)}" ${item.id===childId?'selected':''}>${safe(item.name)}</option>`).join('')}</select></label>`;
  const total = active.budgets.reduce((sum, item) => sum + balance(item), 0);
  const cards = active.budgets.map(budgetCard).join('');
  $('dashboard').innerHTML = `<section class="overview"><h1>Budgets</h1>${selector}
    <p class="total"><span>${parent?safe(active.name)+' hat noch':'Du hast noch'}</span><strong>${euros(total)}</strong></p>
    <div class="cards">${cards}</div>
    ${parent?`<div class="ux-actionbar">${selected?'<button data-action="new-entry" class="primary">+ Buchung</button>':''}<button data-action="new-budget">+ Budget</button></div>`:'<p class="muted">Lesezugriff</p>'}</section>`
    + (selected ? ledger(selected,parent) : '<div class="panel"><p>Es gibt noch keine Budgets.</p></div>');
}

function budgetCard(item) {
  const left = balance(item);
  // Restbeträge aus Vormonaten können über dem Monatsbudget liegen, dann wäre „von“ falsch.
  const within = item.monthly > 0 && left >= 0 && left <= item.monthly;
  const share = item.monthly > 0 ? Math.max(0, Math.min(100, left / item.monthly * 100)) : 0;
  const hint = !item.monthly ? 'verfügbar' : within ? 'von ' + euros(item.monthly) : 'monatlich ' + euros(item.monthly);
  return `<button class="budget-card" data-budget="${safe(item.id)}" aria-pressed="${item.id===budgetId}">
    <span>${safe(item.name)}</span><strong>${euros(left)}</strong><i class="meter" aria-hidden="true"><i style="width:${share}%"></i></i><small>${hint}</small></button>`;
}

function ledger(item, parent) {
  const entries = [...item.entries].sort((a,b) => b.day.localeCompare(a.day));
  const next = item.nextMonthly == null || item.nextMonthly === item.monthly ? '' : ' · ab ' + dateLabel(nextMonth()) + ' ' + euros(item.nextMonthly);
  return `<section class="panel ledger"><div class="row ledger-heading"><div><h2>${safe(item.name)}</h2>
    <p class="muted">Monatsbudget ${euros(item.monthly)} · zum 01.${next}</p></div>
    ${parent?'<button data-action="edit-budget">Monatsbudget anpassen</button>':''}</div>
    <h3>Buchungen</h3>${entries.length ? `<ul class="entries">${entries.map(entry => `<li>
      <div><strong>${entry.monthly?'Monatlicher Zufluss':safe(entry.note) || (entry.cents>0?'Einnahme':'Ausgabe')}</strong>
      <span class="muted">${dateLabel(entry.day)}${entry.note && !entry.monthly?(entry.cents>0?' · Einnahme':' · Ausgabe'):''}</span></div>
      <strong class="entry-amount ${entry.cents>0?'income':''}">${entry.cents>0?'+':''}${euros(entry.cents)}</strong>
      ${parent&&!entry.monthly?`<button data-entry="${safe(entry.id)}" class="quiet" aria-label="Buchung bearbeiten">⋯</button>`:''}
    </li>`).join('')}</ul>` : '<p class="muted">Noch keine Buchungen.</p>'}</section>`;
}

function editError(message = '') {
  $('edit-error').textContent = message;
  $('edit-error').hidden = !message;
}

function openEditor(type, item = null) {
  if (child()?.role !== 'parent') return;
  edit = {type, item, child:childId, budget:budgetId, requestId:crypto.randomUUID()};
  $('remove').hidden = type !== 'entry' || !item;
  const amount = cents => cents == null ? '' : (Math.abs(cents)/100).toFixed(2).replace('.',',');
  $('editor-title').textContent = type === 'budget' ?
    (item?'Monatsbudget anpassen':'Budget anlegen') : (item?'Buchung bearbeiten':'Buchung eintragen');
  $('fields').innerHTML = type === 'budget' ?
    `<label>Budgetname<input name="name" maxlength="60" required value="${safe(item?.name)}"></label>
     <label>Monatsbudget in €<input name="amount" inputmode="decimal" required value="${amount(item?.nextMonthly ?? item?.monthly ?? 0)}"></label>
     <p class="muted">${item?.monthly != null ? 'Dieser Betrag gilt ab ' + dateLabel(nextMonth()) + '. Die Gutschrift erfolgt jeden Monat zum 01. Bereits gebuchte Beträge bleiben erhalten.' : 'Der erste Zufluss wird für den laufenden Monat mit Datum zum 01. gebucht. Danach erfolgt die Gutschrift jeden Monat zum 01.'}</p>` :
    `<label>Art<select name="direction"><option value="-1">Ausgabe</option><option value="1" ${item?.cents>0?'selected':''}>Einnahme</option></select></label>
     <label>Betrag in €<input name="amount" inputmode="decimal" required value="${amount(item?.cents)}"></label>
     <label>Datum<input name="day" type="date" required max="${today()}" value="${item?.day ?? today()}"></label>
     <label>Notiz (optional)<textarea name="note" maxlength="500" rows="3">${safe(item?.note)}</textarea></label>`;
  editError();
  $('editor').showModal();
}

function parseAmount(value) {
  const match = /^(\d{1,6})(?:[,.](\d{1,2}))?$/.exec(value.trim());
  if (!match) throw new Error('Gib einen Eurobetrag ein, zum Beispiel 12,50.');
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

function demoSave(form, deleting) {
  const data = demoData();
  const active = data.find(item => item.id === edit.child);
  if (edit.type === 'budget') {
    const name = form.get('name').trim();
    if (!name) throw new Error('Gib einen Budgetnamen ein.');
    if (active.budgets.some(item => item.name === name && item.id !== edit.item?.id)) throw new Error('Der Budgetname ist schon vergeben.');
    const monthly = parseAmount(form.get('amount'));
    if (edit.item) Object.assign(active.budgets.find(item => item.id === edit.item.id), {name,nextMonthly:monthly});
    else {
      budgetId = crypto.randomUUID();
      const entries = monthly ? [{id:crypto.randomUUID(),day:today().slice(0,7)+'-01',cents:monthly,note:'Monatlicher Zufluss',monthly:true}] : [];
      active.budgets.push({id:budgetId,name,monthly,nextMonthly:null,entries});
    }
  } else {
    const item = active.budgets.find(item => item.id === edit.budget);
    item.entries = item.entries.filter(entry => entry.id !== edit.item?.id);
    if (!deleting) item.entries.push(entryData(form));
  }
  localStorage.setItem(demoKey, JSON.stringify(data));
}

function entryData(form) {
  const cents = parseAmount(form.get('amount')) * Number(form.get('direction'));
  if (!cents) throw new Error('Der Betrag muss größer als 0 sein.');
  return {id:edit.item?.id ?? edit.requestId, cents, day:form.get('day'),note:form.get('note').trim(),monthly:false};
}

async function save(deleting = false) {
  if (busy) return;
  const form = new FormData($('edit-form'));
  busy = true;
  $('edit-form').querySelectorAll('button').forEach(button => button.disabled = true);
  editError();
  try {
    if (demoRole) demoSave(form, deleting);
    else if (edit.type === 'budget') {
      const name = form.get('name').trim();
      if (!name) throw new Error('Gib einen Budgetnamen ein.');
      budgetId = await rpc('save_budget', {p_child:edit.child,p_id:edit.item?.id ?? null,
        p_name:name,p_monthly:parseAmount(form.get('amount'))});
    } else {
      const value = deleting ? {} : entryData(form);
      await rpc('save_entry', {p_budget:edit.budget,p_id:edit.item?.id ?? null,
        p_day:value.day ?? null,p_cents:value.cents ?? null,p_note:value.note ?? null,p_delete:deleting,p_create:edit.requestId});
    }
    window.GrevingUX?.clean($('edit-form'));
    $('editor').close();
    try { await load(); notice(deleting?'Buchung gelöscht.':'Gespeichert.'); }
    catch { notice('Gespeichert. Tippe auf Sync, um die Ansicht neu zu laden.'); }
    render();
  } catch (error) {
    if (!session && !demoRole) { $('editor').close(); render(); notice(error.message); }
    else editError(error.message);
  } finally {
    busy = false;
    $('edit-form').querySelectorAll('button').forEach(button => button.disabled = false);
  }
}

async function sync(manual = false) {
  if (busy) return;
  if (!session && !demoRole) {
    if (manual) {
      settings = !demoAvailable;
      render();
      (demoAvailable ? $('demo').querySelector('button') : $('login').querySelector('input'))?.focus();
    }
    return;
  }
  busy = true;
  $('sync').disabled = true;
  $('sync').classList.add('syncing');
  try { await load(); notice(manual?'Synchronisiert.':''); }
  catch (error) { notice(error.message); }
  finally { $('sync').disabled = false; $('sync').classList.remove('syncing'); busy = false; render(); }
}

function navigate(showEinstellungen) {
  if (!showEinstellungen) clearPasswordForm();
  settings = showEinstellungen;
  $('app-menu').hidden = true;
  $('menu-toggle').setAttribute('aria-expanded','false');
  render();
}

$('scheme').replaceChildren(...schemeLabels.map(name => new Option(name,name.toLowerCase())));
appearance();
$('appearance').onsubmit = event => { event.preventDefault(); saveAppearance(); };
$('theme').onclick = () => saveAppearance(true);
$('login-open').onclick = () => { navigate(true); $('login').querySelector('input').focus(); };
$('cloud-reload').onclick = () => sync(true);
$('profile-name-form').onsubmit = event => {
  event.preventDefault();
  const account = accountInfo();
  const firstName = event.currentTarget.elements.firstName.value.trim();
  if (!account.key || !firstName) return;
  try {
    localStorage.setItem('grevingbudgets.profile:' + account.key, JSON.stringify({firstName}));
    $('profile-name-status').textContent = 'Vorname gespeichert.';
    render();
  } catch { $('profile-name-status').textContent = 'Der Vorname konnte nicht gespeichert werden.'; }
};
$('menu-toggle').onclick = () => {
  $('app-menu').hidden = !$('app-menu').hidden;
  $('menu-toggle').setAttribute('aria-expanded', String(!$('app-menu').hidden));
};
$('profile').onclick = () => { navigate(false); window.scrollTo({top:0, behavior:'instant'}); };
$('settings-nav').onclick = () => navigate(true);
document.addEventListener('click', event => {
  if (!event.target.closest('#app-menu, #menu-toggle')) {
    $('app-menu').hidden = true;
    $('menu-toggle').setAttribute('aria-expanded','false');
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('app-menu').hidden) {
    $('app-menu').hidden = true;
    $('menu-toggle').setAttribute('aria-expanded','false');
    $('menu-toggle').focus();
  }
});
$('budgets-nav').onclick = () => navigate(false);
document.querySelector('.brand').onclick = event => { event.preventDefault(); navigate(false); };
$('sync').onclick = () => sync(true);
$('login').onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  const form = new FormData(event.currentTarget);
  const submit = $('login').querySelector('button');
  busy = true;
  submit.disabled = true;
  notice();
  try {
    keepSession(await request('/auth/v1/token?grant_type=password', Object.fromEntries(form)));
    $('login').reset();
  } catch (error) { notice(error.message); }
  finally { busy = false; submit.disabled = false; }
  if (session) { navigate(false); await sync(); }
};
$('password-form').onsubmit = async event => {
  event.preventDefault();
  if (busy || !session || demoRole) return;
  const form = event.currentTarget;
  const currentPassword = form.elements.currentPassword.value;
  const password = form.elements.newPassword.value;
  if (!currentPassword) { $('password-status').textContent = 'Gib dein aktuelles Passwort ein.'; return; }
  if (password.length < 8) { $('password-status').textContent = 'Das neue Passwort muss mindestens 8 Zeichen haben.'; return; }
  if (password !== form.elements.confirmPassword.value) {
    $('password-status').textContent = 'Die neuen Passwörter stimmen nicht überein.';
    return;
  }
  if (password === currentPassword) { $('password-status').textContent = 'Wähle ein anderes Passwort als bisher.'; return; }
  const nonce = form.elements.nonce.value.trim();
  busy = true;
  form.querySelectorAll('input,button').forEach(element => element.disabled = true);
  $('password-status').textContent = 'Passwort wird geändert …';
  try {
    await ensureSession();
    const user = await request('/auth/v1/user', {password, current_password:currentPassword, ...(nonce ? {nonce} : {})}, session.access_token, 'PUT');
    // Credentials never enter local storage. Supabase changes the shared Auth user.
    session.user = user;
    session.lastActive = Date.now();
    clearPasswordForm();
    try { localStorage.setItem(sessionKey, JSON.stringify(session)); } catch { /* Password is already changed. */ }
    $('password-status').textContent = 'Passwort geändert. Es gilt ab sofort für dein Konto in allen GrevingApps. Melde dich dort bei Bedarf mit dem neuen Passwort erneut an.';
  } catch (error) {
    form.elements.currentPassword.value = '';
    form.elements.newPassword.value = '';
    form.elements.confirmPassword.value = '';
    form.elements.nonce.value = '';
    if (['reauthentication_needed','reauthentication_not_valid'].includes(error.code)) {
      $('password-verification').hidden = false;
      form.elements.nonce.required = true;
    }
    $('password-status').textContent = passwordError(error);
  } finally {
    busy = false;
    form.querySelectorAll('input,button').forEach(element => element.disabled = false);
    render();
  }
};
$('password-send-code').onclick = async () => {
  if (busy || !session || demoRole) return;
  busy = true;
  $('password-send-code').disabled = true;
  try {
    await ensureSession();
    await request('/auth/v1/reauthenticate', undefined, session.access_token, 'GET');
    $('password-status').textContent = 'Bestätigungscode gesendet. Gib ihn und deine Passwörter ein und wähle „Passwort ändern“.';
  } catch (error) { $('password-status').textContent = passwordError(error); }
  finally { busy = false; $('password-send-code').disabled = false; render(); }
};
$('logout').onclick = async () => {
  if (busy) return;
  const token = session?.access_token;
  clearSession();
  notice();
  navigate(false);
  if (token) await request('/auth/v1/logout?scope=local', {}, token).catch(() => {});
};
$('demo').onclick = event => {
  const role = event.target.closest('[data-demo]')?.dataset.demo;
  if (role) { demoRole = role; navigate(false); sync(); }
};
$('dashboard').onchange = event => {
  if (event.target.id === 'child-select') { childId = event.target.value; budgetId = null; render(); }
};
$('dashboard').onclick = event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.child) { childId = button.dataset.child; budgetId = null; render(); return; }
  const {budget: selected, action, entry} = button.dataset;
  if (selected) { budgetId = selected; render(); }
  if (action === 'new-budget') openEditor('budget');
  if (action === 'edit-budget') openEditor('budget', budget());
  if (action === 'new-entry') openEditor('entry');
  if (entry) {
    const item = budget()?.entries.find(value => value.id === entry && !value.monthly);
    if (item) openEditor('entry', item);
  }
};
$('edit-form').onsubmit = event => { event.preventDefault(); save(); };
$('editor').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
$('remove').onclick = () => { if (!busy && confirm('Diese Buchung löschen?')) save(true); };
document.querySelectorAll('[data-close]').forEach(button => {
  button.onclick = () => {const target=$(button.dataset.close);if(target.close)target.close();else target.hidden=true;};
});

$('install').hidden = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('install').onclick = async () => {
  if (installPrompt) {
    const prompt = installPrompt; installPrompt = null;
    await prompt.prompt();
  } else notice('Zum Installieren öffne das Browsermenü und wähle „App installieren“ oder „Zum Home-Bildschirm hinzufügen“.');
};

function offerUpdate(candidate) {
  worker = candidate;
  $('update-open').hidden = false;
  $('update').hidden=false;
}
$('update-open').onclick = () => { if(worker){$('update').hidden=false;$('update').scrollIntoView({block:'start'});} };
$('update-now').onclick = () => {
  if (busy || !worker || (window.GrevingUX && !window.GrevingUX.confirmLeave())) return;
  updating = true;
  worker.postMessage({type:'SKIP_WAITING'});
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating) location.reload(); });
  navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'}).then(registration => {
    if (registration.waiting) offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(installing);
      });
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        registration.update().catch(() => {});
        if (!$('editor').open) sync();
      }
    });
  }).catch(() => {});
}

window.addEventListener('online', () => { if (!$('editor').open) sync(); });
if (session && Date.now() - session.lastActive > 30 * 86400_000) clearSession();
render();
sync();

const grevingInterface=window.GrevingUX?.mount({app:'budgets',name:'GrevingBudgets',version:'1.2.1',url:config.supabaseUrl,key:config.publishableKey,
 profile:'#profile',brand:'a.brand',menu:'#app-menu',toggle:'#menu-toggle',sync:'#sync',install:'#install',update:'#update-open',settings:'#settings',account:()=>!demoRole?session?.user:null,
 level:()=>settings===(preferences.startPage==='settings')?0:1,back:()=>navigate(preferences.startPage==='settings'),
 token:async()=>{await ensureSession();return session.access_token;},home:()=>{navigate(false);window.scrollTo(0,0);},state:()=>({busy,ready:Boolean(lastSync),error:lastSyncError,time:lastSync}),defaults:()=>preferences,
 applyScheme:scheme=>{preferences.scheme=scheme;document.documentElement.dataset.scheme=scheme;},offline:'Anmeldung und echte Budgetdaten benötigen Internet. Demodaten bleiben getrennt im lokalen Browser.'});
