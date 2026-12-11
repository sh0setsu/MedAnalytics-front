'use strict';
/* ============================================================================
 * АРМ «Мед. комплекс» — интерфейс поверх МедАналитика API.
 * Зависит от config.js и api.js. Никаких сборщиков: открывается как статика.
 *
 * Роли бэкенда → экраны:
 *   DOCTOR       → «Врач»         : смена, дневной журнал У.Е., итоги месяца
 *   STATISTICIAN → «Медсестра»    : статистика отделений, сводный отчёт, экспорт
 *   ADMIN        → «Администратор»: справочник услуг, сотрудники, отчёт, аудит
 * ========================================================================== */

const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round(n * 100) / 100;
const fmt = n => String(r2(n)).replace('.', ',');
const pct = x => (Math.round(x * 100) / 100).toFixed(2).replace('.', ',') + '%';
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const dim = (y, m) => new Date(y, m + 1, 0).getDate();
const dmy = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
const tm = s => new Date(s).toLocaleTimeString('ru-RU', { timeZone: CFG.timeZone, hour: '2-digit', minute: '2-digit' });
const dtm = s => new Date(s).toLocaleString('ru-RU', { timeZone: CFG.timeZone });
/* «Сегодня» по часовому поясу учреждения — именно по нему сервер решает, можно ли править смену. */
function todayISO() {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}`;
}

const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const PERIODS = [['', 'Весь год'], ['1', 'I квартал'], ['2', 'II квартал'], ['3', 'III квартал'], ['4', 'IV квартал']];
const ROLE = { DOCTOR: { key: 'doctor', label: 'Врач' }, STATISTICIAN: { key: 'nurse', label: 'Медсестра' }, ADMIN: { key: 'admin', label: 'Администратор' } };
const TABS = {
  doctor: [['doctor', 'Журнал'], ['doctor-month', 'Итоги месяца'], ['doctor-chat', 'Чат']],
  nurse: [['nurse', 'Сводный отчёт'], ['nurse-ward', 'Статистика отделений'], ['nurse-chat', 'Чат']],
  admin: [['admin', 'Справочник'], ['admin-users', 'Сотрудники'], ['admin-stats', 'Отчёт'], ['admin-log', 'Журнал действий'], ['admin-chat', 'Чат']]
};
const TITLE = { doctor: 'АРМ Врача — журнал исследований и У.Е.', nurse: 'АРМ Медсестры — сводный отчёт', admin: 'АРМ Администратора — справочник и доступ' };
const ACT = {
  LOGIN: 'Вход в систему', LOGOUT_ALL_SESSIONS: 'Выход (все сессии завершены)',
  USER_CREATED: 'Создан сотрудник', USER_UPDATED: 'Изменён сотрудник', USER_DEACTIVATED: 'Сотрудник деактивирован', PASSWORD_CHANGED: 'Сменён пароль',
  SHIFT_OPENED: 'Открыта смена', SHIFT_CLOSED: 'Закрыта смена',
  ENTRY_CREATED: 'Добавлена запись журнала', ENTRY_UPDATED: 'Изменена запись журнала', ENTRY_DELETED: 'Удалена запись журнала',
  WARD_CREATED: 'Добавлена статистика отделения', WARD_UPDATED: 'Изменена статистика отделения',
  CATALOG_CREATED: 'Добавлена услуга справочника', CATALOG_UPDATED: 'Изменена услуга справочника'
};
const ENT = { USER: 'Сотрудник', SHIFT: 'Смена', ENTRY: 'Запись журнала', WARD: 'Статистика', CATALOG: 'Справочник' };

/* ---------------------------------- состояние ---------------------------------- */
let SES = Session.load();                       // { token, expiresAt, user }
const T0 = todayISO();
const ui = {
  route: null, loading: false, error: null, pending: false, dirty: false, draft: {},
  y: +T0.slice(0, 4), m: +T0.slice(5, 7) - 1, d: +T0.slice(8, 10),      // выбранный день журнала
  ry: +T0.slice(0, 4), rq: '',                                           // период сводного отчёта
  from: iso(+T0.slice(0, 4), +T0.slice(5, 7) - 1, 1), to: T0, rangeErr: '', // диапазон статистики отделений
  s: '', sf: '', sel: null, ap: 0, modal: null,
  loginErr: '', loginEmail: '', loginBusy: false
};
const D = { catalog: [], shifts: [], entries: [], month: [], report: null, ward: [], users: [], audit: null };

/* ---------------------------------- утилиты UI ---------------------------------- */
const opts = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(l)}</option>`).join('');
const monthSel = () => `<select data-act="month" aria-label="Месяц">${opts(MONTHS.map((n, i) => [i, n]), ui.m)}</select>`;
const yearSel = (act, cur, back = 3) => {
  const cy = +T0.slice(0, 4), a = Math.min(cy - back, cur), l = [];
  for (let y = cy; y >= a; y--) l.push([y, y]);
  return `<select data-act="${act}" aria-label="Год">${opts(l, cur)}</select>`;
};
function toast(t, bad) {
  document.querySelectorAll('.toast').forEach(e => e.remove());
  const e = document.createElement('div');
  e.className = 'toast' + (bad ? ' bad' : ''); e.setAttribute('role', bad ? 'alert' : 'status'); e.textContent = t;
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
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/* ------------------------------------ оболочка ------------------------------------ */
function shell(route, main, foot) {
  const k = route.split('-')[0];
  return `<header class="bar ${k}"><b>${TITLE[k]}</b><span class="sp"></span><span class="who">${esc(SES.user.fullName)}</span><button class="btn sec sm" data-act="logout">Выход</button></header>`
    + `<nav class="tabs" aria-label="Разделы">${TABS[k].map(x => `<a href="#${x[0]}"${x[0] === route ? ' aria-current="page"' : ''}>${x[1]}</a>`).join('')}</nav>`
    + `<main>${main}</main>` + (foot ? `<footer class="foot">${foot}</footer>` : '');
}

function vLogin() {
  const fe = ui.loginFe || {};
  return `<div class="lgw"><form class="login" data-form="login" novalidate><h1>Авторизация в медицинском комплексе</h1><p class="mu">Введите рабочий email и пароль.</p>`
    + (ui.loginErr ? `<div class="alert" role="alert">${esc(ui.loginErr)}</div>` : '')
    + (location.protocol === 'file:' ? `<div class="alert" role="alert">Страница открыта как файл — браузер заблокирует запросы к серверу. Запустите локальный сервер (см. README).</div>` : '')
    + `<label class="fld${fe.email ? ' has-err' : ''}">Email<input id="lg-email" type="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" value="${esc(ui.loginEmail)}"${fe.email ? ' aria-invalid="true" aria-describedby="lg-email-e"' : ''}>${fe.email ? `<span class="err" id="lg-email-e">${esc(fe.email)}</span>` : ''}</label>`
    + `<label class="fld${fe.pass ? ' has-err' : ''}">Пароль<input id="lg-pass" type="password" autocomplete="current-password"${fe.pass ? ' aria-invalid="true" aria-describedby="lg-pass-e"' : ''}>${fe.pass ? `<span class="err" id="lg-pass-e">${esc(fe.pass)}</span>` : ''}</label>`
    + `<button class="btn" type="submit"${ui.loginBusy ? ' disabled' : ''}>${ui.loginBusy ? 'Вход…' : 'Войти в систему'}</button></form></div>`;
}

/* ------------------------------------- ВРАЧ ------------------------------------- */
function dayInfo() {
  const date = iso(ui.y, ui.m, ui.d), today = todayISO(), shift = D.shifts.find(s => s.date === date) || null;
  return { date, today, shift, editable: !!shift && !shift.closedAt && date === today, canOpen: !shift && date === today };
}
/* Строки журнала = активные услуги справочника + все услуги, по которым уже есть записи в смене.
   Цена в строке с записью — снимок тарифа на момент внесения (unitValue), а не текущий коэффициент. */
function jrows(info) {
  const by = {}; D.entries.forEach(e => (by[e.catalogItemId] = by[e.catalogItemId] || []).push(e));
  const rows = [], used = new Set();
  const mk = (id, c, E, off) => ({ id, code: E[0] ? E[0].serviceCode : c.code, name: E[0] ? E[0].serviceName : c.name, rate: E[0] ? E[0].unitValue : c.units, E, saved: E.reduce((a, e) => a + e.quantity, 0), off });
  D.catalog.forEach(c => {
    const E = by[c.id] || [];
    if (!E.length && !(info.editable && c.active)) return;
    used.add(c.id); rows.push(mk(c.id, c, E, !c.active));
  });
  Object.keys(by).forEach(id => { if (!used.has(+id)) rows.push(mk(+id, {}, by[id], true)); });
  return rows;
}
const qtyOf = r => ui.draft[r.id] !== undefined ? ui.draft[r.id] : r.saved;
function jtotals(rows) { let n = 0, u = 0; rows.forEach(r => { const q = qtyOf(r); n += q; u += q * r.rate; }); return { n, u: r2(u) }; }

function vJournal() {
  const info = dayInfo(), rows = jrows(info), sh = info.shift, n = dim(ui.y, ui.m), has = new Set(D.shifts.map(s => s.date));
  const chips = Array.from({ length: n }, (_, i) => i + 1).map(i => {
    const dt = iso(ui.y, ui.m, i);
    return `<button class="chip${has.has(dt) ? ' has' : ''}" aria-pressed="${i === ui.d}" data-act="day" data-v="${i}"${dt > info.today ? ' disabled' : ''}>День ${i}</button>`;
  }).join('');

  let status, times = '';
  if (!sh) status = badge(info.canOpen ? 'Смена не открыта' : 'Смены не было', 'off');
  else {
    times = `Открыта в ${tm(sh.openedAt)}` + (sh.closedAt ? `, закрыта в ${tm(sh.closedAt)}` : '');
    status = sh.closedAt ? badge('Смена закрыта', 'off') : info.editable ? badge('Смена открыта', 'ok') : badge('Не закрыта', 'warn');
  }
  const head = `<div class="row">${monthSel()}${yearSel('year', ui.y)}<button class="btn sec" data-act="today">Сегодня</button><span class="mu">Нажмите на день, чтобы внести или посмотреть данные</span></div><div class="chips">${chips}</div>`
    + `<div class="row">${status}<span class="mu">${dmy(info.date)}${times ? ' · ' + times : ''}</span></div>`;

  let body, foot = '';
  const exp = sh ? `<button class="btn sec" data-act="exp">Экспорт</button>` : '';
  if (!sh) {
    body = info.canOpen
      ? `<div class="card empty-card"><p>Смена на сегодня ещё не открыта.<br><span class="mu">Откройте смену, чтобы вносить исследования и считать У.Е.</span></p></div>`
      : `<p class="empty">За ${dmy(info.date)} смена не открывалась.</p>`;
    if (info.canOpen) foot = `<span class="sp"></span><button class="btn" data-act="open">Открыть смену</button>`;
  } else {
    const t = jtotals(rows);
    const trs = rows.map(r => {
      const cell = info.editable
        ? `<input class="q" type="number" min="0" max="100000" step="1" inputmode="numeric" value="${qtyOf(r)}" data-id="${r.id}" aria-label="Количество: ${esc(r.name)}">`
        : qtyOf(r);
      return `<tr><td class="n"><b>${esc(r.name)}</b>${r.off ? ' ' + badge('услуга отключена', 'off') : ''}<span class="sub">${esc(r.code)}</span></td><td data-l="Ставка">${fmt(r.rate)} у.е.</td><td data-l="Кол-во (№)">${cell}</td><td data-l="У.Е." class="r" id="ue${r.id}">${fmt(qtyOf(r) * r.rate)}</td></tr>`;
    }).join('');
    const empty = D.catalog.length || D.entries.length ? 'В смене нет записей.' : 'Справочник пуст. Администратор может добавить исследования.';
    body = (!sh.closedAt && !info.editable ? `<div class="alert warn" role="status">Смена за прошлую дату не была закрыта — вносить данные в неё уже нельзя. Закройте её, чтобы завершить.</div>` : '')
      + `<div class="card"><table class="rt"><thead><tr><th>Исследование</th><th>Ставка</th><th>Кол-во (№)</th><th class="r">У.Е.</th></tr></thead><tbody>${trs || `<tr><td class="empty n" colspan="4">${empty}</td></tr>`}<tr class="tot"><td class="n">Итого за день ${ui.d}</td><td></td><td id="tq" data-l="Всего">${t.n}</td><td id="tu" class="r" data-l="У.Е.">${fmt(t.u)}</td></tr></tbody></table></div>`;
    const close = !sh.closedAt ? `<button class="btn sec" data-act="close-shift">Закрыть смену</button>` : '';
    if (info.editable) foot = `<span class="dot${ui.dirty ? ' d' : ''}" id="dot"></span><span class="mu" id="st">${ui.dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}</span><span class="sp"></span>${exp}${close}<button class="btn" id="save" data-act="save"${ui.dirty ? '' : ' disabled'}>Сохранить дневной журнал</button>`;
    else foot = `<span class="mu">${sh.closedAt ? 'Только просмотр: смена закрыта' : 'Только просмотр'}</span><span class="sp"></span>${exp}${close}`;
  }
  return [head + body, foot];
}

function vMonth() {
  const days = D.month.map(m => ({ date: m.shift.date, n: m.entries.reduce((a, e) => a + e.quantity, 0), u: r2(m.entries.reduce((a, e) => a + e.totalUnits, 0)) })).filter(d => d.n);
  const svc = new Map();
  D.month.forEach(m => m.entries.forEach(e => {
    const k = e.catalogItemId, x = svc.get(k) || { name: e.serviceName, code: e.serviceCode, n: 0, u: 0 };
    x.n += e.quantity; x.u += e.totalUnits; svc.set(k, x);
  }));
  const tn = days.reduce((a, d) => a + d.n, 0), tu = r2(days.reduce((a, d) => a + d.u, 0));
  const tbl = (h, b) => `<div class="card"><table class="rt"><thead><tr><th>${h}</th><th>Исследований</th><th class="r">У.Е.</th></tr></thead><tbody>${b}<tr class="tot"><td class="n">Итого</td><td data-l="Исследований">${tn}</td><td data-l="У.Е." class="r">${fmt(tu)}</td></tr></tbody></table></div>`;
  const dRows = days.map(d => `<tr data-act="goday" data-v="${d.date}" tabindex="0" title="Открыть этот день в журнале"><td class="n"><b>${dmy(d.date)}</b></td><td data-l="Исследований">${d.n}</td><td data-l="У.Е." class="r">${fmt(d.u)}</td></tr>`).join('');
  const sRows = [...svc.values()].sort((a, b) => b.u - a.u).map(x => `<tr><td class="n"><b>${esc(x.name)}</b><span class="sub">${esc(x.code)}</span></td><td data-l="Исследований">${x.n}</td><td data-l="У.Е." class="r">${fmt(x.u)}</td></tr>`).join('');
  return [`<div class="row">${monthSel()}${yearSel('year', ui.y)}</div>` + (tn
    ? `<h2>По дням</h2>${tbl('День', dRows)}<h2>По исследованиям</h2>${tbl('Исследование', sRows)}`
    : `<p class="empty">За этот месяц записей нет. Откройте «Журнал» и внесите количество исследований.</p>`), ''];
}

/* ------------------------- МЕДСЕСТРА / отчёт (читает и админ) ------------------------- */
function vReport() {
  const R = D.report, per = (PERIODS.find(p => p[0] === ui.rq) || PERIODS[0])[1];
  const rows = [['Хирургия', R.surgeryStudies, R.surgeryPercent], ['Терапия', R.therapyStudies, R.therapyPercent]];
  const main = `<div class="row"><label class="mu" for="ry">Период:</label>${yearSel('ryear', ui.ry, 5).replace('<select ', '<select id="ry" ')}<select data-act="rper" aria-label="Период">${opts(PERIODS, ui.rq)}</select><span class="mu">${dmy(R.from)} — ${dmy(R.to)}</span></div>`
    + `<div class="stats"><div class="st"><small>Всего исследований (${esc(per)}, ${ui.ry})</small><b>${R.totalStudies}</b></div><div class="st"><small>Хирургия · ${pct(R.surgeryPercent)}</small><b>${R.surgeryStudies}</b></div><div class="st"><small>Терапия · ${pct(R.therapyPercent)}</small><b>${R.therapyStudies}</b></div></div>`
    + `<div class="card"><table><thead><tr><th>Профиль исследований</th><th class="r">Всего</th><th class="r">%</th></tr></thead><tbody>${rows.map(r => `<tr><td>${r[0]}</td><td class="r">${r[1]}</td><td class="r">${pct(r[2])}</td></tr>`).join('')}<tr class="tot"><td>ВСЕГО:</td><td class="r">${R.totalStudies}</td><td class="r">${pct(R.totalStudies ? 100 : 0)}</td></tr></tbody></table></div>`
    + (R.totalStudies ? '' : `<p class="empty">За выбранный период статистика не вводилась.</p>`);
  return [main, `<span class="sp"></span><button class="btn" data-act="exp">Печать отчёта / Экспорт</button>`];
}

function vWard() {
  const L = D.ward, sel = ui.sel;
  const tS = L.reduce((a, w) => a + w.surgeryStudies, 0), tT = L.reduce((a, w) => a + w.therapyStudies, 0);
  const rows = L.length ? L.map(w => `<tr data-act="sel" data-id="${w.id}" tabindex="0" class="${sel === w.id ? 'sel' : ''}"><td data-l="Дата"><b>${dmy(w.date)}</b></td><td class="n">${esc(w.department)}</td><td data-l="Хирургия" class="r">${w.surgeryStudies}</td><td data-l="Терапия" class="r">${w.therapyStudies}</td><td data-l="Всего" class="r">${w.surgeryStudies + w.therapyStudies}</td></tr>`).join('') + `<tr class="tot"><td class="n">Итого</td><td></td><td data-l="Хирургия" class="r">${tS}</td><td data-l="Терапия" class="r">${tT}</td><td data-l="Всего" class="r">${tS + tT}</td></tr>`
    : `<tr><td class="empty n" colspan="5">${ui.rangeErr ? '' : 'За выбранный период записей нет. Добавьте статистику отделения.'}</td></tr>`;
  return [`<div class="row"><label class="mu" for="wf">С</label><input id="wf" type="date" data-act="wfrom" value="${ui.from}"><label class="mu" for="wt">по</label><input id="wt" type="date" data-act="wto" value="${ui.to}"><span class="sp"></span><button class="btn" data-act="wadd">Добавить запись</button><button class="btn sec" data-act="wedit"${sel ? '' : ' disabled'}>Изменить</button></div>`
    + (ui.rangeErr ? `<div class="alert" role="alert">${esc(ui.rangeErr)}</div>` : '')
    + `<div class="card"><table class="rt"><thead><tr><th>Дата</th><th>Отделение</th><th class="r">Хирургия</th><th class="r">Терапия</th><th class="r">Всего</th></tr></thead><tbody>${rows}</tbody></table></div>`, ''];
}

/* ----------------------------------- АДМИНИСТРАТОР ----------------------------------- */
function crows() {
  const s = ui.s.toLowerCase(), L = D.catalog.filter(c => (!ui.sf || (ui.sf === 'on') === c.active) && (c.name.toLowerCase().includes(s) || c.code.toLowerCase().includes(s)));
  return L.length ? L.map(c => `<tr data-act="sel" data-id="${c.id}" tabindex="0" class="${ui.sel === c.id ? 'sel' : ''}"><td data-l="ID">${c.id}</td><td class="n"><b>${esc(c.name)}</b></td><td data-l="Код"><span class="bdg">${esc(c.code)}</span></td><td data-l="Коэффициент У.Е." class="r">${fmt(c.units)}</td><td data-l="Статус">${c.active ? badge('Активна', 'ok') : badge('Отключена', 'off')}</td></tr>`).join('')
    : `<tr><td class="empty n" colspan="5">Ничего не найдено. Измените запрос или добавьте исследование.</td></tr>`;
}
function vCatalog() {
  const c = D.catalog.find(c => c.id === ui.sel), no = !c;
  return [`<div class="row"><input id="srch" data-act="srch" placeholder="Поиск по названию или коду" value="${esc(ui.s)}" aria-label="Поиск"><select data-act="catf" aria-label="Статус">${opts([['', 'Все услуги'], ['on', 'Только активные'], ['off', 'Только отключённые']], ui.sf)}</select><span class="sp"></span><button class="btn" data-act="add">Добавить исследование</button><button class="btn sec" data-act="edit"${no ? ' disabled' : ''}>Изменить</button><button class="btn ${c && c.active ? 'dng' : 'sec'}" data-act="tog"${no ? ' disabled' : ''}>${c && !c.active ? 'Включить' : 'Отключить'}</button></div>`
    + `<div class="card"><table class="rt"><thead><tr><th>ID</th><th>Наименование исследования</th><th>Код</th><th class="r">Коэффициент У.Е.</th><th>Статус</th></tr></thead><tbody id="tb">${crows()}</tbody></table></div>`
    + `<p class="mu">Услуги не удаляются, чтобы не терять историю: отключённая услуга скрывается из журнала врача, а прошлые записи сохраняются.</p>`, ''];
}
function vUsers() {
  const rows = D.users.map(u => {
    const me = isSelf(u);
    return `<tr><td class="n"><b>${esc(u.fullName)}</b>${me ? ' <span class="bdg">вы</span>' : ''}<span class="sub">${esc(u.email)}</span></td>`
      + `<td data-l="Роль"><select data-act="urole" data-id="${u.id}" aria-label="Роль: ${esc(u.fullName)}"${me ? ' disabled title="Нельзя изменить собственную роль"' : ''}>${opts(Object.entries(ROLE).map(([k, v]) => [k, v.label]), u.role)}</select></td>`
      + `<td data-l="Доступ">${u.active ? badge('Активен', 'ok') : badge('Отключён', 'off')}</td>`
      + `<td data-l="Действия" class="acts-c"><button class="btn sec sm" data-act="uedit" data-id="${u.id}">Изменить</button><button class="btn sec sm" data-act="upwd" data-id="${u.id}">Пароль</button><button class="btn sm ${u.active ? 'sec' : ''}" data-act="uon" data-id="${u.id}"${me ? ' disabled title="Нельзя отключить себя"' : ''}>${u.active ? 'Отключить' : 'Включить'}</button></td></tr>`;
  }).join('');
  return [`<div class="row"><span class="sp"></span><button class="btn" data-act="uadd">Добавить сотрудника</button></div><div class="card"><table class="rt"><thead><tr><th>Сотрудник</th><th>Роль</th><th>Доступ</th><th>Действия</th></tr></thead><tbody>${rows}</tbody></table></div>`, ''];
}
function vAudit() {
  const P = D.audit, L = P.items;
  const pager = P.totalPages > 1 ? `<div class="pager"><button class="btn sec sm" data-act="aprev"${P.page <= 0 ? ' disabled' : ''}>← Назад</button><span class="mu">Страница ${P.page + 1} из ${P.totalPages}</span><button class="btn sec sm" data-act="anext"${P.page + 1 >= P.totalPages ? ' disabled' : ''}>Вперёд →</button></div>` : '';
  return [L.length ? `<div class="card"><table class="rt"><thead><tr><th>Время</th><th>Сотрудник</th><th>Действие</th><th>Объект</th></tr></thead><tbody>${L.map(l => `<tr><td data-l="Время">${esc(dtm(l.occurredAt))}</td><td data-l="Сотрудник">${esc(userName(l.actorId))}</td><td data-l="Действие">${esc(ACT[l.action] || l.action)}</td><td data-l="Объект">${esc(ENT[l.entityType] || l.entityType)}${l.entityId != null ? ' №' + l.entityId : ''}</td></tr>`).join('')}</tbody></table>${pager}</div>`
    : `<p class="empty">Действий пока нет. Здесь появятся входы, смены, правки справочника и сотрудников.</p>`, ''];
}

const vChat = () => [Chat.html(), ''];
const V = { doctor: vJournal, 'doctor-month': vMonth, 'doctor-chat': vChat, nurse: vReport, 'nurse-ward': vWard, 'nurse-chat': vChat, admin: vCatalog, 'admin-users': vUsers, 'admin-stats': vReport, 'admin-log': vAudit, 'admin-chat': vChat };

/* ------------------------------------ загрузка данных ------------------------------------ */
async function loadDay() { const s = dayInfo().shift; D.entries = s ? await Api.entries(s.id) : []; ui.draft = {}; ui.badQ = new Set(); ui.dirty = false; }
async function loadJournal() {
  const [cat, sh] = await Promise.all([Api.catalogAll(), Api.shiftsFrom(iso(ui.y, ui.m, 1))]);
  D.catalog = cat; D.shifts = sh; await loadDay();
}
async function loadMonth() {
  const from = iso(ui.y, ui.m, 1), to = iso(ui.y, ui.m, dim(ui.y, ui.m));
  const sh = (await Api.shiftsFrom(from)).filter(s => s.date >= from && s.date <= to).sort((a, b) => a.date < b.date ? -1 : 1);
  D.month = await pool(sh, 4, async s => ({ shift: s, entries: await Api.entries(s.id) }));
}
function checkRange() {
  if (!ui.from || !ui.to) return 'Укажите обе даты периода';
  const a = new Date(ui.from), b = new Date(ui.to);
  if (b < a) return 'Дата «по» раньше даты «с»';
  if ((b - a) / 864e5 > 366) return 'Период не должен превышать 366 дней';
  return '';
}
const LOAD = {
  doctor: loadJournal,
  'doctor-month': loadMonth,
  nurse: async () => { D.report = await Api.wardReport(ui.ry, ui.rq); },
  'nurse-ward': async () => { ui.rangeErr = checkRange(); D.ward = ui.rangeErr ? [] : await Api.wardList(ui.from, ui.to); },
  admin: async () => { D.catalog = await Api.catalogAll(); },
  'admin-users': async () => { D.users = await Api.usersAll(); },
  'admin-stats': async () => { D.report = await Api.wardReport(ui.ry, ui.rq); },
  'admin-log': async () => { const [a, u] = await Promise.all([Api.audit(ui.ap), Api.usersAll()]); D.audit = a; D.users = u; },
  'doctor-chat': () => Chat.start(), 'nurse-chat': () => Chat.start(), 'admin-chat': () => Chat.start()
};

/* ----------------------------------- отрисовка / роутинг ----------------------------------- */
let seq = 0;
// Страница ошибки загрузки: 403 / 404 / 5xx / нет связи (отчёт 3/3). Текст объясняет, что случилось и что делать.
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
  if (!SES) { $('#app').innerHTML = vLogin() + '<div id="modal"></div>'; return; }
  const c = document.querySelector('.chips'), sl = c ? c.scrollLeft : 0;
  let html;
  if (ui.loading) html = shell(ui.route, `<p class="empty" role="status"><span class="spin"></span>Загрузка…</p>`);
  else if (ui.error) html = shell(ui.route, errPage(ui.error));
  else { const [m, f] = V[ui.route](); html = shell(ui.route, m, f); }
  const chat = /-chat$/.test(ui.route || '') && !ui.loading && !ui.error;
  document.documentElement.classList.toggle('is-chat', /-chat$/.test(ui.route || ''));
  $('#app').innerHTML = html + '<div id="modal"></div>';
  const c2 = document.querySelector('.chips'); if (c2) c2.scrollLeft = sl;
  if (chat) Chat.mounted();
  if (ui.modal) showModal();
}
async function load(fn, o = {}) {
  const my = ++seq;
  if (!o.silent) { ui.loading = true; ui.error = null; paint(); } else busy(true);
  try { await fn(); if (my === seq) ui.error = null; }
  catch (e) { if (!SES) return; if (my === seq) ui.error = e; }
  if (my !== seq) return;
  ui.loading = false; busy(false); paint();
}
function render() {
  if (!SES) { ui.route = null; if (location.hash !== '#login') { location.replace('#login'); return; } paint(); return; }
  const k = ROLE[SES.user.role].key, r = location.hash.slice(1);
  if (!V[r] || r.split('-')[0] !== k) { location.replace('#' + k); return; }
  if (ui.route !== r) { if (/-chat$/.test(ui.route || '')) Chat.stop(); ui.route = r; ui.sel = null; ui.dirty = false; ui.draft = {}; ui.s = ''; ui.sf = ''; ui.ap = 0; ui.modal = null; }
  load(LOAD[r]);
}
function startSession(r) {
  SES = { token: r.accessToken, expiresAt: Date.now() + r.expiresIn * 1000 - 5000, user: r.user };
  Session.save(SES);
  Object.assign(ui, { route: null, loginFe: null, loginErr: '', loginBusy: false, modal: null, dirty: false, draft: {}, sel: null });
  const h = '#' + ROLE[r.user.role].key;
  if (location.hash === h) render(); else location.hash = h;
}
function endSession(msg) {
  Chat.stop(); Session.clear(); SES = null; seq++; busy(false);
  Object.assign(ui, { route: null, loginFe: null, loginErr: msg || '', loginBusy: false, modal: null, dirty: false, draft: {}, sel: null, loading: false, pending: false });
  if (location.hash === '#login') render(); else location.hash = 'login';
}
Api.onUnauthorized = () => { if (SES) endSession('Сессия истекла или была завершена. Войдите снова.'); };

async function doLogin() {
  if (ui.loginBusy) return;
  const email = $('#lg-email').value.trim(), pw = $('#lg-pass').value;
  ui.loginEmail = email;
  const fe = {};
  if (!email) fe.email = 'Введите email'; else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fe.email = 'Email указан неверно. Пример: name@clinic.by';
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
    else { ui.loginErr = e.message; ui.loginFe = e.fields && (e.fields.email || e.fields.password) ? { email: e.fields.email, pass: e.fields.password } : null; }
    paint();
    const f = $(ui.loginFe && ui.loginFe.email ? '#lg-email' : '#lg-pass'); if (f) f.focus();
  }
}

/* -------------------------------------- модальные окна -------------------------------------- */
const wrap = (h, b, a, form) => `<div class="ov" data-act="ovl"><div class="md" role="dialog" aria-modal="true" aria-label="${esc(h)}"><h2>${esc(h)}</h2>${form ? `<form data-form="modal" novalidate>${b}<div class="acts">${a}</div></form>` : `${b}<div class="acts">${a}</div>`}</div></div>`;
const fld = (label, input, key, e, note) => `<label class="fld">${label}${input}${note ? `<span class="note">${note}</span>` : ''}${e && e[key] ? `<span class="err">${esc(e[key])}</span>` : ''}</label>`;
const fatal = e => e && e._ ? `<div class="alert" role="alert">${esc(e._)}</div>` : '';
const okBtn = (t, label) => `<button class="btn" type="submit"${t.busy ? ' disabled' : ''}>${t.busy ? 'Подождите…' : label}</button>`;
const cancelBtn = t => `<button class="btn sec" type="button" data-act="close"${t.busy ? ' disabled' : ''}>Отмена</button>`;

function mHTML() {
  const t = ui.modal; if (!t) return '';
  const v = t.v || {}, e = t.err || {};
  switch (t.k) {
    case 'confirm':
      return wrap(t.title, `<p class="mu">${esc(t.text)}</p>`, `<button class="btn sec" data-act="close">Отмена</button><button class="btn${t.danger ? ' sol' : ''}" data-act="cok">${esc(t.ok || 'Да')}</button>`);
    case 'export':
      return wrap('Экспорт отчёта', `<p class="mu">${esc(t.what)}</p><label class="fld">Формат файла<select id="f-fmt"${t.busy ? ' disabled' : ''}>${opts([['PDF', 'PDF'], ['XLSX', 'Excel (XLSX)']], t.fmt)}</select></label>${t.err ? `<span class="err">${esc(t.err)}</span>` : ''}`,
        `<button class="btn sec" data-act="close">Закрыть</button><button class="btn sec" data-act="print">Печать</button><button class="btn" data-act="dl"${t.busy ? ' disabled' : ''}>${t.busy ? 'Формирование…' : 'Скачать'}</button>`);
    case 'catalog':
      return wrap(t.mode === 'add' ? 'Новое исследование' : 'Редактирование исследования', fatal(e)
        + fld('Код услуги', `<input id="f-code" class="up" value="${esc(v.code)}" maxlength="40" placeholder="ECG-01" autocomplete="off">`, 'code', e, 'Латиница, цифры, «_» и «-», до 40 символов')
        + fld('Название исследования', `<input id="f-name" value="${esc(v.name)}" maxlength="200" placeholder="Введите название">`, 'name', e)
        + fld('Коэффициент У.Е.', `<input id="f-units" inputmode="decimal" value="${esc(v.units)}" placeholder="0,0">`, 'units', e, 'Новый коэффициент не меняет уже внесённые записи врачей')
        + `<label class="fld chk"><input id="f-active" type="checkbox"${v.active ? ' checked' : ''}> Услуга активна (доступна врачам)</label>`,
        cancelBtn(t) + okBtn(t, t.mode === 'add' ? 'Добавить' : 'Сохранить'), true);
    case 'user': {
      const me = t.mode === 'edit' && SES.user.id === t.id;
      return wrap(t.mode === 'add' ? 'Новый сотрудник' : 'Редактирование сотрудника', fatal(e)
        + fld('ФИО', `<input id="f-fullName" value="${esc(v.fullName)}" maxlength="200" autocomplete="off">`, 'fullName', e)
        + fld('Email (логин)', `<input id="f-email" type="email" value="${esc(v.email)}" maxlength="254" autocomplete="off" autocapitalize="off">`, 'email', e)
        + fld('Роль', `<select id="f-role"${me ? ' disabled' : ''}>${opts(Object.entries(ROLE).map(([k, r]) => [k, r.label]), v.role)}</select>`, 'role', e, me ? 'Свою роль изменить нельзя' : '')
        + (t.mode === 'add' ? fld('Пароль', `<div class="inl"><input id="f-password" value="${esc(v.password)}" autocomplete="new-password" spellcheck="false"><button class="btn sec" type="button" data-act="gen">Создать</button></div>`, 'password', e, 'От 12 до 72 символов: латиница, цифры, знаки. Передайте пароль сотруднику лично') : ''),
        cancelBtn(t) + okBtn(t, t.mode === 'add' ? 'Создать' : 'Сохранить'), true);
    }
    case 'pwd':
      return wrap('Новый пароль', fatal(e) + `<p class="mu">Сотрудник: <b>${esc(t.name)}</b>. После смены пароля все его сеансы будут завершены.</p>`
        + fld('Пароль', `<div class="inl"><input id="f-password" value="${esc(v.password)}" autocomplete="new-password" spellcheck="false"><button class="btn sec" type="button" data-act="gen">Создать</button></div>`, 'password', e, 'От 12 до 72 символов: латиница, цифры, знаки'),
        cancelBtn(t) + okBtn(t, 'Сменить пароль'), true);
    case 'ward':
      return wrap(t.mode === 'add' ? 'Новая запись статистики' : 'Редактирование статистики', fatal(e)
        + fld('Дата', `<input id="f-date" type="date" max="${todayISO()}" value="${esc(v.date)}">`, 'date', e)
        + fld('Отделение', `<input id="f-department" list="dl-dep" maxlength="120" value="${esc(v.department)}" placeholder="Например, Кардиология" autocomplete="off"><datalist id="dl-dep">${[...new Set(D.ward.map(w => w.department))].map(d => `<option value="${esc(d)}">`).join('')}</datalist>`, 'department', e, 'На одну дату — одна запись по отделению')
        + fld('Хирургический профиль, исследований', `<input id="f-surgeryStudies" type="number" min="0" max="10000000" step="1" inputmode="numeric" value="${esc(v.surgeryStudies)}">`, 'surgeryStudies', e)
        + fld('Терапевтический профиль, исследований', `<input id="f-therapyStudies" type="number" min="0" max="10000000" step="1" inputmode="numeric" value="${esc(v.therapyStudies)}">`, 'therapyStudies', e),
        cancelBtn(t) + okBtn(t, t.mode === 'add' ? 'Добавить' : 'Сохранить'), true);
  }
  return '';
}
function showModal() {
  $('#modal').innerHTML = mHTML();
  const t = ui.modal; if (!t) return;
  const bad = t.err && Object.keys(t.err).find(k => k !== '_');
  const f = (bad && $('#f-' + bad)) || $('#modal input:not([type=hidden]),#modal select') || $('#modal .btn');
  if (f) f.focus();
}
const askConfirm = o => new Promise(res => { ui.modal = Object.assign({ k: 'confirm', res }, o); showModal(); });
/* Если есть несохранённый журнал — спрашиваем, прежде чем уйти с экрана. */
async function guard() {
  if (!ui.dirty) return true;
  const ok = await askConfirm({ title: 'Несохранённые изменения', text: 'Введённые значения не сохранены и будут потеряны.', ok: 'Продолжить без сохранения', danger: true });
  if (ok) { ui.dirty = false; ui.draft = {}; }
  return ok;
}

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
/* Отправка формы в модальном окне: проверка на клиенте → запрос → разбор ошибок сервера по полям. */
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
      // конфликт версий/дубль: перечитываем данные и берём свежую версию записи, иначе повторное сохранение снова даст 409
      showModal();
      await load(LOAD[ui.route], { silent: true });
      const src = { ward: D.ward, catalog: D.catalog, user: D.users }[t.k], rec = src && t.id != null && src.find(x => x.id === t.id);
      if (rec) t.version = rec.version;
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
const defaultDay = () => { const T = todayISO(); return ui.y === +T.slice(0, 4) && ui.m === +T.slice(5, 7) - 1 ? +T.slice(8, 10) : 1; };
async function nav(fn, loader) {
  if (!(await guard())) { paint(); return; }
  fn(); await load(loader || LOAD[ui.route], { silent: true });
}
async function saveDraft(shiftId) {
  for (const r of jrows(dayInfo())) {
    const d = ui.draft[r.id]; if (d === undefined || d === r.saved) continue;
    if (d > 0) {
      if (!r.E.length) await Api.entryAdd(shiftId, r.id, d);
      else { await Api.entryUpdate(r.E[0].id, d, r.E[0].version); for (const e of r.E.slice(1)) await Api.entryDelete(e.id, e.version); }
    } else for (const e of r.E) await Api.entryDelete(e.id, e.version);
  }
}

const A = {
  /* --- сессия --- */
  async logout() { if (!(await guard())) return; try { await Api.logout(); } catch (e) { /* токен мог истечь — это не мешает выйти */ } endSession(); },
  retry() { load(LOAD[ui.route]); },
  home() { location.hash = '#' + ROLE[SES.user.role].key; },

  /* --- журнал врача --- */
  month(t) { return nav(() => { ui.m = +t.value; ui.d = defaultDay(); }); },
  year(t) { return nav(() => { ui.y = +t.value; ui.d = defaultDay(); }); },
  day(t) { if (+t.dataset.v === ui.d) return; return nav(() => { ui.d = +t.dataset.v; }, loadDay); },
  today() { const T = todayISO(); return nav(() => { ui.y = +T.slice(0, 4); ui.m = +T.slice(5, 7) - 1; ui.d = +T.slice(8, 10); }, loadJournal); },
  goday(t) { const s = t.dataset.v; ui.y = +s.slice(0, 4); ui.m = +s.slice(5, 7) - 1; ui.d = +s.slice(8, 10); location.hash = 'doctor'; },
  open() { return act(() => Api.shiftOpen(), 'Смена открыта'); },
  save() { const i = dayInfo(); if (!i.editable || !ui.dirty) return; if (ui.badQ && ui.badQ.size) return toast('Исправьте поля с ошибками: нужно целое число от 0 до 100 000', true); return act(() => saveDraft(i.shift.id), 'Дневной журнал сохранён'); },
  async 'close-shift'() {
    const i = dayInfo(), s = i.shift; if (!s || s.closedAt) return;
    const ok = await askConfirm({ title: 'Закрыть смену?', text: i.editable && ui.dirty ? 'Несохранённые изменения будут сохранены. После закрытия вносить и менять данные в этой смене будет нельзя.' : 'После закрытия вносить и менять данные в этой смене будет нельзя.', ok: 'Закрыть смену' });
    if (!ok) return;
    return act(async () => { if (i.editable && ui.dirty) await saveDraft(s.id); await Api.shiftClose(s.id); }, 'Смена закрыта');
  },

  /* --- отчёты --- */
  ryear(t) { ui.ry = +t.value; return load(LOAD[ui.route], { silent: true }); },
  rper(t) { ui.rq = t.value; return load(LOAD[ui.route], { silent: true }); },
  exp() {
    const j = ui.route === 'doctor', i = j ? dayInfo() : null;
    const per = (PERIODS.find(p => p[0] === ui.rq) || PERIODS[0])[1];
    ui.modal = { k: 'export', fmt: 'PDF', kind: j ? 'daily' : 'ward', date: i && i.date, what: j ? `Дневной отчёт за ${dmy(i.date)}.` : `Сводный отчёт: ${per}, ${ui.ry} год.` };
    showModal();
  },
  print() { try { window.print(); } catch (e) { toast('Печать недоступна в этом окне', true); } },
  async dl() {
    const t = ui.modal; if (!t || t.busy) return;
    t.fmt = val('fmt') || 'PDF'; t.busy = true; t.err = ''; showModal();
    try {
      const r = t.kind === 'daily' ? await Api.dailyExport(t.date, t.fmt) : await Api.wardExport(ui.ry, ui.rq, t.fmt);
      saveBlob(r.blob, r.filename || (t.kind === 'daily' ? `daily-${t.date}` : `ward-${ui.ry}${ui.rq ? '-q' + ui.rq : ''}`) + (t.fmt === 'PDF' ? '.pdf' : '.xlsx'));
      ui.modal = null; showModal(); toast('Файл сформирован');
    } catch (e) { if (!SES) return; t.busy = false; t.err = e.message; showModal(); }
  },

  /* --- общие: выбор строки, закрытие окон --- */
  sel(t) { const id = +t.dataset.id; ui.sel = ui.sel === id ? null : id; paint(); },
  close() { const m = ui.modal; if (m && m.busy) return; ui.modal = null; showModal(); if (m && m.res) m.res(false); },
  cok() { const m = ui.modal; ui.modal = null; showModal(); if (m && m.res) m.res(true); },
  ovl(t, e) { if (e.target === t) A.close(); },
  gen() { const f = $('#f-password'); if (f) { f.value = randPass(); f.focus(); } },
  ok() {
    const t = ui.modal; if (!t || t.busy) return;
    ({ catalog: okCatalog, user: okUser, pwd: okPwd, ward: okWard }[t.k] || (() => { }))(t);
  },

  /* --- статистика отделений --- */
  wfrom(t) { ui.from = t.value; return load(LOAD[ui.route], { silent: true }); },
  wto(t) { ui.to = t.value; return load(LOAD[ui.route], { silent: true }); },
  wadd() { ui.modal = { k: 'ward', mode: 'add', v: { date: todayISO(), department: '', surgeryStudies: '', therapyStudies: '' } }; showModal(); },
  wedit() {
    const w = D.ward.find(w => w.id === ui.sel); if (!w) return;
    ui.modal = { k: 'ward', mode: 'edit', id: w.id, version: w.version, v: { date: w.date, department: w.department, surgeryStudies: String(w.surgeryStudies), therapyStudies: String(w.therapyStudies) } }; showModal();
  },

  /* --- справочник --- */
  catf(t) { ui.sf = t.value; paint(); },
  add() { ui.modal = { k: 'catalog', mode: 'add', v: { code: '', name: '', units: '', active: true } }; showModal(); },
  edit() {
    const c = D.catalog.find(c => c.id === ui.sel); if (!c) return;
    ui.modal = { k: 'catalog', mode: 'edit', id: c.id, version: c.version, v: { code: c.code, name: c.name, units: fmt(c.units), active: c.active } }; showModal();
  },
  async tog() {
    const c = D.catalog.find(c => c.id === ui.sel); if (!c) return;
    if (c.active && !(await askConfirm({ title: 'Отключить услугу?', text: `«${c.name}» исчезнет из журнала врачей. Уже внесённые записи сохранятся.`, ok: 'Отключить', danger: true }))) return;
    return act(() => Api.catalogUpdate(c.id, { ...c, active: !c.active }), c.active ? 'Услуга отключена' : 'Услуга включена');
  },

  /* --- сотрудники --- */
  uadd() { ui.modal = { k: 'user', mode: 'add', v: { fullName: '', email: '', role: 'DOCTOR', password: '' } }; showModal(); },
  uedit(t) {
    const u = D.users.find(u => u.id == t.dataset.id); if (!u) return;
    ui.modal = { k: 'user', mode: 'edit', id: u.id, version: u.version, v: { fullName: u.fullName, email: u.email, role: u.role, password: '' } }; showModal();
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
};

function okCatalog(t) {
  t.v = { code: val('code').trim().toUpperCase(), name: val('name').trim(), units: val('units').trim(), active: $('#f-active').checked };
  return submit(t, v => {
    const e = {};
    if (!/^[A-Z0-9_-]{1,40}$/.test(v.code)) e.code = 'Код: латиница, цифры, «_» и «-», до 40 символов';
    if (!v.name) e.name = 'Введите название исследования'; else if (v.name.length > 200) e.name = 'Не длиннее 200 символов';
    else if (D.catalog.some(c => c.name.toLowerCase() === v.name.toLowerCase() && c.id !== t.id)) e.name = 'Исследование с таким названием уже есть';
    if (!/^\d{1,10}([.,]\d{1,2})?$/.test(v.units) || !(parseFloat(v.units.replace(',', '.')) > 0)) e.units = 'Укажите коэффициент больше 0, например 5,1';
    return e;
  }, v => {
    const body = { code: v.code, name: v.name, units: parseFloat(v.units.replace(',', '.')), active: v.active };
    return t.mode === 'add' ? Api.catalogCreate(body) : Api.catalogUpdate(t.id, { ...body, version: t.version });
  }, t.mode === 'add' ? 'Исследование добавлено' : 'Изменения сохранены');
}
function okUser(t) {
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
}
function okPwd(t) {
  t.v = { password: val('password') };
  return submit(t, v => { const e = {}; checkPass(v.password, e); return e; }, v => Api.userPassword(t.id, v.password), 'Пароль изменён');
}
function okWard(t) {
  t.v = { date: val('date'), department: val('department').trim(), surgeryStudies: val('surgeryStudies').trim(), therapyStudies: val('therapyStudies').trim() };
  const int = s => /^\d+$/.test(s) && +s <= 10000000;
  return submit(t, v => {
    const e = {};
    if (!v.date) e.date = 'Укажите дату'; else if (v.date > todayISO()) e.date = 'Нельзя вводить статистику за будущую дату';
    if (!v.department) e.department = 'Введите отделение'; else if (v.department.length > 120) e.department = 'Не длиннее 120 символов';
    if (!int(v.surgeryStudies)) e.surgeryStudies = 'Целое число от 0 до 10 000 000';
    if (!int(v.therapyStudies)) e.therapyStudies = 'Целое число от 0 до 10 000 000';
    if (!e.date && !e.department && D.ward.some(w => w.date === v.date && w.department.toLowerCase() === v.department.toLowerCase() && w.id !== t.id)) e.department = 'На эту дату по отделению запись уже есть — измените её';
    return e;
  }, async v => {
    const body = { date: v.date, department: v.department, surgeryStudies: +v.surgeryStudies, therapyStudies: +v.therapyStudies };
    if (t.mode === 'add') await Api.wardCreate(body); else await Api.wardUpdate(t.id, { ...body, version: t.version });
    // чтобы сохранённая запись не пропала из списка — расширяем период
    if (v.date < ui.from) ui.from = v.date;
    if (v.date > ui.to) ui.to = v.date;
    if (checkRange()) { ui.from = v.date; ui.to = v.date; }
  }, t.mode === 'add' ? 'Запись добавлена' : 'Изменения сохранены');
}

/* ------------------------------------ события ------------------------------------ */
document.addEventListener('click', e => {
  const tab = e.target.closest('.tabs a');
  if (tab) { if (ui.dirty) { e.preventDefault(); guard().then(ok => { if (ok) location.hash = tab.getAttribute('href'); }); } return; }
  const t = e.target.closest('[data-act]');
  if (!t || /^(SELECT|INPUT)$/.test(t.tagName)) return;
  const f = A[t.dataset.act]; if (f) f(t, e);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (/^(SELECT|INPUT)$/.test(t.tagName) && t.dataset.act && A[t.dataset.act]) A[t.dataset.act](t, e);
});
Object.assign(A, Chat.actions);
document.addEventListener('submit', e => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault(); if (f.dataset.form === 'login') doLogin(); else if (f.dataset.form === 'chat') Chat.send(); else A.ok();
});
document.addEventListener('focusin', e => { if (e.target.classList && e.target.classList.contains('q')) e.target.select(); });
document.addEventListener('input', e => {
  const t = e.target;
  if (t.classList.contains('q')) {
    const v = Math.min(100000, Math.max(0, parseInt(t.value, 10) || 0)), id = +t.dataset.id, rows = jrows(dayInfo()), r = rows.find(r => r.id === id);
    if (!r) return;
    const raw = t.value.trim(), bad = raw !== '' && (!/^\d+$/.test(raw) || +raw > 100000), B = ui.badQ || (ui.badQ = new Set());
    if (bad) { t.setAttribute('aria-invalid', 'true'); B.add(id); } else { t.removeAttribute('aria-invalid'); B.delete(id); }
    if (v === r.saved) delete ui.draft[id]; else ui.draft[id] = v;
    ui.dirty = Object.keys(ui.draft).length > 0;
    const ue = $('#ue' + id); if (ue) ue.textContent = fmt(v * r.rate);
    const tot = jtotals(rows);
    $('#tq').textContent = tot.n; $('#tu').textContent = fmt(tot.u);
    $('#dot').className = 'dot' + (ui.dirty || B.size ? ' d' : '');
    $('#st').textContent = B.size ? 'Количество — целое число от 0 до 100 000. Исправьте выделенные поля.' : ui.dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены';
    $('#st').className = 'mu' + (B.size ? ' err-t' : '');
    $('#save').disabled = !ui.dirty || B.size > 0;
  } else if (t.dataset.act === 'srch') { ui.s = t.value; $('#tb').innerHTML = crows(); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && ui.modal) A.close();
  else if (e.key === 'Enter' && e.target.dataset && /^(sel|goday)$/.test(e.target.dataset.act)) A[e.target.dataset.act](e.target);
});
addEventListener('hashchange', render);
addEventListener('beforeunload', e => { if (ui.dirty) { e.preventDefault(); e.returnValue = ''; } });
setInterval(() => { if (SES && SES.expiresAt <= Date.now()) endSession('Сессия истекла. Войдите снова.'); }, 15000);

try { localStorage.removeItem('medcomplex.v1'); } catch (e) { /* старые локальные данные прототипа больше не нужны */ }
render();
