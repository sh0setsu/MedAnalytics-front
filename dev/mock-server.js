#!/usr/bin/env node
/*
 * Мок МедАналитика API для разработки фронта БЕЗ Postgres/Java.
 * Повторяет контракт реального бэка (контроллеры, dto/Api.java, сервисы):
 * роли, версии (409), правила смен, валидации, формат ошибок, CORS, JSON без лишних полей.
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
const E = (s, m, f) => new HttpErr(s, m, f);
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
[['ECG-PROBE', 'ЭКГ с пробами, ФН', 1.2], ['VEM', 'ВЭМ, тредмил', 4.8], ['EEG', 'ЭЭГ (фс+0.5; гв+0.6)', 5.1], ['ECHO', 'ЭХО КГ', 6.6], ['ECHO-ICU', 'ЭХО КГ (ОИТР)', 6.9], ['ECHO-JOINT', 'ЭХО КГ совм. осмотр', 6.6], ['USD-BCA', 'УЗИ БЦА', 4.8], ['USD-VEIN', 'УЗИ вен н/к (ОИТР)', 6.25]].forEach(a => mkCat(...a));
db.catalog[7].active = false; // «отключённая» услуга для демонстрации

// история: смены врача за последние ~40 дней + статистика отделений за ~120 дней
const T = today();
for (let i = 1; i <= 40; i++) {
  if (i % 3 === 0) continue;
  const date = addDays(T, -i);
  const s = { id: ++seq.shift, doctorId: doc.id, workDate: date, openedAt: new Date(date + 'T06:10:00Z').toISOString(), closedAt: new Date(date + 'T13:40:00Z').toISOString(), version: 1 };
  db.shifts.push(s);
  [0, 1, 3, 6].forEach((k, j) => { const c = db.catalog[k]; db.entries.push({ id: ++seq.entry, shiftId: s.id, catalogItemId: c.id, serviceCode: c.code, serviceName: c.name, quantity: 1 + ((i + j * 2) % 5), unitValue: c.units, version: 0 }); });
}
for (let i = 0; i < 120; i++) for (const dep of ['Кардиология', 'Хирургия']) {
  if ((i + dep.length) % 4 === 0) continue;
  db.wards.push({ id: ++seq.ward, statisticDate: addDays(T, -i), department: dep, surgeryStudies: dep === 'Хирургия' ? 6 + (i % 9) : i % 3, therapyStudies: dep === 'Кардиология' ? 9 + (i % 7) : 2 + (i % 2), authorId: 3, version: 0 });
}

/* ---------- валидация (сообщения как у Spring) ---------- */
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
const vUser = u => ({ id: u.id, email: u.email, fullName: u.fullName, role: u.role, active: u.active, version: u.version });
const vCat = c => ({ id: c.id, code: c.code, name: c.name, units: c.units, active: c.active, version: c.version });
const vShift = s => ({ id: s.id, date: s.workDate, openedAt: s.openedAt, closedAt: s.closedAt, version: s.version });
const r2 = n => Math.round(n * 100) / 100;
const vEntry = e => ({ id: e.id, shiftId: e.shiftId, catalogItemId: e.catalogItemId, serviceCode: e.serviceCode, serviceName: e.serviceName, quantity: e.quantity, unitValue: e.unitValue, totalUnits: r2(e.unitValue * e.quantity), version: e.version });
const vWard = w => ({ id: w.id, date: w.statisticDate, department: w.department, surgeryStudies: w.surgeryStudies, therapyStudies: w.therapyStudies, authorId: w.authorId, version: w.version });

/* ---------- маршруты ---------- */
const routes = [];
const route = (method, re, roles, fn) => routes.push({ method, re: new RegExp('^/api/v1' + re + '$'), roles, fn });
const need = (u, ...roles) => { if (roles.length && !roles.includes(u.role)) throw E(403, 'Недостаточно прав'); };
const idOf = m => { const id = +m[1]; if (!(id > 0)) throw E(400, 'Некорректный запрос'); return id; };

route('POST', '/auth/login', null, req => {
  const b = body(req, { email: [R.notBlank, R.email, R.size(0, 254)], password: [R.notBlank, R.size(0, 72)] });
  const u = db.users.find(u => u.email === b.email.trim().toLowerCase());
  if (!u || u.password !== b.password || !u.active) throw E(401, 'Неверные учетные данные');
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
const CAT = { code: [R.notBlank, R.pattern(/^[A-Z0-9_-]{1,40}$/)], name: [R.notBlank, R.size(0, 200)], units: [R.notNull, R.dec], active: [R.notNull], version: [R.min(0)] };
route('GET', '/catalog', [], req => pageOf([...db.catalog].sort((a, b) => a.code < b.code ? -1 : 1).map(vCat), paging(req.q)));
route('POST', '/catalog', ['ADMIN'], (req, u) => {
  const b = body(req, CAT); if (db.catalog.some(c => c.code === b.code)) throw E(409, 'Код услуги уже существует');
  const c = mkCat(b.code, b.name.trim(), b.units, b.active); audit(u.id, 'CATALOG_CREATED', 'CATALOG', c.id); return created(vCat(c));
});
route('PUT', '/catalog/(\\d+)', ['ADMIN'], (req, u, m) => {
  const b = body(req, CAT), id = idOf(m), c = db.catalog.find(c => c.id === id); if (!c) throw E(404, 'Услуга не найден');
  checkVersion(c.version, b.version);
  if (db.catalog.some(o => o.code === b.code && o.id !== id)) throw E(409, 'Код услуги уже существует');
  const ch = c.code !== b.code || c.name !== b.name.trim() || c.units !== b.units || c.active !== b.active;
  Object.assign(c, { code: b.code, name: b.name.trim(), units: b.units, active: b.active }); if (ch) c.version++;
  audit(u.id, 'CATALOG_UPDATED', 'CATALOG', id); return vCat(c);
});

/* смены и записи (только врач, только свои) */
const owned = (id, u) => { const s = db.shifts.find(s => s.id === id); if (!s) throw E(404, 'Смена не найден'); if (s.doctorId !== u.id) throw E(403, 'Недостаточно прав'); return s; };
const editable = (id, u) => { const s = owned(id, u); if (s.closedAt || s.workDate !== today()) throw E(409, 'Изменение возможно только в текущей открытой смене'); return s; };
route('POST', '/shifts', ['DOCTOR'], (req, u) => {
  if (db.shifts.some(s => s.doctorId === u.id && s.workDate === today())) throw E(409, 'Смена на сегодня уже существует');
  const s = { id: ++seq.shift, doctorId: u.id, workDate: today(), openedAt: new Date().toISOString(), closedAt: null, version: 0 };
  db.shifts.push(s); audit(u.id, 'SHIFT_OPENED', 'SHIFT', s.id); return created(vShift(s));
});
route('GET', '/shifts', ['DOCTOR'], (req, u) => pageOf(db.shifts.filter(s => s.doctorId === u.id).sort((a, b) => a.workDate < b.workDate ? 1 : -1).map(vShift), paging(req.q)));
route('POST', '/shifts/(\\d+)/close', ['DOCTOR'], (req, u, m) => { const s = owned(idOf(m), u); if (!s.closedAt) { s.closedAt = new Date().toISOString(); s.version++; audit(u.id, 'SHIFT_CLOSED', 'SHIFT', s.id); } return vShift(s); });
route('GET', '/shifts/(\\d+)/entries', ['DOCTOR'], (req, u, m) => { const s = owned(idOf(m), u); return db.entries.filter(e => e.shiftId === s.id).map(vEntry); });
route('POST', '/shifts/(\\d+)/entries', ['DOCTOR'], (req, u, m) => {
  const b = body(req, { catalogItemId: [R.notNull, R.min(1)], quantity: [R.notNull, R.min(1), R.max(100000)] });
  const s = editable(idOf(m), u), c = db.catalog.find(c => c.id === b.catalogItemId && c.active); if (!c) throw E(404, 'Активная услуга не найден');
  const e = { id: ++seq.entry, shiftId: s.id, catalogItemId: c.id, serviceCode: c.code, serviceName: c.name, quantity: b.quantity, unitValue: c.units, version: 0 };
  db.entries.push(e); audit(u.id, 'ENTRY_CREATED', 'ENTRY', e.id); return created(vEntry(e));
});
route('PUT', '/entries/(\\d+)', ['DOCTOR'], (req, u, m) => {
  const b = body(req, { quantity: [R.notNull, R.min(1), R.max(100000)], version: [R.notNull, R.min(0)] });
  const e = db.entries.find(e => e.id === idOf(m)); if (!e) throw E(404, 'Запись не найден');
  editable(e.shiftId, u); checkVersion(e.version, b.version);
  if (e.quantity !== b.quantity) { e.quantity = b.quantity; e.version++; } audit(u.id, 'ENTRY_UPDATED', 'ENTRY', e.id); return vEntry(e);
});
route('DELETE', '/entries/(\\d+)', ['DOCTOR'], (req, u, m) => {
  const v = req.q.get('version'); if (v == null || !/^\d+$/.test(v)) throw E(400, 'Некорректный запрос');
  const e = db.entries.find(e => e.id === idOf(m)); if (!e) throw E(404, 'Запись не найден');
  editable(e.shiftId, u); checkVersion(e.version, +v);
  db.entries.splice(db.entries.indexOf(e), 1); audit(u.id, 'ENTRY_DELETED', 'ENTRY', e.id); return 204;
});

/* статистика отделений */
const WARD = { date: [R.notNull, R.date], department: [R.notBlank, R.size(0, 120)], surgeryStudies: [R.notNull, R.min(0), R.max(10000000)], therapyStudies: [R.notNull, R.min(0), R.max(10000000)], version: [R.min(0)] };
const applyWard = (w, b) => { if (b.date > today()) throw E(400, 'Нельзя вводить статистику за будущую дату'); Object.assign(w, { statisticDate: b.date, department: b.department.trim(), surgeryStudies: b.surgeryStudies, therapyStudies: b.therapyStudies }); };
const wardDup = (b, id) => db.wards.some(w => w.statisticDate === b.date && w.department === b.department.trim() && w.id !== id);
route('GET', '/ward-statistics', ['STATISTICIAN', 'ADMIN'], req => {
  const from = req.q.get('from'), to = req.q.get('to');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from || '') || !/^\d{4}-\d{2}-\d{2}$/.test(to || '')) throw E(400, 'Некорректный запрос');
  if (to < from || (new Date(to) - new Date(from)) / 864e5 > 366) throw E(400, 'Диапазон должен быть корректным и не длиннее 367 дат');
  return db.wards.filter(w => w.statisticDate >= from && w.statisticDate <= to).sort((a, b) => a.statisticDate === b.statisticDate ? (a.department < b.department ? -1 : 1) : (a.statisticDate < b.statisticDate ? -1 : 1)).map(vWard);
});
route('POST', '/ward-statistics', ['STATISTICIAN'], (req, u) => {
  const b = body(req, WARD), w = { id: ++seq.ward, authorId: u.id, version: 0 }; applyWard(w, b);
  if (wardDup(b)) throw E(409, 'Конфликт данных: запись уже существует или была изменена');
  db.wards.push(w); audit(u.id, 'WARD_CREATED', 'WARD', w.id); return created(vWard(w));
});
route('PUT', '/ward-statistics/(\\d+)', ['STATISTICIAN'], (req, u, m) => {
  const b = body(req, WARD), id = idOf(m), w = db.wards.find(w => w.id === id); if (!w) throw E(404, 'Статистика не найден');
  checkVersion(w.version, b.version);
  if (wardDup(b, id)) throw E(409, 'Конфликт данных: запись уже существует или была изменена');
  applyWard(w, b); w.version++; audit(u.id, 'WARD_UPDATED', 'WARD', id); return vWard(w);
});

/* отчёты */
const wardReport = q => {
  const year = +q.get('year'), qs = q.get('quarter'), quarter = qs == null || qs === '' ? null : +qs;
  if (!Number.isInteger(year) || (qs != null && qs !== '' && !Number.isInteger(quarter))) throw E(400, 'Некорректный запрос');
  if (year < 2000 || year > 2100 || (quarter != null && (quarter < 1 || quarter > 4))) throw E(400, 'Год: 2000–2100; квартал: 1–4');
  const m0 = quarter == null ? 0 : (quarter - 1) * 3, from = new Date(Date.UTC(year, m0, 1)), to = new Date(Date.UTC(year, m0 + (quarter == null ? 12 : 3), 0));
  const f = from.toISOString().slice(0, 10), t = to.toISOString().slice(0, 10);
  let s = 0, th = 0; db.wards.forEach(w => { if (w.statisticDate >= f && w.statisticDate <= t) { s += w.surgeryStudies; th += w.therapyStudies; } });
  const tot = s + th, p = n => tot ? Math.round(n * 10000 / tot) / 100 : 0;
  return { from: f, to: t, surgeryStudies: s, therapyStudies: th, totalStudies: tot, surgeryPercent: p(s), therapyPercent: p(th) };
};
const dailyReport = (q, u) => {
  const date = q.get('date'); if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw E(400, 'Некорректный запрос');
  const s = db.shifts.find(s => s.doctorId === u.id && s.workDate === date), entries = s ? db.entries.filter(e => e.shiftId === s.id).map(vEntry) : [];
  return { doctorId: u.id, date, entries, totalQuantity: entries.reduce((a, e) => a + e.quantity, 0), totalUnits: r2(entries.reduce((a, e) => a + e.totalUnits, 0)) };
};
const FMT = q => { const f = q.get('format'); if (f !== 'PDF' && f !== 'XLSX') throw E(400, 'Некорректный запрос'); return f; };
const file = (format, name) => ({ file: true, format, name: `${name}.${format === 'PDF' ? 'pdf' : 'xlsx'}` });
route('GET', '/reports/daily', ['DOCTOR'], (req, u) => dailyReport(req.q, u));
route('GET', '/reports/daily/export', ['DOCTOR'], (req, u) => { const f = FMT(req.q); const r = dailyReport(req.q, u); return file(f, 'daily-' + r.date); });
route('GET', '/reports/ward', ['STATISTICIAN', 'ADMIN'], req => wardReport(req.q));
route('GET', '/reports/ward/export', ['STATISTICIAN', 'ADMIN'], req => { const f = FMT(req.q); wardReport(req.q); return file(f, 'ward-' + req.q.get('year') + (req.q.get('quarter') ? '-q' + req.q.get('quarter') : '')); });

route('GET', '/audit', ['ADMIN'], req => pageOf([...db.audit].sort((a, b) => b.id - a.id), paging(req.q)));

/* ---------- HTTP ---------- */
/* ---------- чат: групповая рассылка (контракт — docs/CHAT_API.md) ----------
 * Участник «в сети», если делал запрос к чату за последние 20 с. Плюс три демонстрационных участника.
 * Отключить автоматические сообщения демо-участников: CHAT_BOTS=0.
 * Проверка ошибок: сообщение «/fail» → 503; больше 5 сообщений за 5 секунд → 429. */
const CHAT_BOTS = process.env.CHAT_BOTS !== '0';
const chat = { msgs: [], seq: 0, seen: new Map(), sent: new Map() };
const FAKE = [
  { id: 901, fullName: 'Лебедева Е.С.', role: 'DOCTOR', online: true },
  { id: 902, fullName: 'Петров И.А.', role: 'DOCTOR', online: false },
  { id: 903, fullName: 'Орлова М.В.', role: 'STATISTICIAN', online: true }
];
const vMsg = m => ({ id: m.id, senderId: m.senderId, senderName: m.senderName, senderRole: m.senderRole, text: m.text, sentAt: m.sentAt, type: 'MESSAGE' });
const chatPush = (f, text, at) => { const m = { id: ++chat.seq, senderId: f.id, senderName: f.fullName, senderRole: f.role, text, sentAt: at || new Date().toISOString() }; chat.msgs.push(m); return m; };
[[1500, 903, 'Коллеги, напоминаю: отчёт по отделениям до конца недели.'], [1490, 901, 'Приняла, подготовлю к четвергу.'], [210, 901, 'Добрый день! На ЭХО КГ завтра свободно окно в 11:00.'],
 [190, 903, 'Спасибо, записала.'], [45, 901, 'Аппарат №2 вернули с профилактики, можно работать.'], [12, 903, 'Принято.']]
  .forEach(([min, id, t]) => chatPush(FAKE.find(f => f.id === id), t, new Date(Date.now() - min * 60000).toISOString()));
const seen = u => chat.seen.set(u.id, Date.now());
route('GET', '/chat/messages', [], (req, u) => {
  seen(u);
  const lim = Math.min(100, Math.max(1, +req.q.get('limit') || 50)), after = +req.q.get('afterId') || 0, before = +req.q.get('beforeId') || 0;
  if (after) return { items: chat.msgs.filter(m => m.id > after).slice(0, lim).map(vMsg), hasMore: false };
  const pool = before ? chat.msgs.filter(m => m.id < before) : chat.msgs;
  return { items: pool.slice(-lim).map(vMsg), hasMore: pool.length > lim };
});
route('POST', '/chat/messages', [], (req, u) => {
  seen(u);
  const b = body(req, { text: [R.notBlank, R.size(0, 2000)] }), text = b.text.trim();
  if (text === '/fail') throw E(503, 'Сервис чата временно недоступен');
  const now = Date.now(), L = (chat.sent.get(u.id) || []).filter(t => now - t < 5000);
  if (L.length >= 5) throw E(429, 'Слишком часто. Подождите несколько секунд.');
  L.push(now); chat.sent.set(u.id, L);
  const m = chatPush({ id: u.id, fullName: u.fullName, role: u.role }, text);
  if (CHAT_BOTS && !text.startsWith('/')) setTimeout(() => chatPush(FAKE[2], ['Принято.', 'Спасибо, учту.', 'Поняла, передам коллегам.'][chat.seq % 3]), 3000);
  return created(vMsg(m));
});
route('GET', '/chat/participants', [], (req, u) => {
  seen(u);
  const real = db.users.filter(x => x.active).map(x => ({ id: x.id, fullName: x.fullName, role: x.role, online: Date.now() - (chat.seen.get(x.id) || 0) < 20000 }));
  return [...real, ...FAKE];
});
if (CHAT_BOTS) setInterval(() => chatPush(FAKE[Math.random() < .5 ? 0 : 2], ['Кто свободен на УЗИ БЦА?', 'Журнал за смену заполнила.', 'Нужна помощь с протоколом ЭЭГ.', 'Связь с лабораторией восстановлена.'][Math.floor(Math.random() * 4)]), 25000);

function send(res, cors, status, data, extra = {}) {
  const buf = data == null ? null : Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
  res.writeHead(status, { ...cors, ...(buf && !extra['Content-Type'] ? { 'Content-Type': 'application/json' } : {}), ...extra });
  res.end(buf);
}
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), origin = req.headers.origin, cors = {};
  if (origin) {
    if (!ORIGINS.includes(origin)) { res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Invalid CORS request'); }
    Object.assign(cors, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Content-Disposition, X-Request-Id', Vary: 'Origin' });
  }
  if (req.method === 'OPTIONS') return send(res, cors, 200, null, { 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '3600' });
  let raw = ''; req.on('data', c => raw += c); req.on('end', () => {
    const fail = e => {
      if (!(e instanceof HttpErr)) { console.error(e); e = E(500, 'Внутренняя ошибка сервера'); }
      send(res, cors, e.status, { timestamp: new Date().toISOString(), status: e.status, code: STATUS[e.status] || 'ERROR', message: e.message, path: url.pathname, fields: e.fields });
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
      if (raw) { try { req.json = JSON.parse(raw); } catch (e) { throw E(400, 'Некорректный запрос'); } }
      const out = r.fn(req, user, url.pathname.match(r.re));
      if (out === 204) return send(res, cors, 204, null);
      if (out && out.file) {
        const pdf = out.format === 'PDF';
        const bytes = pdf ? Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n') : Buffer.from('PK\x05\x06' + '\0'.repeat(18), 'binary');
        return send(res, cors, 200, bytes, { 'Content-Type': pdf ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${out.name}"` });
      }
      out && out.__st ? send(res, cors, out.__st, out.body) : send(res, cors, 200, out);
    } catch (e) { fail(e); }
  });
}).listen(PORT, () => console.log(`Mock API: http://localhost:${PORT}/api/v1  (CORS: ${ORIGINS.join(', ')})`));
