'use strict';
/* Общие вспомогательные функции (загружаются до модулей Lab/Account/Search/Chat и app.js). */
const $ = s => document.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round(n * 100) / 100;
const fmt = n => String(r2(n)).replace('.', I18n.lang === 'en' ? '.' : ',');
const pad = n => String(n).padStart(2, '0');
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`;
const dmy = s => `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}`;
const tm = s => new Date(s).toLocaleTimeString(I18n.locale, { timeZone: CFG.timeZone, hour: '2-digit', minute: '2-digit' });
const dtm = s => new Date(s).toLocaleString(I18n.locale, { timeZone: CFG.timeZone });
const dd = s => s ? new Date(s).toLocaleDateString(I18n.locale, { timeZone: CFG.timeZone }) : '—';
/* «Сегодня» по часовому поясу учреждения (статистика строится по дате завершения в Europe/Minsk). */
function todayISO() {
  const p = {};
  new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).forEach(x => { p[x.type] = x.value; });
  return `${p.year}-${p.month}-${p.day}`;
}
