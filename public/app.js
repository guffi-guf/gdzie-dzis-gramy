'use strict';
{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const hm = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
const DOW = ['niedziela', 'poniedziałek', 'wtorek', 'środa', 'czwartek', 'piątek', 'sobota'];
const DOWS = ['ndz', 'pon', 'wt', 'śr', 'czw', 'pt', 'sob'];
const MONG = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];
const COLORS = { plac: '#ff7a1a', pilka: '#1f5bff', siatka: '#e3a600', kosz: '#d9480f', tenis: '#0a8a8a', bieg: '#c2255c', rower: '#7048e8', spacer: '#5c677d', inne: '#8a94a6' };
const TITLES = {
  plac: 'np. Idziemy na plac, kto dołączy?', pilka: 'np. Brakuje 2 osób do piłki', siatka: 'np. Siatkówka w środę, szukamy 4 osób',
  kosz: 'np. Kosz 3 na 3', tenis: 'np. Szukam partnera do tenisa', bieg: 'np. Spokojne 5 km', rower: 'np. Rower po Żelaznym Szlaku', spacer: 'np. Spacer z wózkami', inne: 'np. Frisbee w parku'
};
const plural = (n, a, b, c) => n === 1 ? a : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? b : c;
const IC = {
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
  pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.5-7-11.5a7 7 0 0 1 14 0C19 14.5 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  nav: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 21 3l-8 18-2-8z"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6h14v-6"/></svg>',
  people: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5.5 6.5-5.5s5.5 2 6.5 5.5"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.8c1.8.8 3 2.6 3.5 5.2"/></svg>'
};
const initials = n => String(n || '?').split(/\s+/).map(w => w[0] || '').join('').slice(0, 2).toUpperCase();
const people = n => n + ' ' + plural(n, 'osoba', 'osoby', 'osób');
const TILE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTR = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

let cfg = { cats: {}, privateCats: [], center: { lat: 49.9454, lng: 18.6101 }, area: null }, me = null, events = [], hiddenForGuests = 0;
let day = 'today', cat = 'all', openId = null, tab = 'map', selId = null;
let needFit = true, map = null, layer = null, markers = {}, pickMap = null, meMarker = null;
const store = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: { 'X-GDG': '1' }, credentials: 'same-origin' };
  if (opts.body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(path, o);
  let data = null; try { data = await r.json(); } catch (e) {}
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'Coś poszło nie tak. Spróbuj ponownie.'), { status: r.status });
  return data;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2800); }

/* ---------- Filtry ---------- */
function dayKeys() { const out = [], t = new Date(); t.setHours(0, 0, 0, 0); for (let i = 0; i < 7; i++) { const d = new Date(t); d.setDate(t.getDate() + i); out.push(d); } return out; }
function renderDays() {
  const ds = dayKeys();
  const items = [['today', 'Dziś', ds[0].getDate() + ' ' + MONG[ds[0].getMonth()].slice(0, 3)], ['tomorrow', 'Jutro', DOWS[ds[1].getDay()]]]
    .concat(ds.slice(2).map(d => [ymd(d), DOWS[d.getDay()], d.getDate() + '.' + pad(d.getMonth() + 1)]))
    .concat([['all', 'Wszystko', '30 dni']]);
  $('#days').innerHTML = items.map(([k, a, b]) => `<button role="tab" data-day="${k}" aria-selected="${k === day}">${esc(a)}<small>${esc(b)}</small></button>`).join('');
}
function renderCats() {
  const list = [['all', 'Wszystko', null]].concat(Object.entries(cfg.cats).map(([k, v]) => [k, v, COLORS[k]]));
  $('#cats').innerHTML = list.map(([k, v, c]) => `<button data-cat="${k}" aria-pressed="${k === cat}">${c ? `<i class="dot" style="--c:${c}"></i>` : ''}${esc(v)}</button>`).join('');
  $('#catPick').innerHTML = Object.entries(cfg.cats).map(([k, v], i) =>
    `<label><input type="radio" name="fCat" value="${k}"${i === 0 ? ' checked' : ''}><i class="dot" style="--c:${COLORS[k]}"></i>${esc(v)}</label>`).join('');
}
function dayMatch(e) {
  if (day === 'all') return true;
  const ds = dayKeys(), key = day === 'today' ? ymd(ds[0]) : day === 'tomorrow' ? ymd(ds[1]) : day;
  const s = ymd(new Date(e.starts)), en = ymd(new Date(e.ends));
  return s === key || (s < key && en >= key);
}
const shown = () => events.filter(e => (cat === 'all' || e.cat === cat) && dayMatch(e));

/* ---------- Teksty ---------- */
function needLeft(e) { return e.need > 0 ? Math.max(e.need - (e.joins - 1), 0) : null; }
function needText(e) {
  const left = needLeft(e);
  if (left !== null) return left > 0 ? `<span class="need miss">Brakuje: ${people(left)}</span>` : `<span class="need">Komplet · ${people(e.joins)}</span>`;
  return `<span class="need">${e.cat === 'plac' ? 'Będzie: ' : 'Idzie: '}${people(e.joins)}</span>`;
}
function joinBtn(e) {
  if (e.mine) return `<button class="join on" data-open="${esc(e.id)}">Twoje</button>`;
  return `<button class="join${e.joined ? ' on' : ''}" data-join="${esc(e.id)}">${e.joined ? 'Jesteś ✓' : (e.cat === 'plac' ? 'Też będziemy' : 'Dołączam')}</button>`;
}
const metaHtml = e => `<div class="meta"><span>${IC.clock}${esc(shortWhen(e))}–${hm(new Date(e.ends))}</span><span>${IC.pin}${esc(e.place)}</span></div>`;
function dayLabel(d) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t) / 864e5);
  const base = DOW[d.getDay()] + ', ' + d.getDate() + ' ' + MONG[d.getMonth()];
  return diff === 0 ? 'Dziś · ' + base : diff === 1 ? 'Jutro · ' + base : base[0].toUpperCase() + base.slice(1);
}
function shortWhen(e) {
  const s = new Date(e.starts), t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(s.getFullYear(), s.getMonth(), s.getDate()) - t) / 864e5);
  return (diff === 0 ? '' : diff === 1 ? 'jutro ' : DOWS[s.getDay()] + ' ') + hm(s);
}
const isLive = e => e.starts <= Date.now() && e.ends > Date.now();

/* ---------- Lista ---------- */
function renderGuest() {
  const txt = !me && hiddenForGuests ? `Wpisy z placów zabaw (${hiddenForGuests}) widzą tylko zalogowani — dla bezpieczeństwa dzieci. <button data-login>Zaloguj się</button>` : '';
  $('#guestNote').hidden = !txt; $('#guestNote').innerHTML = txt;
  $('#mapNote').hidden = !txt; $('#mapNote').innerHTML = txt;
}
function renderList() {
  const list = shown();
  if (!list.length) {
    $('#list').innerHTML = `<li class="empty"><b>${day === 'today' ? 'Na dziś jeszcze nic' : 'Nic tu jeszcze nie ma'}</b>Bądź pierwszy — dotknij „+” i postaw pinezkę.</li>`;
    return;
  }
  let lastDay = '', html = '';
  for (const e of list) {
    const s = new Date(e.starts), k = ymd(s);
    if (day === 'all' && k !== lastDay) { lastDay = k; html += `<li class="dayhead">${esc(dayLabel(s))}</li>`; }
    html += `<li class="card" data-open="${esc(e.id)}">
      <div class="ic"><b>${hm(s)}</b><small>${esc(cfg.cats[e.cat] || '').split(' ')[0]}</small></div>
      <div><h3>${esc(e.title)}${isLive(e) ? '<span class="now">trwa</span>' : ''}</h3><div class="meta"><span>${IC.pin}${esc(e.place)}</span>${e.author ? `<span>${esc(e.author)}</span>` : ''}</div></div>
      <div class="side">${needText(e)}${joinBtn(e)}</div></li>`;
  }
  $('#list').innerHTML = html;
}

/* ---------- Mapa ---------- */
function pinIcon(e, selected) {
  const fill = selected ? '#D4F34A' : '#141414', dot = selected ? '#141414' : '#D4F34A';
  return L.divIcon({
    className: '', iconSize: [34, 44], iconAnchor: [17, 44],
    html: `<div class="pin${isLive(e) ? ' live' : ''}${selected ? ' sel' : ''}"><b>${esc(isLive(e) ? 'teraz' : shortWhen(e))}</b><svg viewBox="0 0 34 44" width="34" height="44"><path d="M17 1C8.2 1 1 8 1 16.7 1 28.5 17 43 17 43s16-14.5 16-26.3C33 8 25.8 1 17 1z" fill="${fill}" stroke="#fff" stroke-width="2"/><circle cx="17" cy="16.5" r="5.5" fill="${dot}"/></svg></div>`
  });
}
function initMap() {
  if (map || !window.L) return;
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([cfg.center.lat, cfg.center.lng], 13);
  L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(map);
  layer = L.layerGroup().addTo(map);
  map.on('click', () => closePeek());
}
function renderMap() {
  if (!map) return;
  layer.clearLayers(); markers = {};
  const list = shown().filter(e => e.lat != null && e.lng != null);
  // Kilka spotkań w tym samym miejscu: lekko je rozsuwamy, żeby każda pinezka była klikalna.
  const seen = {};
  for (const e of list) {
    const k = e.lat.toFixed(4) + ',' + e.lng.toFixed(4); const n = seen[k] = (seen[k] || 0) + 1;
    const ll = n === 1 ? [e.lat, e.lng] : [e.lat + 0.00012 * Math.sin(n * 2.1), e.lng + 0.00018 * Math.cos(n * 2.1)];
    const m = L.marker(ll, { icon: pinIcon(e, e.id === selId), keyboard: true, title: e.title, riseOnHover: true, zIndexOffset: e.id === selId ? 1000 : 0 });
    m.on('click', ev => { L.DomEvent.stopPropagation(ev); openPeek(e.id); });
    m.addTo(layer); markers[e.id] = m;
  }
  if (needFit && list.length) {
    needFit = false;
    map.fitBounds(L.latLngBounds(list.map(e => [e.lat, e.lng])), { padding: [70, 70], maxZoom: 15 });
  }
  if (selId && !markers[selId]) closePeek(); else if (selId) openPeek(selId, true);
}
function openPeek(id, quiet) {
  const e = events.find(x => x.id === id); if (!e) return closePeek();
  const prev = selId; selId = id;
  if (prev !== id) { if (prev && markers[prev]) { const pe = events.find(x => x.id === prev); if (pe) markers[prev].setIcon(pinIcon(pe, false)); } if (markers[id]) markers[id].setIcon(pinIcon(e, true)).setZIndexOffset(1000); }
  const p = $('#peek'); p.hidden = false;
  const left = needLeft(e);
  p.innerHTML = `${left ? `<span class="badge">Brakuje ${left}</span>` : ''}<button class="x" data-peekclose aria-label="Zamknij">×</button>
    <div class="kind">${esc(cfg.cats[e.cat] || '')}${e.author ? ' · ' + esc(e.author) : ''}</div>
    <h3>${esc(e.title)}</h3>${metaHtml(e)}
    <div class="peekacts"><button class="more" data-open="${esc(e.id)}">Szczegóły</button>${joinBtn(e)}</div>`;
  if (!quiet && map && e.lat != null) { const pt = map.latLngToContainerPoint([e.lat, e.lng]); const h = map.getSize().y; if (pt.y > h - 200 || pt.y < 60) map.panTo([e.lat, e.lng], { animate: true }); }
}
function closePeek() {
  if (selId && markers[selId]) { const e = events.find(x => x.id === selId); if (e) markers[selId].setIcon(pinIcon(e, false)).setZIndexOffset(0); }
  selId = null; $('#peek').hidden = true;
}
function locate(target, done) {
  if (!navigator.geolocation) return toast('Ten telefon nie udostępnia lokalizacji.');
  toast('Szukam Twojej lokalizacji…');
  navigator.geolocation.getCurrentPosition(pos => {
    const ll = [pos.coords.latitude, pos.coords.longitude];
    const a = cfg.area;
    if (a && (ll[0] < a.s || ll[0] > a.n || ll[1] < a.w || ll[1] > a.e)) { toast('Jesteś poza Jastrzębiem-Zdrojem'); return; }
    target.setView(ll, 16); done && done(ll); $('#toast').hidden = true;
  }, () => toast('Nie mam dostępu do lokalizacji. Włącz ją w ustawieniach telefonu.'), { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}

function renderAll() { renderGuest(); renderList(); renderMap(); }
async function loadEvents() {
  try { const r = await api('/api/events'); events = r.events; hiddenForGuests = r.hiddenForGuests; renderAll(); }
  catch (e) { if (!events.length) $('#list').innerHTML = `<li class="empty"><b>Nie udało się wczytać</b>${esc(e.message)}</li>`; }
}

/* ---------- Zakładki ---------- */
function setTab(t) {
  tab = t;
  $('#view-map').hidden = t !== 'map'; $('#view-list').hidden = t !== 'list';
  $$('.dock a').forEach(a => { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (t === 'map') { initMap(); setTimeout(() => map && map.invalidateSize(), 0); renderMap(); }
}

/* ---------- Konto ---------- */
function renderAccount() {
  $('#account').innerHTML = me
    ? `<button id="meBtn" aria-haspopup="true"><span class="av">${esc(initials(me.name))}</span><span><b>${esc(me.name)}</b><small>Jastrzębie-Zdrój</small></span></button>`
    : `<button id="loginBtn"><span class="av grey">?</span><span><b>Zaloguj się</b><small>żeby ogłaszać i dołączać</small></span></button>`;
}
async function loadMe() { try { me = await api('/api/me'); } catch (e) { me = null; } renderAccount(); }
let gsiLoaded = false, pendingAction = null;
function openLogin(reason) {
  $('#loginErr').textContent = reason || '';
  openSheet('#loginScrim');
  if (cfg.devLogin) $('#devForm').hidden = false;
  if (!cfg.googleClientId) { if (!cfg.devLogin) $('#loginErr').textContent = 'Logowanie Google nie jest jeszcze skonfigurowane.'; return; }
  const draw = () => {
    window.google.accounts.id.initialize({ client_id: cfg.googleClientId, callback: onGoogle, ux_mode: 'popup', context: 'signin' });
    window.google.accounts.id.renderButton($('#gbtn'), { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'pl', width: Math.min(320, $('#gbtn').clientWidth || 300) });
  };
  if (gsiLoaded && window.google) return draw();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => { gsiLoaded = true; draw(); };
  s.onerror = () => { $('#loginErr').textContent = 'Nie udało się wczytać logowania Google. Sprawdź połączenie.'; };
  document.head.appendChild(s);
}
async function afterLogin() {
  needFit = true;
  await loadMe(); closeSheets(); toast('Cześć, ' + (me ? me.name : '') + '!');
  await loadEvents();
  if (pendingAction) { const a = pendingAction; pendingAction = null; a(); }
}
async function onGoogle(resp) {
  try { await api('/api/auth/google', { method: 'POST', body: { credential: resp.credential } }); await afterLogin(); }
  catch (e) { $('#loginErr').textContent = e.message; }
}
$('#devForm').addEventListener('submit', async e => {
  e.preventDefault();
  try { await api('/api/auth/dev', { method: 'POST', body: { name: $('#devName').value } }); await afterLogin(); }
  catch (err) { $('#loginErr').textContent = err.message; }
});
function requireLogin(reason, action) { if (me) return true; pendingAction = action || null; openLogin(reason); return false; }

function accountMenu() {
  closeMenu();
  const m = document.createElement('div'); m.className = 'menu'; m.id = 'menu';
  m.innerHTML = `<button data-m="logout">Wyloguj się</button><button data-m="zasady">Zasady i prywatność</button><button data-m="delete" style="color:var(--red)">Usuń moje konto</button>`;
  document.body.appendChild(m);
  setTimeout(() => addEventListener('click', closeMenuOutside), 0);
}
function closeMenu() { const m = $('#menu'); if (m) m.remove(); removeEventListener('click', closeMenuOutside); }
function closeMenuOutside(e) { if (!e.target.closest('#menu')) closeMenu(); }

/* ---------- Arkusze ---------- */
let lastFocus = null;
function openSheet(sel) {
  lastFocus = document.activeElement; $$('.scrim').forEach(s => s.hidden = true); $(sel).hidden = false;
  setTimeout(() => { const f = $(sel).querySelector('h2'); if (f) { f.tabIndex = -1; f.focus({ preventScroll: true }); } }, 30);
}
function closeSheets() {
  const wasHello = !$('#helloScrim').hidden;
  $$('.scrim').forEach(s => s.hidden = true);
  if (wasHello) store.set('gdg_hello', '1');
  if (openId) { openId = null; if (/^#e\//.test(location.hash)) history.replaceState(null, '', location.pathname + '#' + (tab === 'list' ? 'lista' : 'mapa')); }
  if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
}
$$('.scrim').forEach(s => s.addEventListener('click', e => { if (e.target === s || e.target.closest('[data-close]')) closeSheets(); }));
addEventListener('keydown', e => { if (e.key === 'Escape') { closeMenu(); if ($$('.scrim').some(s => !s.hidden)) closeSheets(); else closePeek(); } });

/* ---------- Nowe spotkanie ---------- */
function syncCat() {
  const c = (document.querySelector('input[name=fCat]:checked') || {}).value;
  $('#kidNote').hidden = c !== 'plac';
  $('#fTitle').placeholder = TITLES[c] || '';
  $('#needLbl').textContent = c === 'plac' ? 'Ilu rodzin szukasz' : 'Ilu osób szukasz';
}
async function openNew() {
  if (!requireLogin('Zaloguj się, żeby ogłosić granie.', openNew)) return;
  const d = new Date(); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  $('#fDate').value = ymd(d); $('#fTime').value = hm(d); $('#fDate').min = ymd(new Date());
  if (cat !== 'all') { const r = document.querySelector(`input[name=fCat][value=${cat}]`); if (r) r.checked = true; }
  syncCat(); $('#newErr').textContent = '';
  openSheet('#newScrim');
  setTimeout(() => {
    const start = map ? map.getCenter() : L.latLng(cfg.center.lat, cfg.center.lng), z = map ? Math.max(map.getZoom(), 15) : 14;
    if (!pickMap) {
      pickMap = L.map('pickMap', { zoomControl: false, attributionControl: true }).setView(start, z);
      L.tileLayer(TILE, { maxZoom: 19, attribution: ATTR }).addTo(pickMap);
      if (cfg.area) pickMap.setMaxBounds([[cfg.area.s, cfg.area.w], [cfg.area.n, cfg.area.e]]);
    } else { pickMap.invalidateSize(); pickMap.setView(start, z); }
  }, 60);
  try { const pl = await api('/api/places'); $('#places').innerHTML = pl.map(p => `<option value="${esc(p)}">`).join(''); } catch (e) {}
}
$('#newBtn').addEventListener('click', openNew);
$('#pickLocate').addEventListener('click', () => pickMap && locate(pickMap));
$('#catPick').addEventListener('change', syncCat);
$('#newForm').addEventListener('submit', async e => {
  e.preventDefault();
  const c = pickMap.getCenter();
  const body = {
    cat: (document.querySelector('input[name=fCat]:checked') || {}).value, title: $('#fTitle').value, place: $('#fPlace').value,
    lat: c.lat, lng: c.lng, date: $('#fDate').value, time: $('#fTime').value, duration: $('#fDur').value, need: $('#fNeed').value, descr: $('#fDescr').value
  };
  const btn = $('#newSubmit'); btn.disabled = true; $('#newErr').textContent = '';
  try {
    const r = await api('/api/events', { method: 'POST', body });
    $('#newForm').reset(); toast('Jest na mapie! Daj znać znajomym.');
    await loadEvents();
    const ev = events.find(x => x.id === r.id);
    if (ev) {
      const k = ymd(new Date(ev.starts)), ds = dayKeys();
      day = k === ymd(ds[0]) ? 'today' : k === ymd(ds[1]) ? 'tomorrow' : (ds.some(d => ymd(d) === k) ? k : 'all');
      if (cat !== 'all' && cat !== ev.cat) cat = 'all';
      renderDays(); renderCats(); renderAll();
      closeSheets(); setTab('map'); location.hash = '#mapa';
      if (map) map.setView([ev.lat, ev.lng], Math.max(map.getZoom(), 15));
      openPeek(ev.id, true);
    }
  } catch (err) { $('#newErr').textContent = err.message; if (err.status === 401) { me = null; renderAccount(); } }
  btn.disabled = false;
});

/* ---------- Szczegóły ---------- */
let mini = null;
async function openDetail(id, quiet) {
  openId = id;
  if (location.hash !== '#e/' + id) history.replaceState(null, '', '#e/' + id);
  if (!quiet) { $('#detail').innerHTML = '<p>Ładowanie…</p>'; openSheet('#detailScrim'); }
  let e;
  try { e = await api('/api/events/' + encodeURIComponent(id)); }
  catch (err) {
    if (err.status === 401 && !me) { closeSheets(); pendingAction = () => openDetail(id); openLogin(err.message); return; }
    $('#detail').innerHTML = `<h2 id="dTitle">Ups</h2><p>${esc(err.message)}</p>`; return;
  }
  if (openId !== id) return;
  const s = new Date(e.starts), en = new Date(e.ends);
  const focused = document.activeElement && document.activeElement.id === 'sayInput';
  const draft = $('#sayInput') ? $('#sayInput').value : '';
  const nav = e.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${e.lat},${e.lng}` : 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(e.place + ', Jastrzębie-Zdrój');
  const left = needLeft(e);
  $('#detail').innerHTML = `
    <p class="kicker">${esc(cfg.cats[e.cat] || '')} · ${esc(dayLabel(s).split(' · ')[0])}</p>
    <h2 id="dTitle">${esc(e.title)}</h2>
    ${e.author ? `<div class="tile org"><span class="av grey">${esc(initials(e.author))}</span><span><b>${esc(e.author)}</b><small>Organizator</small></span></div>` : ''}
    <div class="tile stats"><div><small>GODZINA</small><b>${hm(s)}</b></div><i></i><div><small>KONIEC</small><b>${hm(en)}</b></div><i></i><div><small>${left !== null ? 'BRAKUJE' : 'IDZIE'}</small><b>${left !== null ? left : e.joins}</b></div></div>
    ${e.people ? `<div class="tile"><div class="org">${IC.people}<b>${people(e.people.length)} już ${plural(e.people.length, 'jest', 'są', 'jest')}</b></div><div class="people">${e.people.map(p => `<span>${esc(p)}</span>`).join('')}</div></div>` : ''}
    <div class="place">${IC.pin}${esc(e.place)} · ${esc(dayLabel(s))}</div>
    ${e.lat != null ? '<div class="minimap" id="mini"></div>' : ''}
    ${e.descr ? `<div class="tile descr">${esc(e.descr)}</div>` : ''}
    <div class="acts">${e.mine ? '<button class="join on" disabled>Twoje spotkanie</button>' : `<button class="join${e.joined ? ' on' : ''}" data-join="${esc(e.id)}">${e.joined ? 'Jesteś zapisany(a) · wypisz' : (e.cat === 'plac' ? 'Też będziemy' : 'Dołączam')}</button>`}
      <a class="round" href="${nav}" target="_blank" rel="noopener" aria-label="Prowadź do miejsca">${IC.nav}</a>
      <button class="round" data-share="${esc(e.id)}" aria-label="Udostępnij">${IC.share}</button></div>
    <h4>Rozmowa</h4>
    ${me ? `<ul class="chat" id="chat">${(e.commentList || []).map(c => `<li class="${c.mine ? 'mine' : ''}"><small><span>${esc(c.name)} · ${hm(new Date(c.created))}</span>${c.mine || e.canDelete ? `<button data-delc="${c.id}">usuń</button>` : ''}</small><p>${esc(c.text)}</p></li>`).join('') || '<li class="empty">Napisz np. „Będę 10 min później”.</li>'}</ul>
      <form class="say" id="sayForm"><input id="sayInput" maxlength="300" placeholder="Napisz wiadomość…" aria-label="Wiadomość" enterkeyhint="send"><button>Wyślij</button></form>`
      : `<p class="fine">Zaloguj się, żeby zobaczyć, kto będzie, i napisać do grupy.</p><button class="ghost" data-login>Zaloguj się</button>`}
    <div class="small-links">
      ${e.canDelete ? `<button class="danger" data-del="${esc(e.id)}">Usuń spotkanie</button>` : ''}
      ${me && !e.mine ? `<button class="danger" data-report="${esc(e.id)}">Zgłoś nadużycie</button>` : ''}
    </div>`;
  if ($('#sayInput')) { $('#sayInput').value = draft; if (focused) $('#sayInput').focus(); }
  if (e.lat != null) {
    if (mini) { mini.remove(); mini = null; }
    setTimeout(() => {
      if (!$('#mini')) return;
      mini = L.map('mini', { zoomControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, boxZoom: false, keyboard: false, attributionControl: false }).setView([e.lat, e.lng], 16);
      mini.getContainer().style.filter = 'none';
      L.tileLayer(TILE, { maxZoom: 19 }).addTo(mini);
      L.marker([e.lat, e.lng], { icon: pinIcon(e, false), interactive: false }).addTo(mini);
    }, 50);
  }
}

async function toggleJoin(id) {
  if (!requireLogin('Zaloguj się, żeby dołączyć.', () => toggleJoin(id))) return;
  const e = events.find(x => x.id === id);
  const joined = e ? e.joined : !!document.querySelector(`#detail [data-join="${id}"].on`);
  try {
    await api('/api/events/' + encodeURIComponent(id) + '/join', { method: joined ? 'DELETE' : 'POST' });
    toast(joined ? 'Wypisano' : 'Super, jesteś zapisany(a)!');
    await loadEvents(); if (openId === id) openDetail(id, true);
  } catch (err) { toast(err.message); }
}

document.addEventListener('click', async ev => {
  const t = ev.target;
  const mb = t.closest('[data-m]');
  if (mb) {
    const a = mb.dataset.m;
    if (a === 'logout') { closeMenu(); await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); me = null; renderAccount(); loadEvents(); toast('Wylogowano'); }
    if (a === 'zasady') location.href = '/zasady';
    if (a === 'delete') {
      if (mb.dataset.armed !== '1') { mb.dataset.armed = '1'; mb.textContent = 'Na pewno? Usunie też Twoje spotkania'; return; }
      closeMenu();
      try { await api('/api/me', { method: 'DELETE' }); me = null; renderAccount(); loadEvents(); toast('Konto usunięte'); } catch (err) { toast(err.message); }
    }
    return;
  }
  const j = t.closest('[data-join]'); if (j) { ev.stopPropagation(); return toggleJoin(j.dataset.join); }
  if (t.closest('[data-peekclose]')) return closePeek();
  const o = t.closest('[data-open]'); if (o) return openDetail(o.dataset.open);
  const d = t.closest('[data-day]'); if (d) { day = d.dataset.day; needFit = true; renderDays(); renderAll(); return; }
  const c = t.closest('[data-cat]'); if (c) { cat = c.dataset.cat; needFit = true; renderCats(); renderAll(); return; }
  if (t.closest('#loginBtn') || t.closest('[data-login]')) { if (openId && t.closest('#detail')) { const id = openId; pendingAction = () => openDetail(id); } return openLogin(); }
  if (t.closest('#meTab')) { ev.stopPropagation(); if (!me) return openLogin(); return $('#menu') ? closeMenu() : accountMenu(); }
  if (t.closest('#meBtn')) { ev.stopPropagation(); return $('#menu') ? closeMenu() : accountMenu(); }
  if (t.closest('#locateBtn')) {
    return map && locate(map, ll => {
      if (meMarker) meMarker.setLatLng(ll); else meMarker = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1f5bff', fillOpacity: 1 }).addTo(map);
    });
  }
  const sh = t.closest('[data-share]');
  if (sh) {
    const e = events.find(x => x.id === sh.dataset.share);
    const url = location.origin + '/#e/' + sh.dataset.share;
    const text = e ? `${e.title} — ${dayLabel(new Date(e.starts))}, ${hm(new Date(e.starts))}, ${e.place}` : 'Gdzie dziś gramy?';
    if (navigator.share) { try { await navigator.share({ title: 'Gdzie dziś gramy?', text, url }); } catch (er) {} }
    else { try { await navigator.clipboard.writeText(text + '\n' + url); toast('Skopiowano link'); } catch (er) { toast(url); } }
    return;
  }
  const del = t.closest('[data-del]');
  if (del) {
    if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Na pewno usunąć?'; return; }
    try { await api('/api/events/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' }); closeSheets(); closePeek(); toast('Usunięto spotkanie'); loadEvents(); } catch (err) { toast(err.message); }
    return;
  }
  const rep = t.closest('[data-report]');
  if (rep) {
    if (rep.dataset.armed !== '1') { rep.dataset.armed = '1'; rep.textContent = 'Zgłosić? Dotknij ponownie'; return; }
    try { const r = await api('/api/events/' + encodeURIComponent(rep.dataset.report) + '/report', { method: 'POST', body: { reason: '' } }); toast(r.hidden ? 'Dziękujemy — wpis został ukryty' : 'Dziękujemy za zgłoszenie'); rep.remove(); if (r.hidden) { closeSheets(); closePeek(); loadEvents(); } } catch (err) { toast(err.message); }
    return;
  }
  const dc = t.closest('[data-delc]');
  if (dc) { try { await api('/api/comments/' + dc.dataset.delc, { method: 'DELETE' }); openDetail(openId, true); } catch (err) { toast(err.message); } }
});
document.addEventListener('submit', async ev => {
  if (ev.target.id !== 'sayForm') return;
  ev.preventDefault();
  const inp = $('#sayInput'), text = inp.value.trim(); if (!text) return;
  try { await api('/api/events/' + encodeURIComponent(openId) + '/comments', { method: 'POST', body: { text } }); inp.value = ''; await openDetail(openId, true); loadEvents(); }
  catch (err) { toast(err.message); }
});

function route() {
  const h = location.hash;
  const m = /^#e\/([\w-]+)$/.exec(h);
  if (m) { if (m[1] !== openId) openDetail(m[1]); return; }
  setTab(h === '#lista' ? 'list' : 'map');
}
addEventListener('hashchange', route);

/* ---------- Start ---------- */
(async () => {
  renderDays();
  try { cfg = Object.assign(cfg, await api('/api/config')); } catch (e) {}
  renderCats();
  setTab(location.hash === '#lista' ? 'list' : 'map');
  await loadMe();
  await loadEvents();
  route();
  if (!store.get('gdg_hello') && !/^#e\//.test(location.hash)) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    $('#installTip').textContent = standalone ? '' : ios ? 'Wskazówka: w Safari dotknij „Udostępnij” → „Do ekranu początkowego”, a aplikacja będzie jak każda inna na telefonie.' : 'Wskazówka: w menu przeglądarki wybierz „Zainstaluj aplikację” lub „Dodaj do ekranu głównego”.';
    openSheet('#helloScrim');
  }
  setInterval(() => { if (document.hidden) return; loadEvents(); if (openId && !$('#detailScrim').hidden) openDetail(openId, true); }, 30000);
  addEventListener('visibilitychange', () => { if (!document.hidden) loadEvents(); });
  let lastDate = ymd(new Date());
  setInterval(() => { const d = ymd(new Date()); if (d !== lastDate) { lastDate = d; renderDays(); renderAll(); } }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
})();
}
