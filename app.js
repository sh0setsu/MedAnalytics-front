'use strict';
/* ============================================================================
 * АРМ «МедАналитика» — ядро интерфейса поверх МедАналитика API (/api/v1).
 * Зависит от config.js, i18n.js, api.js и модулей: lab.js, account.js, search.js, chat.js.
 * Никаких сборщиков: открывается как статика (см. README).
 *
 * Роли бэкенда → разделы:
 *   DOCTOR       «Врач»          : шаблоны исследований, статистика отделения
 *   STATISTICIAN «Медсестра»     : исследования пациентов, пациенты, статистика отделения
 *   ADMIN        «Администратор» : сотрудники, отделения, справочники, статистика, журнал действий
 *   все роли                     : чат (общий и личный), личный кабинет, поиск
 * Доступ проверяется дважды: маршрут чужой роли недоступен в интерфейсе (render), а сервер всё равно вернёт 403.
 * ========================================================================== */


const ROLE = { DOCTOR: { key: 'doctor', label: 'Врач' }, STATISTICIAN: { key: 'nurse', label: 'Медсестра' }, ADMIN: { key: 'admin', label: 'Администратор' } };
const COMMON = ['profile', 'search'];            // маршруты, доступные любой роли
const TABS = {
  doctor: [['doctor', 'Шаблоны'], ['doctor-stats', 'Статистика'], ['doctor-chat', 'Чат']],
  nurse: [['nurse', 'Исследования'], ['nurse-patients', 'Пациенты'], ['nurse-stats', 'Статистика'], ['nurse-chat', 'Чат']],
  admin: [['admin', 'Сотрудники'], ['admin-lab', 'Отделения'], ['admin-items', 'Справочники'], ['admin-stats', 'Статистика'], ['admin-log', 'Журнал действий'], ['admin-chat', 'Чат']]
};
const TITLE = { doctor: 'АРМ Врача — шаблоны исследований', nurse: 'АРМ Медсестры — исследования пациентов', admin: 'АРМ Администратора — сотрудники и справочники' };
const ACT = {
  LOGIN: 'Вход в систему', LOGOUT_ALL_SESSIONS: 'Выход (все сессии завершены)',
  USER_CREATED: 'Создан сотрудник', USER_UPDATED: 'Изменён сотрудник', USER_DEACTIVATED: 'Сотрудник деактивирован', PASSWORD_CHANGED: 'Сменён пароль'
};
const ENT = { USER: 'Сотрудник', TEMPLATE: 'Шаблон', STUDY: 'Исследование', PATIENT: 'Пациент', DEPARTMENT: 'Отделение', LAB_ITEM: 'Справочник' };

/* ---------------------------------- состояние ---------------------------------- */
let SES = Session.load();                       // { token, expiresAt, user }
const ui = { route: null, loading: false, error: null, pending: false, modal: null, loginErr: '', loginEmail: '', loginBusy: false, loginFe: null, ap: 0, hq: new URLSearchParams() };
const D = { users: [], audit: null };
const MODS = [Lab, Account, Search, Chat];     // модули: { views, loaders, actions, modals, ok, pub }

/* ---------------------------------- утилиты UI ---------------------------------- */
const opts = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
function toast(t, bad) {
  document.querySelectorAll('.toast').forEach(e => e.remove());
  const e = document.createElement('div');
  e.className = 'toast' + (bad ? ' bad' : ''); e.setAttribute('role', bad ? 'alert' : 'status'); e.textContent = I18n.t(t);
  document.body.append(e); setTimeout(() => e.remove(), bad ? 5500 : 2200);
}
const busy = on => document.body.classList.toggle('busy', !!on);
const badge = (t, k) => `<span class="badge ${k || ''}">${esc(t)}</span>`;
const userName = id => { if (id == null) return 'Система'; const u = D.users.find(u => u.id === id); return u ? u.fullName : '№' + id; };
const isSelf = u => SES && SES.user.id === u.id;
function saveBlob(blob, name) {
  const u = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = u; a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
const roleKey = route => COMMON.includes(route) ? ROLE[SES.user.role].key : route.split('-')[0];

/* ------------------------------------ оболочка ------------------------------------ */
function shell(route, main, foot) {
  const k = roleKey(route);
  return `<header class="bar ${k}"><b>${TITLE[k]}</b><span class="sp"></span>${Search.form()}${I18n.switcher()}`
    + `<a class="me" href="#profile" title="Личный кабинет" aria-label="Личный кабинет"${route === 'profile' ? ' aria-current="page"' : ''}>${Avatar.html(SES.user.id, SES.user.fullName, 28)}<span class="who">${esc(SES.user.fullName)}</span></a>`
    + `<button class="btn sec sm" data-act="logout">Выход</button></header>`
    + `<nav class="tabs" aria-label="Разделы">${TABS[k].map(x => `<a href="#${x[0]}"${x[0] === route ? ' aria-current="page"' : ''}>${x[1]}${x[0].endsWith('-chat') ? '<span class="nbadge" id="chat-nb" hidden></span>' : ''}</a>`).join('')}</nav>`
    + `<main>${main}</main>` + (foot ? `<footer class="foot">${foot}</footer>` : '');
}

function vLogin() {
  const fe = ui.loginFe || {};
  return `<div class="lgw"><div class="lg-top">${I18n.switcher()}</div><form class="login" data-form="login" novalidate><h1>Авторизация в медицинском комплексе</h1><p class="mu">Введите рабочий email и пароль.</p>`
    + (ui.loginErr ? `<div class="alert" role="alert">${esc(ui.loginErr)}</div>` : '')
    + (ui.loginUnverified ? `<button class="btn sec sm" type="button" data-act="resend" data-email="${esc(ui.loginEmail)}">Отправить письмо ещё раз</button>` : '')
    + (location.protocol === 'file:' ? `<div class="alert" role="alert">Страница открыта как файл — браузер заблокирует запросы к серверу. Запустите локальный сервер (см. README).</div>` : '')
    + `<label class="fld${fe.email ? ' has-err' : ''}">Email<input id="lg-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" value="${esc(ui.loginEmail)}"${fe.email ? ' aria-invalid="true" aria-describedby="lg-email-e"' : ''}>${fe.email ? `<span class="err" id="lg-email-e">${esc(fe.email)}</span>` : ''}</label>`
    + `<label class="fld${fe.pass ? ' has-err' : ''}">Пароль<input id="lg-pass" type="password" autocomplete="current-password"${fe.pass ? ' aria-invalid="true" aria-describedby="lg-pass-e"' : ''}>${fe.pass ? `<span class="err" id="lg-pass-e">${esc(fe.pass)}</span>` : ''}</label>`
    + `<button class="btn" type="submit"${ui.loginBusy ? ' disabled' : ''}>${ui.loginBusy ? 'Вход…' : 'Войти в систему'}</button>`
    + `<p class="mu center">Нет учётной записи? <a href="#register">Зарегистрироваться</a></p></form></div>`;
}

/* ------------------------------------ сотрудники и аудит (ADMIN) ------------------------------------ */
function vUsers() {
  const q = (ui.uq || '').trim().toLowerCase(), rf = ui.urole || '', sf = ui.ustate || '';
  const L = D.users.filter(u => (!q || (u.fullName + ' ' + u.email).toLowerCase().includes(q)) && (!rf || u.role === rf) && (!sf || (sf === 'on') === u.active));
  const rows = L.map(u => {
    const me = isSelf(u);
    return `<tr><td class="n"><b>${esc(u.fullName)}</b>${me ? ' <span class="bdg">вы</span>' : ''}<span class="sub">${esc(u.email)}</span></td>`
      + `<td data-l="Роль"><select data-act="urole" data-id="${u.id}" aria-label="Роль: ${esc(u.fullName)}"${me ? ' disabled title="Нельзя изменить собственную роль"' : ''}>${opts(Object.entries(ROLE).map(([k, v]) => [k, v.label]), u.role)}</select></td>`
      + `<td data-l="Доступ">${u.active ? badge('Активен', 'ok') : badge('Отключён', 'off')}</td>`
      + `<td data-l="Действия" class="acts-c"><button class="btn sec sm" data-act="uedit" data-id="${u.id}">Изменить</button><button class="btn sec sm" data-act="upwd" data-id="${u.id}">Пароль</button><button class="btn sm ${u.active ? 'sec' : ''}" data-act="uon" data-id="${u.id}"${me ? ' disabled title="Нельзя отключить себя"' : ''}>${u.active ? 'Отключить' : 'Включить'}</button></td></tr>`;
  }).join('');
  return [`<div class="row filters"><input data-act="usrch" type="search" placeholder="Поиск по имени или email" aria-label="Поиск сотрудников" value="${esc(ui.uq || '')}">`
    + `<select data-act="ufrole" aria-label="Фильтр по роли">${opts([['', 'Все роли']].concat(Object.entries(ROLE).map(([k, v]) => [k, v.label])), rf)}</select>`
    + `<select data-act="ufstate" aria-label="Фильтр по доступу">${opts([['', 'Любой доступ'], ['on', 'Активные'], ['off', 'Отключённые']], sf)}</select>`
    + `<span class="sp"></span><button class="btn" data-act="uadd">Добавить сотрудника</button></div>`
    + `<div class="card"><table class="rt"><thead><tr><th>Сотрудник</th><th>Роль</th><th>Доступ</th><th>Действия</th></tr></thead><tbody id="ub">${rows || `<tr><td class="empty n" colspan="4">Сотрудники не найдены. Измените фильтры.</td></tr>`}</tbody></table></div>`, ''];
}
function vAudit() {
  const P = D.audit, L = P.items;
  const pager = P.totalPages > 1 ? `<div class="pager"><button class="btn sec sm" data-act="aprev"${P.page <= 0 ? ' disabled' : ''}>← Назад</button><span class="mu">Страница ${P.page + 1} из ${P.totalPages}</span><button class="btn sec sm" data-act="anext"${P.page + 1 >= P.totalPages ? ' disabled' : ''}>Вперёд →</button></div>` : '';
  return [L.length ? `<div class="card"><table class="rt"><thead><tr><th>Время</th><th>Сотрудник</th><th>Действие</th><th>Объект</th></tr></thead><tbody>${L.map(l => `<tr><td data-l="Время">${esc(dtm(l.occurredAt))}</td><td data-l="Сотрудник">${esc(userName(l.actorId))}</td><td data-l="Действие">${esc(ACT[l.action] || l.action)}</td><td data-l="Объект">${esc(ENT[l.entityType] || l.entityType)}${l.entityId != null ? ' №' + l.entityId : ''}</td></tr>`).join('')}</tbody></table>${pager}</div>`
    : `<p class="empty">Действий пока нет. Здесь появятся входы, правки шаблонов, исследования и изменения сотрудников.</p>`, ''];
}

/* ------------------------------- таблицы маршрутов и загрузка ------------------------------- */
const V = { admin: vUsers, 'admin-log': vAudit };
const LOAD = {
  admin: async () => { D.users = await listAll('/users'); },
  'admin-log': async () => { const [a, u] = await Promise.all([Api.audit(ui.ap), listAll('/users')]); D.audit = a; D.users = u; }
};
const PUB = {};                                // публичные маршруты (register, verify-email)
const A = {};                                  // действия (data-act)
const MODALS = {};                             // окна: k → (t, v, e) => html
const OKS = {};                                // отправка окон: k → t => …

let seq = 0;
/* Страница ошибки загрузки: 403 / 404 / 5xx / нет связи. Объясняет, что случилось и что делать. */
function errPage(e) {
  const s = e.status;
  const m = s === 0 ? ['!', 'Нет связи с сервером', 'Проверьте подключение к сети и адрес сервера в config.js. Введённые данные не потеряны — повторите попытку.']
    : s === 403 ? ['403', 'Недостаточно прав', 'У вашей роли нет доступа к этому разделу. Обратитесь к администратору.']
    : s === 404 ? ['404', 'Не найдено', e.message || 'Запрошенные данные не найдены.']
    : s >= 500 ? [String(s), 'Сервер не смог обработать запрос', 'Это не ваша ошибка. Повторите попытку через минуту; если ошибка повторяется — сообщите администратору.']
    : ['!', 'Не удалось загрузить данные', e.message];
  return `<div class="errpage" role="alert"><div class="code">${esc(m[0])}</div><h1>${esc(m[1])}</h1><p class="mu">${esc(m[2])}</p><div class="acts"><button class="btn" data-act="retry">Повторить</button><button class="btn sec" data-act="home">На главную</button></div></div>`;
}
function paint() {
  const pub = PUB[ui.route];
  if (!SES || pub) {
    $('#app').innerHTML = (pub && (!SES || pub.always) ? pub.view() : vLogin()) + '<div id="modal"></div>';
    I18n.apply($('#app')); return;
  }
  let html;
  if (ui.loading) html = shell(ui.route, `<p class="empty" role="status"><span class="spin"></span>Загрузка…</p>`);
  else if (ui.error) html = shell(ui.route, errPage(ui.error));
  else { const [m, f] = V[ui.route](); html = shell(ui.route, m, f); }
  const chat = /-chat$/.test(ui.route || '');
  document.documentElement.classList.toggle('is-chat', chat);
  $('#app').innerHTML = html + '<div id="modal"></div>';
  if (chat && !ui.loading && !ui.error) Chat.mounted();
  if (ui.modal) showModal(); else { I18n.apply($('#app')); Avatar.scan($('#app')); }
  Chat.badge();
}
async function load(fn, o = {}) {
  const my = ++seq;
  if (!o.silent) { ui.loading = true; ui.error = null; paint(); } else busy(true);
  try { if (fn) await fn(); if (my === seq) ui.error = null; }
  catch (e) { if (!SES) return; if (my === seq) ui.error = e; }
  if (my !== seq) return;
  ui.loading = false; busy(false); paint();
}
function render() {
  const [r, qs] = location.hash.slice(1).split('?'); ui.hq = new URLSearchParams(qs || '');
  const pub = PUB[r];
  if (pub && (!SES || pub.always)) { ui.route = r; ui.loading = false; ui.error = null; if (pub.load) pub.load(); paint(); return; }
  if (!SES) { ui.route = null; if (location.hash !== '#login') { location.replace('#login'); return; } paint(); return; }
  const k = ROLE[SES.user.role].key;
  if (!V[r] || !(COMMON.includes(r) || r.split('-')[0] === k)) { location.replace('#' + k); return; }
  Chat.ensure();
  if (ui.route !== r) { ui.route = r; ui.modal = null; ui.ap = 0; }
  load(LOAD[r]);
}
function startSession(r) {
  SES = { token: r.accessToken, expiresAt: Date.now() + r.expiresIn * 1000 - 5000, user: r.user };
  Session.save(SES); I18n.afterLogin(r.user); Avatar.reset();
  Object.assign(ui, { route: null, loginFe: null, loginErr: '', loginUnverified: false, loginBusy: false, modal: null });
  const h = '#' + ROLE[r.user.role].key;
  if (location.hash === h) render(); else location.hash = h;
}
function endSession(msg) {
  Chat.stop(); Session.clear(); SES = null; seq++; busy(false); Avatar.reset();
  Object.assign(ui, { route: null, loginFe: null, loginErr: msg || '', loginUnverified: false, loginBusy: false, modal: null, loading: false, pending: false });
  if (location.hash === '#login') render(); else location.hash = 'login';
}
Api.onUnauthorized = () => { if (SES) endSession('Сессия истекла или была завершена. Войдите снова.'); };

async function doLogin() {
  if (ui.loginBusy) return;
  const email = $('#lg-email').value.trim(), pw = $('#lg-pass').value;
  ui.loginEmail = email; ui.loginUnverified = false;
  const fe = {};
  if (!email) fe.email = 'Введите email'; else if (!EMAIL_RE.test(email)) fe.email = 'Email указан неверно. Пример: name@clinic.by';
  if (!pw) fe.pass = 'Введите пароль';
  if (fe.email || fe.pass) { ui.loginFe = fe; ui.loginErr = ''; paint(); const f = $(fe.email ? '#lg-email' : '#lg-pass'); if (f) f.focus(); return; }
  ui.loginBusy = true; ui.loginErr = ''; ui.loginFe = null; paint();
  try {
    const r = await Api.login(email, pw);
    if (!ROLE[r.user.role]) throw new ApiError(0, 'Неизвестная роль пользователя: ' + r.user.role);
    startSession(r);
  } catch (e) {
    ui.loginBusy = false;
    if (e.status === 401) { ui.loginErr = 'Неверный email или пароль.'; ui.loginFe = { pass: 'Проверьте пароль, раскладку клавиатуры и Caps Lock' }; }
    else if (e.status === 0) ui.loginErr = 'Нет связи с сервером. Проверьте подключение к сети и попробуйте снова.';
    else if (e.code === 'EMAIL_NOT_VERIFIED') { ui.loginErr = e.message; ui.loginUnverified = true; }
    else { ui.loginErr = e.message; ui.loginFe = e.fields && (e.fields.email || e.fields.password) ? { email: e.fields.email, pass: e.fields.password } : null; }
    paint();
    const f = $(ui.loginFe && ui.loginFe.email ? '#lg-email' : '#lg-pass'); if (f) f.focus();
  }
}

/* -------------------------------------- модальные окна -------------------------------------- */
const wrap = (h, b, a, form) => `<div class="ov" data-act="ovl"><div class="md" role="dialog" aria-modal="true" aria-label="${esc(h)}"><h2>${esc(h)}</h2>${form ? `<form data-form="modal" novalidate>${b}<div class="acts">${a}</div></form>` : `${b}<div class="acts">${a}</div>`}</div></div>`;
const fld = (label, input, key, e, note) => `<label class="fld${e && e[key] ? ' has-err' : ''}">${label}${input}${note ? `<span class="note">${note}</span>` : ''}${e && e[key] ? `<span class="err">${esc(e[key])}</span>` : ''}</label>`;
const fatal = e => e && e._ ? `<div class="alert" role="alert">${esc(e._)}</div>` : '';
const okBtn = (t, label) => `<button class="btn" type="submit"${t.busy ? ' disabled' : ''}>${t.busy ? 'Подождите…' : label}</button>`;
const cancelBtn = t => `<button class="btn sec" type="button" data-act="close"${t.busy ? ' disabled' : ''}>Отмена</button>`;

Object.assign(MODALS, {
  confirm: t => wrap(t.title, `<p class="mu">${esc(t.text)}</p>`, `<button class="btn sec" data-act="close">Отмена</button><button class="btn${t.danger ? ' sol' : ''}" data-act="cok">${esc(t.ok || 'Да')}</button>`),
  user: (t, v, e) => {
    const me = t.mode === 'edit' && SES.user.id === t.id;
    return wrap(t.mode === 'add' ? 'Новый сотрудник' : 'Редактирование сотрудника', fatal(e)
      + fld('ФИО', `<input id="f-fullName" value="${esc(v.fullName)}" maxlength="200" autocomplete="off">`, 'fullName', e)
      + fld('Email (логин)', `<input id="f-email" type="email" value="${esc(v.email)}" maxlength="254" autocomplete="off" autocapitalize="off">`, 'email', e)
      + fld('Роль', `<select id="f-role"${me ? ' disabled' : ''}>${opts(Object.entries(ROLE).map(([k, r]) => [k, r.label]), v.role)}</select>`, 'role', e, me ? 'Свою роль изменить нельзя' : '')
      + (t.mode === 'add' ? fld('Пароль', `<div class="inl"><input id="f-password" value="${esc(v.password)}" autocomplete="new-password" spellcheck="false"><button class="btn sec" type="button" data-act="gen">Создать</button></div>`, 'password', e, 'От 12 до 72 символов: латиница, цифры, знаки') : ''),
      cancelBtn(t) + okBtn(t, t.mode === 'add' ? 'Создать' : 'Сохранить'), true);
  },
  pwd: (t, v, e) => wrap('Новый пароль', fatal(e) + `<p class="mu">Сотрудник: <b data-notr>${esc(t.name)}</b>. После смены пароля все его сеансы будут завершены.</p>`
    + fld('Пароль', `<div class="inl"><input id="f-password" value="${esc(v.password)}" autocomplete="new-password" spellcheck="false"><button class="btn sec" type="button" data-act="gen">Создать</button></div>`, 'password', e, 'От 12 до 72 символов: латиница, цифры, знаки'),
    cancelBtn(t) + okBtn(t, 'Сменить пароль'), true)
});
function mHTML() { const t = ui.modal; if (!t) return ''; const f = MODALS[t.k]; return f ? f(t, t.v || {}, t.err || {}) : ''; }
function showModal() {
  $('#modal').innerHTML = mHTML(); I18n.apply($('#modal'));
  const t = ui.modal; if (!t) return;
  const bad = t.err && Object.keys(t.err).find(k => k !== '_');
  const f = (bad && $('#f-' + bad)) || $('#modal input:not([type=hidden]),#modal select,#modal textarea') || $('#modal .btn');
  if (f) f.focus();
}
const askConfirm = o => new Promise(res => { ui.modal = Object.assign({ k: 'confirm', res }, o); showModal(); });

/* Выполнить действие над сервером; после него (даже при ошибке — версии/конфликты) перечитать данные экрана. */
async function act(fn, okMsg) {
  if (ui.pending) return false;
  ui.pending = true; busy(true);
  let ok = false;
  try { await fn(); ok = true; if (okMsg) toast(okMsg); }
  catch (e) { if (!SES) return false; toast(e.message, true); }
  ui.pending = false;
  if (SES) await load(LOAD[ui.route], { silent: true });
  return ok;
}
/* Отправка формы в окне: проверка на клиенте → запрос → разбор ошибок сервера по полям. */
async function submit(t, check, call, okMsg) {
  const err = check(t.v); t.err = err;
  if (Object.keys(err).length) return showModal();
  t.busy = true; showModal();
  try {
    await call(t.v);
    ui.modal = null; showModal(); toast(okMsg);
    await load(LOAD[ui.route], { silent: true });
  } catch (e) {
    if (!SES) return;
    t.busy = false; t.err = Object.assign({}, e.fields || {});
    if (!Object.keys(t.err).length || e.status !== 400) t.err._ = e.message;
    if (e.status === 409) {
      // конфликт версий/дубль: перечитываем данные, иначе повторное сохранение снова даст 409
      showModal();
      await load(LOAD[ui.route], { silent: true });
      if (t.sync) t.sync(t);
      t.err._ += ' Данные на экране обновлены — проверьте значения и сохраните ещё раз.';
    }
    showModal();
  }
}
const val = id => { const e = $('#f-' + id); return e ? e.value : ''; };
const randPass = () => {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789-_!#', b = new Uint32Array(16);
  crypto.getRandomValues(b); return Array.from(b, x => a[x % a.length]).join('');
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const checkPass = (p, e) => { if (p.length < 12 || p.length > 72) e.password = 'От 12 до 72 символов'; else if (!/^[\x20-\x7E]+$/.test(p)) e.password = 'Только латиница, цифры и знаки (печатные ASCII)'; };

/* --------------------------------------- действия --------------------------------------- */
Object.assign(A, {
  async logout() { try { await Api.logout(); } catch (e) { /* токен мог истечь — это не мешает выйти */ } endSession(); },
  retry() { load(LOAD[ui.route]); },
  home() { location.hash = '#' + ROLE[SES.user.role].key; },
  lang(t) { I18n.set(t.value); },
  close() { const m = ui.modal; if (m && m.busy) return; ui.modal = null; showModal(); if (m && m.res) m.res(false); },
  cok() { const m = ui.modal; ui.modal = null; showModal(); if (m && m.res) m.res(true); },
  ovl(t, e) { if (e.target === t) A.close(); },
  gen() { const f = $('#f-password'); if (f) { f.value = randPass(); f.focus(); } },
  ok() { const t = ui.modal; if (!t || t.busy) return; (OKS[t.k] || (() => { }))(t); },
  print() { try { window.print(); } catch (e) { toast('Печать недоступна в этом окне', true); } },

  /* --- сотрудники --- */
  usrch(t) { ui.uq = t.value; const b = $('#ub'); const [m] = vUsers(); const tmp = document.createElement('div'); tmp.innerHTML = m; b.innerHTML = tmp.querySelector('#ub').innerHTML; I18n.apply(b); },
  ufrole(t) { ui.urole = t.value; paint(); },
  ufstate(t) { ui.ustate = t.value; paint(); },
  uadd() { ui.modal = { k: 'user', mode: 'add', v: { fullName: '', email: '', role: 'DOCTOR', password: '' } }; showModal(); },
  uedit(t) {
    const u = D.users.find(u => u.id == t.dataset.id); if (!u) return;
    ui.modal = { k: 'user', mode: 'edit', id: u.id, version: u.version, v: { fullName: u.fullName, email: u.email, role: u.role, password: '' }, sync: m => { const x = D.users.find(y => y.id === m.id); if (x) m.version = x.version; } }; showModal();
  },
  upwd(t) { const u = D.users.find(u => u.id == t.dataset.id); if (u) { ui.modal = { k: 'pwd', id: u.id, name: u.fullName, v: { password: '' } }; showModal(); } },
  urole(t) {
    const u = D.users.find(u => u.id == t.dataset.id); if (!u || u.role === t.value) return;
    return act(() => Api.userUpdate(u.id, { ...u, role: t.value }), 'Роль обновлена — сотруднику потребуется войти заново');
  },
  async uon(t) {
    const u = D.users.find(u => u.id == t.dataset.id); if (!u) return;
    if (u.active && !(await askConfirm({ title: 'Отключить доступ?', text: `${u.fullName} больше не сможет войти в систему. Текущие сеансы будут завершены.`, ok: 'Отключить', danger: true }))) return;
    return act(() => Api.userUpdate(u.id, { ...u, active: !u.active }), u.active ? 'Доступ отключён' : 'Доступ включён');
  },
  /* --- аудит --- */
  aprev() { if (ui.ap > 0) { ui.ap--; return load(LOAD[ui.route], { silent: true }); } },
  anext() { ui.ap++; return load(LOAD[ui.route], { silent: true }); }
});
Object.assign(OKS, {
  user(t) {
    const me = t.mode === 'edit' && SES.user.id === t.id;
    t.v = { fullName: val('fullName').trim(), email: val('email').trim(), role: me ? t.v.role : val('role'), password: t.mode === 'add' ? val('password') : '' };
    return submit(t, v => {
      const e = {};
      if (!v.fullName) e.fullName = 'Введите ФИО'; else if (v.fullName.length > 200) e.fullName = 'Не длиннее 200 символов';
      if (!EMAIL_RE.test(v.email) || v.email.length > 254) e.email = 'Введите корректный email';
      if (t.mode === 'add') checkPass(v.password, e);
      return e;
    }, v => t.mode === 'add' ? Api.userCreate(v) : Api.userUpdate(t.id, { ...v, active: D.users.find(u => u.id === t.id).active, version: t.version }),
      t.mode === 'add' ? 'Сотрудник создан' : 'Изменения сохранены');
  },
  pwd(t) {
    t.v = { password: val('password') };
    return submit(t, v => { const e = {}; checkPass(v.password, e); return e; }, v => Api.userPassword(t.id, v.password), 'Пароль изменён');
  }
});

/* ------------------------- подключение модулей (маршруты, действия, окна) ------------------------- */
MODS.forEach(m => {
  Object.assign(V, m.views); Object.assign(LOAD, m.loaders); Object.assign(A, m.actions);
  Object.assign(MODALS, m.modals); Object.assign(OKS, m.ok); Object.assign(PUB, m.pub);
});

/* ------------------------------------ события ------------------------------------ */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t || /^(SELECT|INPUT|TEXTAREA)$/.test(t.tagName)) return;
  const f = A[t.dataset.act]; if (f) f(t, e);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (/^(SELECT|INPUT)$/.test(t.tagName) && t.dataset.act && A[t.dataset.act]) A[t.dataset.act](t, e);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.tagName === 'INPUT' && t.dataset.act === 'usrch') A.usrch(t);
  else if (t.dataset.live && A[t.dataset.live]) A[t.dataset.live](t, e);     // «живые» поля модулей (поиск, пересчёт)
});
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const k = f.dataset.form;
  if (k === 'login') doLogin(); else if (k === 'chat') Chat.send(); else if (k === 'modal') A.ok();
  else if (A['form-' + k]) A['form-' + k](f, e);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && ui.modal) A.close(); });
addEventListener('hashchange', render);
setInterval(() => { if (SES && SES.expiresAt <= Date.now()) endSession('Сессия истекла. Войдите снова.'); }, 15000);

['medcomplex.v1'].forEach(k => { try { localStorage.removeItem(k); } catch (e) { /* старые данные прототипа не нужны */ } });
render();
