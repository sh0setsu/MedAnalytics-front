#!/usr/bin/env node
/*
 * Мок МедАналитика API для разработки фронта БЕЗ Postgres/Java.
 * Повторяет контракт реального бэка (README и API.md бэкенда): роли, версии (409), лабораторный модуль
 * (шаблоны, пациенты, исследования, статистика), чат по WebSocket, формат ошибок, CORS, JSON без лишних полей.
 * Дополнительно — предлагаемый контракт спринтов 6–7: подтверждение email, аватар, язык, поиск (dev/mock-extra.js).
 * Данные хранятся в памяти и сбрасываются при перезапуске.
 *
 *   node dev/mock-server.js                     # http://localhost:8080
 *   PORT=8081 CORS_ORIGINS=http://localhost:5173 TTL=1800 node dev/mock-server.js
 *
 * Тестовые учётные записи:
 *   admin@example.org  / ReplaceWithLongRandomPassword123!   (ADMIN)
 *   doctor@example.org / DoctorPassw0rd!!                    (DOCTOR)
 *   stat@example.org   / StatPassw0rd!!!                     (STATISTICIAN = медсестра)
 */
const http = require('http');
const crypto = require('crypto');

const PORT = +process.env.PORT || 8080;
const TTL = +process.env.TTL || 1800;
const TZ = process.env.TZ_NAME || 'Europe/Minsk';
const ORIGINS = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map(s => s.trim()).filter(Boolean);

/* ---------- утилиты ---------- */
const today = () => { const p = {}; new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach(x => p[x.type] = x.value); return `${p.year}-${p.month}-${p.day}`; };
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const STATUS = { 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 409: 'CONFLICT', 429: 'TOO_MANY_REQUESTS', 503: 'SERVICE_UNAVAILABLE', 500: 'INTERNAL_SERVER_ERROR' };
class HttpErr extends Error { constructor(status, message, fields) { super(message); this.status = status; this.fields = fields || {}; } }
const created = body => ({ __st: 201, body });
const E = (s, m, f, code) => { const e = new HttpErr(s, m, f); if (code) e.code = code; return e; };
const checkVersion = (actual, expected) => { if (expected == null || actual !== expected) throw E(409, 'Объект уже изменен. Обновите данные.'); };

/* ---------- данные ---------- */
let seq = { user: 0, cat: 0, shift: 0, entry: 0, ward: 0, audit: 0 };
const db = { users: [], catalog: [], shifts: [], entries: [], wards: [], audit: [], tokens: new Map() };
const mkUser = (email, fullName, password, role) => { const u = { id: ++seq.user, email, fullName, password, role, active: true, tokenVersion: 0, version: 0 }; db.users.push(u); return u; };
const mkCat = (code, name, units, active = true) => { const c = { id: ++seq.cat, code, name, units, active, version: 0 }; db.catalog.push(c); return c; };
function audit(actorId, action, entityType, entityId) { db.audit.push({ id: ++seq.audit, occurredAt: new Date().toISOString(), actorId, action, entityType, entityId }); }

const admin = mkUser('admin@example.org', 'Администратор', 'ReplaceWithLongRandomPassword123!', 'ADMIN');
const doc = mkUser('doctor@example.org', 'Хотько Н.Г.', 'DoctorPassw0rd!!', 'DOCTOR');
mkUser('stat@example.org', 'Иванова А.П.', 'StatPassw0rd!!!', 'STATISTICIAN');
const R = {
  notNull: v => v == null ? 'не должно равняться null' : null,
  notBlank: v => v == null || String(v).trim() === '' ? 'не должно быть пустым' : null,
  size: (a, b) => v => v != null && (String(v).length < a || String(v).length > b) ? `размер должен находиться в диапазоне от ${a} до ${b}` : null,
  email: v => v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? 'должно иметь формат адреса электронной почты' : null,
  pattern: (re, msg) => v => v != null && !re.test(v) ? (msg || `должно соответствовать "${re.source}"`) : null,
  min: n => v => v != null && v < n ? `должно быть не меньше ${n}` : null,
  max: n => v => v != null && v > n ? `должно быть не больше ${n}` : null,
  dec: v => v != null && (v < 0.01 ? 'должно быть не меньше 0.01' : (Math.abs(v * 100 - Math.round(v * 100)) > 1e-9 || v >= 1e10) ? 'числовое значение вне допустимого диапазона (<10 цифр>.<2 цифр>)' : null),
  oneOf: l => v => v != null && !l.includes(v) ? 'недопустимое значение' : null,
  date: v => v != null && !/^\d{4}-\d{2}-\d{2}$/.test(v) ? 'неверный формат даты' : null
};
function body(req, schema) {
  const b = req.json;
  if (b == null || typeof b !== 'object' || Array.isArray(b)) throw E(400, 'Некорректный запрос');
  if (Object.keys(b).some(k => !(k in schema))) throw E(400, 'Некорректный запрос'); // fail-on-unknown-properties
  const fields = {};
  for (const [k, rules] of Object.entries(schema)) for (const r of rules) { const m = r(b[k]); if (m) { fields[k] = m; break; } }
  if (Object.keys(fields).length) throw E(400, 'Некорректные данные', fields);
  return b;
}
const PASS = [R.notBlank, R.size(12, 72), R.pattern(/^[\x20-\x7E]+$/, 'Пароль должен содержать печатные ASCII-символы')];
const ROLES = ['DOCTOR', 'STATISTICIAN', 'ADMIN'];
function paging(q) {
  const page = q.get('page') == null ? 0 : +q.get('page'), size = q.get('size') == null ? 20 : +q.get('size');
  if (!Number.isInteger(page) || page < 0 || !Number.isInteger(size) || size < 1 || size > 100) throw E(400, 'Некорректный запрос');
  return { page, size };
}
const pageOf = (list, { page, size }) => ({ items: list.slice(page * size, page * size + size), page, size, totalElements: list.length, totalPages: Math.ceil(list.length / size) });

/* ---------- представления ---------- */
const vUser = u => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role, active: u.active, version: u.version, emailVerified: u.emailVerified !== false, pendingEmail: u.pendingEmail || null, hasAvatar: !!u.avatar, language: u.language || 'ru' });
const r2 = n => Math.round(n * 100) / 100;

/* ---------- маршруты ---------- */
const routes = [];
const route = (method, re, roles, fn) => routes.push({ method, re: new RegExp('^/api/v1' + re + '$'), roles, fn });
const need = (u, ...roles) => { if (roles.length && !roles.includes(u.role)) throw E(403, 'Недостаточно прав'); };
const idOf = m => { const id = +m[1]; if (!(id > 0)) throw E(400, 'Некорректный запрос'); return id; };

route('POST', '/auth/login', null, req => {
  const b = body(req, { email: [R.notBlank, R.email, R.size(0, 254)], password: [R.notBlank, R.size(0, 72)] });
  const u = db.users.find(u => u.email === b.email.trim().toLowerCase());
  if (!u || u.password !== b.password || !u.active) throw E(401, 'Неверные учетные данные');
  if (u.emailVerified === false) throw E(403, 'Email не подтверждён. Перейдите по ссылке из письма или запросите новое.', {}, 'EMAIL_NOT_VERIFIED');
  const token = crypto.randomBytes(24).toString('hex');
  db.tokens.set(token, { id: u.id, ver: u.tokenVersion, role: u.role, exp: Date.now() + TTL * 1000 });
  audit(u.id, 'LOGIN', 'USER', u.id);
  return { accessToken: token, tokenType: 'Bearer', expiresIn: TTL, user: vUser(u) };
});
route('GET', '/auth/me', [], (req, u) => vUser(u));
route('POST', '/auth/logout', [], (req, u) => { u.tokenVersion++; audit(u.id, 'LOGOUT_ALL_SESSIONS', 'USER', u.id); return 204; });

/* пользователи */
route('POST', '/users', ['ADMIN'], (req, u) => {
  const b = body(req, { email: [R.notBlank, R.email, R.size(0, 254)], fullName: [R.notBlank, R.size(0, 200)], password: PASS, role: [R.notNull, R.oneOf(ROLES)] });
  const email = b.email.trim().toLowerCase();
  if (db.users.some(x => x.email === email)) throw E(409, 'Email уже используется');
  const n = mkUser(email, b.fullName.trim(), b.password, b.role); audit(u.id, 'USER_CREATED', 'USER', n.id);
  return created(vUser(n));
});
route('GET', '/users', ['ADMIN'], (req) => pageOf([...db.users].sort((a, b) => a.id - b.id).map(vUser), paging(req.q)));
route('GET', '/users/(\\d+)', ['ADMIN'], (req, u, m) => { const x = db.users.find(x => x.id === idOf(m)); if (!x) throw E(404, 'Пользователь не найден'); return vUser(x); });
route('PUT', '/users/(\\d+)/password', ['ADMIN'], (req, u, m) => {
  const b = body(req, { password: PASS }); const x = db.users.find(x => x.id === idOf(m)); if (!x) throw E(404, 'Пользователь не найден');
  x.password = b.password; x.tokenVersion++; x.version++; audit(u.id, 'PASSWORD_CHANGED', 'USER', x.id); return 204;
});
route('PUT', '/users/(\\d+)', ['ADMIN'], (req, u, m) => {
  const b = body(req, { email: [R.notBlank, R.email, R.size(0, 254)], fullName: [R.notBlank, R.size(0, 200)], role: [R.notNull, R.oneOf(ROLES)], active: [R.notNull], version: [R.notNull, R.min(0)] });
  const id = idOf(m), x = db.users.find(x => x.id === id); if (!x) throw E(404, 'Пользователь не найден');
  checkVersion(x.version, b.version);
  const activeAdmins = db.users.filter(a => a.role === 'ADMIN' && a.active).length;
  const losesAdmin = x.role === 'ADMIN' && x.active && (b.role !== 'ADMIN' || !b.active);
  if (u.id === id && (b.role !== x.role || b.active !== x.active)) throw E(409, 'Нельзя изменить собственную роль или активность');
  if (losesAdmin && activeAdmins <= 1) throw E(409, 'В системе должен остаться активный администратор');
  const email = b.email.trim().toLowerCase();
  if (db.users.some(o => o.email === email && o.id !== id)) throw E(409, 'Email уже используется');
  const cred = x.role !== b.role || x.active !== b.active || x.email !== email;
  const changed = cred || x.fullName !== b.fullName.trim();
  Object.assign(x, { email, fullName: b.fullName.trim(), role: b.role, active: b.active });
  if (cred) x.tokenVersion++;
  if (changed) x.version++;
  audit(u.id, 'USER_UPDATED', 'USER', id); return vUser(x);
});
route('DELETE', '/users/(\\d+)', ['ADMIN'], (req, u, m) => {
  const id = idOf(m), x = db.users.find(x => x.id === id); if (!x) throw E(404, 'Пользователь не найден');
  if (u.id === id) throw E(409, 'Нельзя деактивировать собственную учетную запись');
  if (!x.active) return 204;
  if (x.role === 'ADMIN' && db.users.filter(a => a.role === 'ADMIN' && a.active).length <= 1) throw E(409, 'В системе должен остаться активный администратор');
  x.active = false; x.tokenVersion++; x.version++; audit(u.id, 'USER_DEACTIVATED', 'USER', id); return 204;
});

/* справочник */

route('GET', '/audit', ['ADMIN'], req => pageOf([...db.audit].sort((a, b) => b.id - a.id), paging(req.q)));

/* ---------- HTTP ---------- */
function send(res, cors, status, data, extra = {}) {
  const buf = data == null ? null : Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  res.writeHead(status, { ...cors, ...(buf && !extra['Content-Type'] ? { 'Content-Type': 'application/json' } : {}), ...extra });
  res.end(buf);
}
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), origin = req.headers.origin, cors = {};
  if (origin) {
    if (!ORIGINS.includes(origin)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Invalid CORS request'); }
    Object.assign(cors, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Content-Disposition, X-Request-Id', Vary: 'Origin' });
  }
  if (req.method === 'OPTIONS') return send(res, cors, 200, null, { 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '3600' });
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    req.buf = Buffer.concat(chunks); const raw = req.buf.toString('utf8');
    const fail = e => {
      if (!(e instanceof HttpErr)) { console.error(e); e = E(500, 'Внутренняя ошибка сервера'); }
      send(res, cors, e.status, { timestamp: new Date().toISOString(), status: e.status, code: e.code || STATUS[e.status] || 'ERROR', message: e.message, path: url.pathname, fields: e.fields });
    };
    try {
      const r = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!r) throw E(404, 'Не найдено');
      let user = null;
      if (r.roles) {
        const h = req.headers.authorization || '', t = db.tokens.get(h.startsWith('Bearer ') ? h.slice(7) : '');
        const u = t && t.exp > Date.now() && db.users.find(u => u.id === t.id);
        if (!u || !u.active || u.tokenVersion !== t.ver || u.role !== t.role) throw E(401, 'Токен отсутствует, истек или отозван');
        user = u; need(u, ...r.roles);
      }
      req.q = url.searchParams;
      if (raw && !/multipart/.test(req.headers['content-type'] || '')) { try { req.json = JSON.parse(raw); } catch (e) { throw E(400, 'Некорректный запрос'); } }
      const out = r.fn(req, user, url.pathname.match(r.re));
      if (out === 204) return send(res, cors, 204, null);
      if (out && out.__send) return send(res, cors, out.__send.status, out.__send.data, out.__send.headers || {});
      if (out && out.file) {
        const pdf = out.format === 'PDF';
        const bytes = pdf ? Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n') : Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary');
        return send(res, cors, 200, bytes, { 'Content-Type': pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${out.name}"` });
      }
      out && out.__st ? send(res, cors, out.__st, out.body) : send(res, cors, 200, out);
    } catch (e) { fail(e); }
  });
});
const ext = require('./mock-extra')({ route, E, body, created, db, audit, paging, today, addDays, R, PASS, vUser, ORIGINS, mkUser });
server.on('upgrade', ext.upgrade);
server.listen(PORT, () => console.log(`Mock API: http://localhost:${PORT}/api/v1  ws://localhost:${PORT}/ws/chat  (CORS: ${ORIGINS.join(', ')})`));
