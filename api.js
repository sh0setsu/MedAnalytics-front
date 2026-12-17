'use strict';
/* ============================================================================
 * HTTP-клиент МедАналитика API (/api/v1).
 * Контракт взят из кода бэкенда (контроллеры + dto/Api.java), а не из API.md:
 *   • вход по email + паролю, ответ { accessToken, tokenType, expiresIn, user };
 *   • страницы: { items, page, size, totalElements, totalPages };
 *   • ошибки:   { status, code, message, path, fields: { поле: сообщение } };
 *   • сервер отклоняет JSON с лишними полями — тела запросов строго по DTO.
 * ========================================================================== */

const CFG = Object.assign({ apiBase: null, timeZone: 'Europe/Minsk' }, window.MEDCOMPLEX || {});

const API_ROOT = (() => {
  let b = CFG.apiBase;
  if (b == null) b = /^https?:$/.test(location.protocol) ? `${location.protocol}//${location.hostname}:8080` : 'http://localhost:8080';
  return String(b).replace(/\/+$/, '') + '/api/v1';
})();

/* ---------- Сессия: токен живёт только в sessionStorage (закрыл вкладку — вышел) ---------- */
const SESSION_KEY = 'medcomplex.session';
const Session = {
  mem: null,
  load() {
    try { const s = JSON.parse(sessionStorage.getItem(SESSION_KEY)); if (s && s.token && s.expiresAt > Date.now()) return (this.mem = s); } catch (e) { /* нет доступа к storage */ }
    return (this.mem && this.mem.expiresAt > Date.now()) ? this.mem : null;
  },
  save(s) { this.mem = s; try { sessionStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } },
  clear() { this.mem = null; try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ } }
};

class ApiError extends Error {
  constructor(status, message, fields) { super(message); this.name = 'ApiError'; this.status = status; this.fields = fields || {}; }
}

const HTTP_TEXT = {
  400: 'Некорректный запрос', 401: 'Требуется авторизация', 403: 'Недостаточно прав',
  404: 'Не найдено', 409: 'Конфликт данных', 413: 'Слишком большой запрос', 429: 'Слишком много запросов. Подождите немного и повторите.',
  500: 'Внутренняя ошибка сервера', 502: 'Сервер недоступен', 503: 'Сервер недоступен', 504: 'Сервер не отвечает'
};

let onUnauthorized = () => {};

async function request(method, path, o = {}) {
  const { query, body, form, blob = false, auth = true } = o;
  let url = API_ROOT + path;
  if (query) {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
    const s = p.toString();
    if (s) url += '?' + s;
  }
  const headers = { Accept: blob ? '*/*' : 'application/json' };
  if (auth) { const s = Session.load(); if (s) headers.Authorization = 'Bearer ' + s.token; }
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const lng = (typeof I18n !== 'undefined' && I18n.lang) ? I18n.lang : null; if (lng) headers['Accept-Language'] = lng;

  let res;
  try {
    res = await fetch(url, { method, headers, body: form ? form : (body === undefined ? undefined : JSON.stringify(body)) });
  } catch (e) {
    throw new ApiError(0, 'Нет связи с сервером (' + API_ROOT + '). Проверьте подключение, адрес в config.js и CORS_ORIGINS на сервере.');
  }

  if (!res.ok) {
    let data = null;
    try { data = await res.json(); } catch (e) { /* тело не JSON */ }
    // поля ошибок: { fields: {поле: текст} } (код бэкенда) или { fieldErrors: [{field, message}] } (API.md)
    let fields = data && data.fields;
    if (data && Array.isArray(data.fieldErrors) && data.fieldErrors.length) { fields = fields || {}; data.fieldErrors.forEach(x => { fields[x.field] = x.message; }); }
    const err = new ApiError(res.status, (data && data.message) || HTTP_TEXT[res.status] || 'Ошибка ' + res.status, fields);
    if (data && data.code) err.code = data.code;
    if (res.status === 401 && auth) onUnauthorized();
    throw err;
  }
  if (res.status === 204) return null;
  if (blob) {
    const cd = res.headers.get('Content-Disposition') || '';
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
    return { blob: await res.blob(), filename: m ? decodeURIComponent(m[1]) : null };
  }
  return res.json();
}

/* Собрать все страницы постраничного списка (size ≤ 100 по контракту). */
async function listAll(path, query = {}) {
  const out = [];
  for (let p = 0; ; p++) {
    const r = await request('GET', path, { query: { ...query, page: p, size: 100 } });
    out.push(...r.items);
    if (p + 1 >= r.totalPages || !r.items.length) return out;
  }
}

const Api = {
  set onUnauthorized(fn) { onUnauthorized = fn; },

  /* --- авторизация --- */
  login: (email, password) => request('POST', '/auth/login', { body: { email, password }, auth: false }),
  logout: () => request('POST', '/auth/logout'),
  me: () => request('GET', '/auth/me'),

  /* --- пользователи (ADMIN) --- */
  usersAll: () => listAll('/users'),
  userCreate: v => request('POST', '/users', { body: { email: v.email, fullName: v.fullName, password: v.password, role: v.role } }),
  userUpdate: (id, v) => request('PUT', '/users/' + id, { body: { email: v.email, fullName: v.fullName, role: v.role, active: v.active, version: v.version } }),
  userPassword: (id, password) => request('PUT', `/users/${id}/password`, { body: { password } }),

  /* --- справочник услуг (чтение — все, запись — ADMIN) --- */
  catalogAll: () => listAll('/catalog'),
  catalogCreate: v => request('POST', '/catalog', { body: { code: v.code, name: v.name, units: v.units, active: v.active } }),
  catalogUpdate: (id, v) => request('PUT', '/catalog/' + id, { body: { code: v.code, name: v.name, units: v.units, active: v.active, version: v.version } }),

  /* --- смены и записи врача (DOCTOR) --- */
  // Смены отсортированы по дате по убыванию — читаем страницы, пока не уйдём раньше minDate.
  async shiftsFrom(minDate) {
    const out = [];
    for (let p = 0; ; p++) {
      const r = await request('GET', '/shifts', { query: { page: p, size: 100 } });
      out.push(...r.items);
      if (p + 1 >= r.totalPages || !r.items.length || r.items[r.items.length - 1].date < minDate) return out;
    }
  },
  shiftOpen: () => request('POST', '/shifts'),
  shiftClose: id => request('POST', `/shifts/${id}/close`),
  entries: shiftId => request('GET', `/shifts/${shiftId}/entries`),
  entryAdd: (shiftId, catalogItemId, quantity) => request('POST', `/shifts/${shiftId}/entries`, { body: { catalogItemId, quantity } }),
  entryUpdate: (id, quantity, version) => request('PUT', '/entries/' + id, { body: { quantity, version } }),
  entryDelete: (id, version) => request('DELETE', '/entries/' + id, { query: { version } }),

  /* --- статистика отделений (STATISTICIAN пишет; STATISTICIAN и ADMIN читают) --- */
  wardList: (from, to) => request('GET', '/ward-statistics', { query: { from, to } }),
  wardCreate: v => request('POST', '/ward-statistics', { body: { date: v.date, department: v.department, surgeryStudies: v.surgeryStudies, therapyStudies: v.therapyStudies } }),
  wardUpdate: (id, v) => request('PUT', '/ward-statistics/' + id, { body: { date: v.date, department: v.department, surgeryStudies: v.surgeryStudies, therapyStudies: v.therapyStudies, version: v.version } }),

  /* --- отчёты --- */
  dailyReport: date => request('GET', '/reports/daily', { query: { date } }),
  dailyExport: (date, format) => request('GET', '/reports/daily/export', { query: { date, format }, blob: true }),
  wardReport: (year, quarter) => request('GET', '/reports/ward', { query: { year, quarter } }),
  wardExport: (year, quarter, format) => request('GET', '/reports/ward/export', { query: { year, quarter, format }, blob: true }),

  /* --- аудит (ADMIN) --- */
  audit: (page, size = 20) => request('GET', '/audit', { query: { page, size } }),

  /* --- чат (API.md «Чат»): список собеседников по REST, сообщения — по WebSocket (см. chat.js) --- */
  chatUsers: (page, size = 50) => request('GET', '/chat/users', { query: { page, size } }),

  /* --- лабораторный API (API.md «Лабораторный API») --- */
  labDepartments: () => request('GET', '/lab/departments'),
  labDepartmentCreate: name => request('POST', '/lab/departments', { body: { name } }),
  labAssign: (userId, departmentId) => request('PUT', `/lab/employees/${userId}/department`, { body: { departmentId } }),
  labItems: (kind, includeInactive) => request('GET', '/lab/items', { query: { kind, includeInactive: includeInactive ? 'true' : 'false' } }),
  labItemCreate: (kind, name) => request('POST', '/lab/items', { body: { kind, name } }),
  labItemActive: (id, active) => request('PUT', `/lab/items/${id}/active`, { query: { active: active ? 'true' : 'false' } }),
  labTemplates: () => request('GET', '/lab/templates'),
  labTemplateCreate: b => request('POST', '/lab/templates', { body: b }),
  labTemplateUpdate: (id, b) => request('PUT', '/lab/templates/' + id, { body: b }),
  labTemplateArchive: (id, version) => request('DELETE', '/lab/templates/' + id, { query: { version } }),
  labPatients: (q, page = 0, size = 50) => request('GET', '/lab/patients', { query: { q, page, size } }),
  labPatientCreate: b => request('POST', '/lab/patients', { body: b }),
  labStudies: (page = 0, size = 100) => request('GET', '/lab/studies', { query: { page, size } }),
  labStudyCreate: (templateId, patientId) => request('POST', '/lab/studies', { body: { templateId, patientId } }),
  labStudyComplete: (id, results) => request('POST', `/lab/studies/${id}/complete`, { body: { results } }),
  labStats: query => request('GET', '/lab/statistics', { query }),

  /* --- аккаунт: регистрация, подтверждение email, профиль, аватар, язык (docs/API_SPRINT_6_7.md) --- */
  register: b => request('POST', '/auth/register', { body: b, auth: false }),
  verifyEmail: token => request('POST', '/auth/verify-email', { body: { token }, auth: false }),
  resendVerification: email => request('POST', '/auth/resend-verification', { body: { email }, auth: false }),
  profile: () => request('GET', '/users/me'),
  profileUpdate: b => request('PUT', '/users/me', { body: b }),
  avatarUpload: file => { const f = new FormData(); f.append('file', file); return request('POST', '/users/me/avatar', { form: f }); },
  avatarDelete: () => request('DELETE', '/users/me/avatar'),
  avatarBlob: id => request('GET', `/users/${id}/avatar`, { blob: true }),
  setLanguage: language => request('PUT', '/users/me/language', { body: { language } }),

  /* --- поиск (docs/API_SPRINT_6_7.md) --- */
  search: query => request('GET', '/search', { query }),
  searchAuthors: () => request('GET', '/search/authors'),

  wsUrl: () => (CFG.chat && CFG.chat.wsUrl) || API_ROOT.replace(/^http/, 'ws').replace(/\/api\/v1$/, '') + '/ws/chat'
};
