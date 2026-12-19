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
const people = n => n + ' ' + plural(n, 'osoba', 'osoby', 'osób');

let cfg = { cats: {}, privateCats: [] }, me = null, events = [], hiddenForGuests = 0;
let day = 'today', cat = 'all', openId = null;

async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: { 'X-GDG': '1' }, credentials: 'same-origin' };
  if (opts.body) { o.headers['Content-Type'] = 'application/json'; o.body = JSON.stringify(opts.body); }
  const r = await fetch(path, o);
  let data = null; try { data = await r.json(); } catch (e) {}
  if (!r.ok) throw Object.assign(new Error((data && data.error) || 'Coś poszło nie tak. Spróbuj ponownie.'), { status: r.status });
  return data;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 2800); }

/* ---------- Dni i kategorie ---------- */
function dayKeys() {
  const out = [], t = new Date(); t.setHours(0, 0, 0, 0);
  for (let i = 0; i < 7; i++) { const d = new Date(t); d.setDate(t.getDate() + i); out.push(d); }
  return out;
}
function renderDays() {
  const ds = dayKeys();
  const items = [['today', 'Dziś', ds[0].getDate() + ' ' + MONG[ds[0].getMonth()].slice(0, 3)], ['tomorrow', 'Jutro', DOWS[ds[1].getDay()]]]
    .concat(ds.slice(2).map(d => [ymd(d), DOWS[d.getDay()], d.getDate() + '.' + pad(d.getMonth() + 1)]))
    .concat([['all', 'Wszystko', 'do 30 dni']]);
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
  const ds = dayKeys(), s = new Date(e.starts), en = new Date(e.ends);
  const key = day === 'today' ? ymd(ds[0]) : day === 'tomorrow' ? ymd(ds[1]) : day;
  return ymd(s) === key || (ymd(s) < key && ymd(en) >= key);
}

/* ---------- Lista ---------- */
function needText(e) {
  if (e.need > 0) {
    const left = Math.max(e.need - (e.joins - 1), 0);
    return left > 0 ? `<span class="need miss">Brakuje: ${people(left)}</span>` : `<span class="need">Komplet · ${people(e.joins)}</span>`;
  }
  return `<span class="need">${e.cat === 'plac' ? 'Będzie: ' : 'Idzie: '}${people(e.joins)}</span>`;
}
function joinBtn(e) {
  if (e.mine) return `<button class="join on" data-open="${esc(e.id)}">Twoje</button>`;
  return `<button class="join${e.joined ? ' on' : ''}" data-join="${esc(e.id)}">${e.joined ? 'Jesteś ✓' : (e.cat === 'plac' ? 'Też będziemy' : 'Dołączam')}</button>`;
}
function renderList() {
  const shown = events.filter(e => (cat === 'all' || e.cat === cat) && dayMatch(e));
  const guest = $('#guestNote');
  guest.hidden = !!me || !hiddenForGuests;
  if (!me && hiddenForGuests) guest.innerHTML = `Wpisy z placów zabaw (${hiddenForGuests}) widzą tylko zalogowani — dla bezpieczeństwa dzieci. <button id="guestLogin">Zaloguj się</button>`;
  if (!shown.length) {
    $('#list').innerHTML = `<li class="empty"><b>${day === 'today' ? 'Na dziś jeszcze nic' : 'Nic tu jeszcze nie ma'}</b>Bądź pierwszy — ogłoś, gdzie grasz, a inni dołączą.</li>`;
    return;
  }
  let lastDay = '', html = '', nowTs = Date.now();
  for (const e of shown) {
    const s = new Date(e.starts), k = ymd(s);
    if (day === 'all' && k !== lastDay) { lastDay = k; html += `<li class="dayhead">${esc(dayLabel(s))}</li>`; }
    const live = e.starts <= nowTs && e.ends > nowTs;
    html += `<li class="card" data-open="${esc(e.id)}" style="--c:${COLORS[e.cat] || '#888'}">
      <div class="time">${hm(s)}<small>do ${hm(new Date(e.ends))}</small>${live ? '<span class="now">trwa</span>' : ''}</div>
      <div><span class="tag"><i class="dot"></i>${esc(cfg.cats[e.cat] || '')}</span>
        <h3>${esc(e.title)}</h3><div class="where">${esc(e.place)}${e.author ? ' · ' + esc(e.author) : ''}</div>
        <div class="row">${needText(e)}${joinBtn(e)}</div></div></li>`;
  }
  $('#list').innerHTML = html;
}
function dayLabel(d) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - t) / 864e5);
  const base = DOW[d.getDay()] + ', ' + d.getDate() + ' ' + MONG[d.getMonth()];
  return diff === 0 ? 'Dziś · ' + base : diff === 1 ? 'Jutro · ' + base : base[0].toUpperCase() + base.slice(1);
}

async function loadEvents() {
  try {
    const r = await api('/api/events');
    events = r.events; hiddenForGuests = r.hiddenForGuests; renderList();
  } catch (e) { if (!events.length) $('#list').innerHTML = `<li class="empty"><b>Nie udało się wczytać</b>${esc(e.message)}</li>`; }
}

/* ---------- Konto ---------- */
function renderAccount() {
  $('#account').innerHTML = me
    ? `<button class="pill light" id="meBtn" aria-haspopup="true">${esc(me.name)}</button>`
    : `<button class="pill light" id="loginBtn">Zaloguj się</button>`;
}
async function loadMe() { try { me = await api('/api/me'); } catch (e) { me = null; } renderAccount(); }

let gsiLoaded = false;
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
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
  s.onload = () => { gsiLoaded = true; draw(); };
  s.onerror = () => { $('#loginErr').textContent = 'Nie udało się wczytać logowania Google. Sprawdź połączenie.'; };
  document.head.appendChild(s);
}
async function afterLogin() {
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
let pendingAction = null;
function requireLogin(reason, action) { if (me) return true; pendingAction = action || null; openLogin(reason); return false; }

function accountMenu() {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu'; m.id = 'menu';
  m.innerHTML = `<button data-m="logout">Wyloguj się</button><button data-m="zasady">Zasady i prywatność</button><button data-m="delete" style="color:var(--red)">Usuń moje konto</button>`;
  document.body.appendChild(m);
  setTimeout(() => addEventListener('click', closeMenuOutside), 0);
}
function closeMenu() { const m = $('#menu'); if (m) m.remove(); removeEventListener('click', closeMenuOutside); }
function closeMenuOutside(e) { if (!e.target.closest('#menu')) closeMenu(); }
document.addEventListener('click', async e => {
  const mb = e.target.closest('[data-m]'); if (!mb) return;
  const a = mb.dataset.m;
  if (a === 'logout') { closeMenu(); await api('/api/auth/logout', { method: 'POST' }).catch(() => {}); me = null; renderAccount(); loadEvents(); toast('Wylogowano'); }
  if (a === 'zasady') location.href = '/zasady';
  if (a === 'delete') {
    if (mb.dataset.armed !== '1') { mb.dataset.armed = '1'; mb.textContent = 'Na pewno? Usunie też Twoje spotkania'; return; }
    closeMenu();
    try { await api('/api/me', { method: 'DELETE' }); me = null; renderAccount(); loadEvents(); toast('Konto usunięte'); } catch (err) { toast(err.message); }
  }
});

/* ---------- Arkusze ---------- */
let lastFocus = null;
function openSheet(sel) { lastFocus = document.activeElement; $$('.scrim').forEach(s => s.hidden = true); $(sel).hidden = false; document.body.style.overflow = 'hidden'; setTimeout(() => { const f = $(sel).querySelector('h2,[autofocus]'); if (f) { f.tabIndex = -1; f.focus(); } }, 30); }
function closeSheets() {
  $$('.scrim').forEach(s => s.hidden = true); document.body.style.overflow = '';
  if (openId) { openId = null; if (location.hash) history.replaceState(null, '', location.pathname); }
  if (lastFocus && lastFocus.focus) lastFocus.focus();
}
$$('.scrim').forEach(s => s.addEventListener('click', e => { if (e.target === s || e.target.closest('[data-close]')) closeSheets(); }));
addEventListener('keydown', e => { if (e.key === 'Escape') { closeMenu(); if ($$('.scrim').some(s => !s.hidden)) closeSheets(); } });

/* ---------- Nowe spotkanie ---------- */
function syncCat() {
  const c = (document.querySelector('input[name=fCat]:checked') || {}).value;
  $('#kidNote').hidden = c !== 'plac';
  $('#fTitle').placeholder = TITLES[c] || '';
  $('#needWrap').querySelector('label').textContent = c === 'plac' ? 'Ilu rodzin szukasz' : 'Ilu osób szukasz';
}
async function openNew() {
  if (!requireLogin('Zaloguj się, żeby ogłosić granie.', openNew)) return;
  const d = new Date(); d.setMinutes(d.getMinutes() < 30 ? 30 : 60, 0, 0);
  $('#fDate').value = ymd(d); $('#fTime').value = hm(d);
  $('#fDate').min = ymd(new Date());
  if (cat !== 'all') { const r = document.querySelector(`input[name=fCat][value=${cat}]`); if (r) r.checked = true; }
  syncCat(); $('#newErr').textContent = '';
  openSheet('#newScrim');
  try { const pl = await api('/api/places'); $('#places').innerHTML = pl.map(p => `<option value="${esc(p)}">`).join(''); } catch (e) {}
}
$('#newBtn').addEventListener('click', openNew);
$('#catPick').addEventListener('change', syncCat);
$('#newForm').addEventListener('submit', async e => {
  e.preventDefault();
  const body = {
    cat: (document.querySelector('input[name=fCat]:checked') || {}).value, title: $('#fTitle').value, place: $('#fPlace').value,
    date: $('#fDate').value, time: $('#fTime').value, duration: $('#fDur').value, need: $('#fNeed').value, descr: $('#fDescr').value
  };
  const btn = $('#newSubmit'); btn.disabled = true; $('#newErr').textContent = '';
  try {
    const r = await api('/api/events', { method: 'POST', body });
    $('#newForm').reset(); toast('Opublikowane! Daj znać znajomym.');
    await loadEvents();
    const ev = events.find(x => x.id === r.id);
    if (ev) { const k = ymd(new Date(ev.starts)), ds = dayKeys(); day = k === ymd(ds[0]) ? 'today' : k === ymd(ds[1]) ? 'tomorrow' : (ds.some(d => ymd(d) === k) ? k : 'all'); renderDays(); renderList(); }
    openDetail(r.id);
  } catch (err) { $('#newErr').textContent = err.message; if (err.status === 401) { me = null; renderAccount(); } }
  btn.disabled = false;
});

/* ---------- Szczegóły ---------- */
function mapsUrl(place) { return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place + ', Jastrzębie-Zdrój'); }
async function openDetail(id, quiet) {
  openId = id;
  if (location.hash !== '#e/' + id) history.replaceState(null, '', '#e/' + id);
  if (!quiet) { $('#detail').innerHTML = '<p>Ładowanie…</p>'; openSheet('#detailScrim'); }
  let e;
  try { e = await api('/api/events/' + encodeURIComponent(id)); }
  catch (err) {
    if (err.status === 401 && !me) { closeSheets(); openLogin(err.message); pendingAction = () => openDetail(id); return; }
    $('#detail').innerHTML = `<h2 id="dTitle">Ups</h2><p>${esc(err.message)}</p>`; return;
  }
  if (openId !== id) return;
  const s = new Date(e.starts), en = new Date(e.ends);
  const chatOpen = $('#sayInput') && document.activeElement === $('#sayInput');
  const draft = $('#sayInput') ? $('#sayInput').value : '';
  $('#detail').innerHTML = `
    <span class="tag" style="--c:${COLORS[e.cat]}"><i class="dot"></i>${esc(cfg.cats[e.cat] || '')}</span>
    <h2 id="dTitle">${esc(e.title)}</h2>
    <div class="dmeta">
      <div><b>Kiedy</b><span>${esc(dayLabel(s))}, ${hm(s)}–${hm(en)}</span></div>
      <div><b>Gdzie</b><span>${esc(e.place)} · <a href="${mapsUrl(e.place)}" target="_blank" rel="noopener">mapa</a></span></div>
      ${e.author ? `<div><b>Ogłasza</b><span>${esc(e.author)}</span></div>` : ''}
      <div><b>Skład</b><span>${needText(e)}</span></div>
    </div>
    ${e.descr ? `<div class="descr">${esc(e.descr)}</div>` : ''}
    <div class="acts">${e.mine ? '' : `<button class="join${e.joined ? ' on' : ''}" data-join="${esc(e.id)}">${e.joined ? 'Jesteś zapisany(a) · wypisz się' : (e.cat === 'plac' ? 'Też będziemy' : 'Dołączam')}</button>`}
      <button class="ghost" data-share="${esc(e.id)}">Udostępnij</button></div>
    ${e.people ? `<h4>Kto będzie</h4><div class="people">${e.people.map(p => `<span>${esc(p)}</span>`).join('')}</div>` : ''}
    <h4>Rozmowa</h4>
    ${me ? `<ul class="chat" id="chat">${(e.commentList || []).map(c => `<li class="${c.mine ? 'mine' : ''}"><small><span>${esc(c.name)} · ${hm(new Date(c.created))}</span>${c.mine || e.canDelete ? `<button data-delc="${c.id}">usuń</button>` : ''}</small><p>${esc(c.text)}</p></li>`).join('') || '<li class="empty" style="padding:8px">Napisz np. „Będę 10 min później”.</li>'}</ul>
      <form class="say" id="sayForm"><input id="sayInput" maxlength="300" placeholder="Napisz wiadomość…" aria-label="Wiadomość"><button>Wyślij</button></form>`
      : `<p class="fine">Zaloguj się, żeby zobaczyć, kto będzie, i napisać do grupy. <button class="ghost" id="dLogin">Zaloguj się</button></p>`}
    <div class="small-links">
      ${e.canDelete ? `<button class="danger" data-del="${esc(e.id)}">Usuń spotkanie</button>` : ''}
      ${me && !e.mine ? `<button class="danger" data-report="${esc(e.id)}">Zgłoś nadużycie</button>` : ''}
    </div>`;
  if ($('#sayInput')) { $('#sayInput').value = draft; if (chatOpen) $('#sayInput').focus(); }
  const chat = $('#chat'); if (chat && !quiet) chat.lastElementChild && chat.lastElementChild.scrollIntoView({ block: 'nearest' });
}

async function toggleJoin(id) {
  const e = events.find(x => x.id === id);
  if (!requireLogin('Zaloguj się, żeby dołączyć.', () => toggleJoin(id))) return;
  const joined = e ? e.joined : !!document.querySelector(`#detail [data-join="${id}"].on`);
  try {
    await api('/api/events/' + encodeURIComponent(id) + '/join', { method: joined ? 'DELETE' : 'POST' });
    toast(joined ? 'Wypisano' : 'Super, jesteś zapisany(a)!');
    await loadEvents(); if (openId === id) openDetail(id, true);
  } catch (err) { toast(err.message); }
}

document.addEventListener('click', async ev => {
  const t = ev.target;
  const j = t.closest('[data-join]'); if (j) { ev.stopPropagation(); return toggleJoin(j.dataset.join); }
  const o = t.closest('[data-open]'); if (o) return openDetail(o.dataset.open);
  const d = t.closest('[data-day]'); if (d) { day = d.dataset.day; renderDays(); renderList(); return; }
  const c = t.closest('[data-cat]'); if (c) { cat = c.dataset.cat; renderCats(); renderList(); return; }
  if (t.closest('#loginBtn') || t.closest('#guestLogin') || t.closest('#dLogin')) { if (t.closest('#dLogin')) { const id = openId; pendingAction = () => openDetail(id); } return openLogin(); }
  if (t.closest('#meBtn')) { ev.stopPropagation(); return $('#menu') ? closeMenu() : accountMenu(); }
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
    try { await api('/api/events/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' }); closeSheets(); toast('Usunięto spotkanie'); loadEvents(); } catch (err) { toast(err.message); }
    return;
  }
  const rep = t.closest('[data-report]');
  if (rep) {
    if (rep.dataset.armed !== '1') { rep.dataset.armed = '1'; rep.textContent = 'Zgłosić? Dotknij ponownie'; return; }
    try { const r = await api('/api/events/' + encodeURIComponent(rep.dataset.report) + '/report', { method: 'POST', body: { reason: '' } }); toast(r.hidden ? 'Dziękujemy — wpis został ukryty' : 'Dziękujemy za zgłoszenie'); rep.remove(); if (r.hidden) { closeSheets(); loadEvents(); } } catch (err) { toast(err.message); }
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

function route() { const m = /^#e\/([\w-]+)$/.exec(location.hash); if (m && m[1] !== openId) openDetail(m[1]); }
addEventListener('hashchange', route);

/* ---------- Start ---------- */
(async () => {
  renderDays();
  try { cfg = await api('/api/config'); } catch (e) {}
  renderCats();
  await loadMe();
  await loadEvents();
  route();
  setInterval(() => { if (document.hidden) return; loadEvents(); if (openId && !$('#detailScrim').hidden) openDetail(openId, true); }, 30000);
  addEventListener('visibilitychange', () => { if (!document.hidden) loadEvents(); });
  let lastDate = ymd(new Date());
  setInterval(() => { const d = ymd(new Date()); if (d !== lastDate) { lastDate = d; renderDays(); renderList(); } }, 60000);
})();
}
