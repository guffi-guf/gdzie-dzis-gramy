'use strict';
// Gdzie dziś gramy — Jastrzębie-Zdrój
// Node 22+/24 (wbudowany node:sqlite), Express, logowanie Google.
process.env.TZ = process.env.TZ || 'Europe/Warsaw';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const { OAuth2Client } = require('google-auth-library');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 3000;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '';
const DEV_LOGIN = process.env.DEV_LOGIN === '1';
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SECURE_COOKIE = process.env.SECURE_COOKIE !== '0';
const SESSION_DAYS = 60;

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'gramy.db'));
db.exec(`
PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, created INTEGER NOT NULL, banned INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS events(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cat TEXT NOT NULL, title TEXT NOT NULL, place TEXT NOT NULL,
  starts INTEGER NOT NULL, ends INTEGER NOT NULL, need INTEGER NOT NULL DEFAULT 0,
  descr TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, hidden INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ev_ends ON events(ends);
CREATE TABLE IF NOT EXISTS joins(event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created INTEGER NOT NULL, PRIMARY KEY(event_id,user_id));
CREATE TABLE IF NOT EXISTS comments(id INTEGER PRIMARY KEY AUTOINCREMENT, event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS reports(event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, reason TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, PRIMARY KEY(event_id,user_id));
`);
for (const col of ['lat REAL', 'lng REAL']) {
  try { db.exec('ALTER TABLE events ADD COLUMN ' + col); } catch (e) { /* kolumna już jest */ }
}

// Obszar, na którym można stawiać pinezki (Jastrzębie-Zdrój z okolicą).
const AREA = { s: 49.86, n: 50.03, w: 18.44, e: 18.76 };
const CENTER = { lat: 49.9454, lng: 18.6101 };

const CATS = {
  plac: 'Plac zabaw', pilka: 'Piłka nożna', siatka: 'Siatkówka', kosz: 'Koszykówka',
  tenis: 'Tenis / ping-pong', bieg: 'Bieganie', rower: 'Rower', spacer: 'Spacer', inne: 'Inne'
};
const PRIVATE_CATS = new Set(['plac']); // wpisy z dziećmi widzą tylko zalogowani
const HIDE_AFTER_REPORTS = 3;

const PLACES = [
  'Park Zdrojowy – plac zabaw', 'Park Zdrojowy – boiska do siatkówki plażowej', 'OWN (Ośrodek Wypoczynku Niedzielnego)',
  'Orlik, ul. Katowicka', 'Orlik, Bogoczowiec', 'Stadion, ul. Kościelna', 'Skwer przy ul. Wrocławskiej',
  'Boisko do siatkówki plażowej, Jastrzębie Górne', 'Basen Zdrój', 'Żelazny Szlak Rowerowy'
];

const gclient = new OAuth2Client(GOOGLE_CLIENT_ID);
const now = () => Date.now();
const newId = () => crypto.randomBytes(9).toString('base64url');
const q = (sql) => db.prepare(sql);

function displayName(given, family, full) {
  const g = String(given || '').trim(), f = String(family || '').trim();
  if (g) return (g + (f ? ' ' + f[0] + '.' : '')).slice(0, 40);
  const parts = String(full || 'Gracz').trim().split(/\s+/);
  return (parts[0] + (parts[1] ? ' ' + parts[1][0] + '.' : '')).slice(0, 40);
}
const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, max);

// --- daty w strefie Europe/Warsaw ---
function localTs(date, time) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || ''), t = /^(\d{2}):(\d{2})$/.exec(time || '');
  if (!m || !t) return NaN;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]);
  return d.getMonth() === +m[2] - 1 ? d.getTime() : NaN;
}

// --- sesje ---
function parseCookies(h) {
  const o = {};
  String(h || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return o;
}
function setSession(res, userId) {
  const sid = crypto.randomBytes(32).toString('base64url');
  const exp = now() + SESSION_DAYS * 864e5;
  q('INSERT INTO sessions(id,user_id,expires) VALUES(?,?,?)').run(sid, userId, exp);
  res.setHeader('Set-Cookie', `gdg_sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${SECURE_COOKIE ? '; Secure' : ''}`);
}
function clearSession(req, res) {
  const sid = parseCookies(req.headers.cookie).gdg_sid;
  if (sid) q('DELETE FROM sessions WHERE id=?').run(sid);
  res.setHeader('Set-Cookie', `gdg_sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${SECURE_COOKIE ? '; Secure' : ''}`);
}
function loadUser(req, _res, next) {
  const sid = parseCookies(req.headers.cookie).gdg_sid;
  req.user = null;
  if (sid) {
    const u = q(`SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.id=? AND s.expires>?`).get(sid, now());
    if (u && !u.banned) { req.user = u; req.isAdmin = !!u.email && ADMIN_EMAILS.includes(u.email.toLowerCase()); }
  }
  next();
}
const needUser = (req, res, next) => req.user ? next() : res.status(401).json({ error: 'Zaloguj się, żeby to zrobić.' });

// --- aplikacja ---
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
  contentSecurityPolicy: {
    directives: {
      'default-src': ["'self'"],
      'script-src': ["'self'", 'https://accounts.google.com/gsi/client'],
      'frame-src': ['https://accounts.google.com/gsi/'],
      'connect-src': ["'self'", 'https://accounts.google.com/gsi/'],
      'style-src': ["'self'", "'unsafe-inline'", 'https://accounts.google.com/gsi/style', 'https://fonts.googleapis.com'],
      'font-src': ["'self'", 'https://fonts.gstatic.com'],
      'img-src': ["'self'", 'data:', 'https:'],
      'worker-src': ["'self'"],
    }
  }
}));
app.use(express.json({ limit: '16kb' }));
app.use(loadUser);
// Ochrona CSRF: zmiany tylko z nagłówkiem, którego obca strona nie wyśle bez CORS.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-GDG') !== '1') return res.status(403).json({ error: 'Brak nagłówka.' });
  next();
});

app.get('/api/config', (req, res) => res.json({ googleClientId: GOOGLE_CLIENT_ID, devLogin: DEV_LOGIN, cats: CATS, privateCats: [...PRIVATE_CATS], area: AREA, center: CENTER }));

app.post('/api/auth/google', async (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(500).json({ error: 'Logowanie Google nie jest jeszcze skonfigurowane.' });
  try {
    const ticket = await gclient.verifyIdToken({ idToken: String(req.body.credential || ''), audience: GOOGLE_CLIENT_ID });
    const p = ticket.getPayload();
    if (!p || !p.sub || !p.email_verified) return res.status(401).json({ error: 'Nie udało się potwierdzić konta Google.' });
    const id = 'g:' + p.sub, name = displayName(p.given_name, p.family_name, p.name);
    const ex = q('SELECT banned FROM users WHERE id=?').get(id);
    if (ex && ex.banned) return res.status(403).json({ error: 'To konto zostało zablokowane.' });
    if (ex) q('UPDATE users SET name=?, email=? WHERE id=?').run(name, p.email, id);
    else q('INSERT INTO users(id,name,email,created) VALUES(?,?,?,?)').run(id, name, p.email, now());
    setSession(res, id);
    res.json({ ok: true });
  } catch (e) {
    res.status(401).json({ error: 'Nie udało się zalogować przez Google.' });
  }
});

if (DEV_LOGIN) {
  app.post('/api/auth/dev', (req, res) => {
    const name = clean(req.body.name, 30) || 'Tester';
    const id = 'dev:' + name.toLowerCase();
    q('INSERT OR IGNORE INTO users(id,name,email,created) VALUES(?,?,?,?)').run(id, name, name.toLowerCase() + '@dev.local', now());
    setSession(res, id);
    res.json({ ok: true });
  });
}

app.post('/api/auth/logout', (req, res) => { clearSession(req, res); res.json({ ok: true }); });
app.get('/api/me', (req, res) => res.json(req.user ? { id: req.user.id, name: req.user.name, admin: !!req.isAdmin } : null));

app.delete('/api/me', needUser, (req, res) => {
  q('DELETE FROM users WHERE id=?').run(req.user.id);
  clearSession(req, res);
  res.json({ ok: true });
});

function eventOut(e, req) {
  const me = req.user && req.user.id;
  return {
    id: e.id, cat: e.cat, title: e.title, place: e.place, lat: e.lat, lng: e.lng, starts: e.starts, ends: e.ends,
    need: e.need, descr: e.descr, joins: e.joins, comments: e.ncom,
    author: req.user ? e.author : null,
    mine: !!me && e.user_id === me, joined: !!e.joined,
    canDelete: !!me && (e.user_id === me || !!req.isAdmin)
  };
}
const EV_SELECT = `SELECT e.*, u.name AS author,
  (SELECT COUNT(*) FROM joins j WHERE j.event_id=e.id) AS joins,
  (SELECT COUNT(*) FROM comments c WHERE c.event_id=e.id) AS ncom,
  (SELECT COUNT(*) FROM reports r WHERE r.event_id=e.id) AS reports,
  EXISTS(SELECT 1 FROM joins j WHERE j.event_id=e.id AND j.user_id=?) AS joined
  FROM events e JOIN users u ON u.id=e.user_id`;

app.get('/api/events', (req, res) => {
  const me = req.user ? req.user.id : '';
  const rows = q(`${EV_SELECT} WHERE e.ends>? AND e.hidden=0 AND u.banned=0 ORDER BY e.starts LIMIT 300`).all(me, now());
  const out = rows.filter(e => req.user || !PRIVATE_CATS.has(e.cat)).map(e => eventOut(e, req));
  res.json({ events: out, hiddenForGuests: req.user ? 0 : rows.length - out.length });
});

app.get('/api/events/:id', (req, res) => {
  const me = req.user ? req.user.id : '';
  const e = q(`${EV_SELECT} WHERE e.id=?`).get(me, String(req.params.id));
  if (!e || (e.hidden && !req.isAdmin)) return res.status(404).json({ error: 'Nie ma takiego spotkania (może już się odbyło).' });
  if (!req.user && PRIVATE_CATS.has(e.cat)) return res.status(401).json({ error: 'Zaloguj się, żeby zobaczyć to spotkanie.' });
  const out = eventOut(e, req);
  if (req.user) {
    out.people = q(`SELECT u.name FROM joins j JOIN users u ON u.id=j.user_id WHERE j.event_id=? ORDER BY j.created`).all(e.id).map(r => r.name);
    out.commentList = q(`SELECT c.id, c.text, c.created, u.name, c.user_id=? AS mine FROM comments c JOIN users u ON u.id=c.user_id WHERE c.event_id=? ORDER BY c.id`).all(me, e.id)
      .map(c => ({ id: c.id, text: c.text, created: c.created, name: c.name, mine: !!c.mine }));
  }
  res.json(out);
});

app.post('/api/events', needUser, (req, res) => {
  const b = req.body || {};
  const cat = CATS[b.cat] ? b.cat : null;
  const title = clean(b.title, 80), place = clean(b.place, 100), descr = clean(b.descr, 500);
  const starts = localTs(b.date, b.time);
  const dur = Math.min(Math.max(parseInt(b.duration, 10) || 90, 15), 600);
  const need = Math.min(Math.max(parseInt(b.need, 10) || 0, 0), 30);
  const lat = +b.lat, lng = +b.lng;
  if (!cat) return res.status(400).json({ error: 'Wybierz rodzaj spotkania.' });
  if (!isFinite(lat) || !isFinite(lng) || lat < AREA.s || lat > AREA.n || lng < AREA.w || lng > AREA.e)
    return res.status(400).json({ error: 'Zaznacz miejsce pinezką na mapie (w Jastrzębiu-Zdroju lub okolicy).' });
  if (title.length < 3) return res.status(400).json({ error: 'Wpisz krótki tytuł (min. 3 znaki).' });
  if (place.length < 3) return res.status(400).json({ error: 'Podaj miejsce.' });
  if (!isFinite(starts)) return res.status(400).json({ error: 'Podaj poprawny dzień i godzinę.' });
  if (starts + dur * 6e4 < now()) return res.status(400).json({ error: 'To spotkanie już by się skończyło.' });
  if (starts > now() + 30 * 864e5) return res.status(400).json({ error: 'Można planować najwyżej 30 dni naprzód.' });
  const recent = q('SELECT COUNT(*) AS n FROM events WHERE user_id=? AND created>?').get(req.user.id, now() - 864e5).n;
  if (recent >= 8) return res.status(429).json({ error: 'Za dużo nowych spotkań w ciągu doby. Spróbuj jutro.' });
  const id = newId();
  q('INSERT INTO events(id,user_id,cat,title,place,lat,lng,starts,ends,need,descr,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.id, cat, title, place, Math.round(lat * 1e6) / 1e6, Math.round(lng * 1e6) / 1e6, starts, starts + dur * 6e4, need, descr, now());
  q('INSERT INTO joins(event_id,user_id,created) VALUES(?,?,?)').run(id, req.user.id, now());
  res.json({ id });
});

function getEvent(req, res) {
  const e = q('SELECT * FROM events WHERE id=?').get(String(req.params.id));
  if (!e || e.hidden) { res.status(404).json({ error: 'Nie ma takiego spotkania.' }); return null; }
  return e;
}

app.delete('/api/events/:id', needUser, (req, res) => {
  const e = q('SELECT * FROM events WHERE id=?').get(String(req.params.id));
  if (!e) return res.status(404).json({ error: 'Nie ma takiego spotkania.' });
  if (e.user_id !== req.user.id && !req.isAdmin) return res.status(403).json({ error: 'Możesz usuwać tylko swoje spotkania.' });
  q('DELETE FROM events WHERE id=?').run(e.id);
  res.json({ ok: true });
});

app.post('/api/events/:id/join', needUser, (req, res) => {
  const e = getEvent(req, res); if (!e) return;
  if (e.ends < now()) return res.status(400).json({ error: 'To spotkanie już się skończyło.' });
  q('INSERT OR IGNORE INTO joins(event_id,user_id,created) VALUES(?,?,?)').run(e.id, req.user.id, now());
  res.json({ ok: true });
});
app.delete('/api/events/:id/join', needUser, (req, res) => {
  const e = getEvent(req, res); if (!e) return;
  if (e.user_id === req.user.id) return res.status(400).json({ error: 'Organizator nie może się wypisać — możesz usunąć spotkanie.' });
  q('DELETE FROM joins WHERE event_id=? AND user_id=?').run(e.id, req.user.id);
  res.json({ ok: true });
});

app.post('/api/events/:id/comments', needUser, (req, res) => {
  const e = getEvent(req, res); if (!e) return;
  const text = clean(req.body.text, 300);
  if (!text) return res.status(400).json({ error: 'Wiadomość jest pusta.' });
  const recent = q('SELECT COUNT(*) AS n FROM comments WHERE user_id=? AND created>?').get(req.user.id, now() - 36e5).n;
  if (recent >= 30) return res.status(429).json({ error: 'Za dużo wiadomości. Odczekaj chwilę.' });
  q('INSERT INTO comments(event_id,user_id,text,created) VALUES(?,?,?,?)').run(e.id, req.user.id, text, now());
  res.json({ ok: true });
});
app.delete('/api/comments/:id', needUser, (req, res) => {
  const c = q('SELECT * FROM comments WHERE id=?').get(+req.params.id);
  if (!c) return res.status(404).json({ error: 'Nie ma takiej wiadomości.' });
  if (c.user_id !== req.user.id && !req.isAdmin) return res.status(403).json({ error: 'Możesz usuwać tylko swoje wiadomości.' });
  q('DELETE FROM comments WHERE id=?').run(c.id);
  res.json({ ok: true });
});

app.post('/api/events/:id/report', needUser, (req, res) => {
  const e = getEvent(req, res); if (!e) return;
  q('INSERT OR IGNORE INTO reports(event_id,user_id,reason,created) VALUES(?,?,?,?)').run(e.id, req.user.id, clean(req.body.reason, 300), now());
  const n = q('SELECT COUNT(*) AS n FROM reports WHERE event_id=?').get(e.id).n;
  if (n >= HIDE_AFTER_REPORTS) q('UPDATE events SET hidden=1 WHERE id=?').run(e.id);
  res.json({ ok: true, hidden: n >= HIDE_AFTER_REPORTS });
});

// --- panel administratora (e-maile z ADMIN_EMAILS) ---
const needAdmin = (req, res, next) => req.isAdmin ? next() : res.status(403).json({ error: 'Brak uprawnień.' });
app.get('/api/admin/reports', needUser, needAdmin, (req, res) => {
  res.json(q(`SELECT e.id, e.title, e.cat, e.place, e.starts, e.hidden, u.name AS author, u.id AS author_id,
    (SELECT COUNT(*) FROM reports r WHERE r.event_id=e.id) AS n,
    (SELECT group_concat(reason, ' | ') FROM reports r WHERE r.event_id=e.id) AS reasons
    FROM events e JOIN users u ON u.id=e.user_id WHERE EXISTS(SELECT 1 FROM reports r WHERE r.event_id=e.id) ORDER BY n DESC LIMIT 200`).all());
});
app.post('/api/admin/events/:id/restore', needUser, needAdmin, (req, res) => {
  q('UPDATE events SET hidden=0 WHERE id=?').run(String(req.params.id));
  q('DELETE FROM reports WHERE event_id=?').run(String(req.params.id));
  res.json({ ok: true });
});
app.post('/api/admin/users/:id/ban', needUser, needAdmin, (req, res) => {
  q('UPDATE users SET banned=1 WHERE id=?').run(String(req.params.id));
  q('DELETE FROM sessions WHERE user_id=?').run(String(req.params.id));
  res.json({ ok: true });
});

app.get('/api/places', (req, res) => {
  const used = q(`SELECT place, COUNT(*) AS n FROM events WHERE created>? GROUP BY place ORDER BY n DESC LIMIT 20`).all(now() - 90 * 864e5).map(r => r.place);
  res.json([...new Set([...used, ...PLACES])].slice(0, 30));
});

app.use('/vendor/leaflet', express.static(path.join(__dirname, 'node_modules', 'leaflet', 'dist'), { maxAge: '30d' }));
app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(__dirname, 'public', 'sw.js')); });
app.get('/healthz', (req, res) => res.send('ok'));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], maxAge: '1h' }));
app.use('/api', (req, res) => res.status(404).json({ error: 'Nie znaleziono.' }));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

// Sprzątanie: stare spotkania (7 dni po końcu) i wygasłe sesje.
function cleanup() {
  q('DELETE FROM events WHERE ends<?').run(now() - 7 * 864e5);
  q('DELETE FROM sessions WHERE expires<?').run(now());
}
cleanup();
setInterval(cleanup, 36e5).unref();

app.listen(PORT, () => console.log(`Gdzie dziś gramy: http://localhost:${PORT}${DEV_LOGIN ? ' (DEV_LOGIN włączony!)' : ''}`));
