'use strict';
/* ============================================================================
 * Мультиязычность интерфейса (отчёт 7/2): русский (исходный), белорусский, английский.
 *
 * Подход «gettext»: ключ перевода — исходная русская строка. Русский текст остаётся в коде как есть,
 * словари i18n/be.js и i18n/en.js сопоставляют ему перевод. Нет перевода → показывается русский текст
 * (интерфейс никогда не «ломается» пустыми ключами).
 *   • I18n.t('Сохранить')             — перевод строки в коде (тосты, сообщения);
 *   • I18n.t('Найдено: {n}', {n: 3})  — подстановка значений;
 *   • I18n.apply(root)                — переводит готовую разметку: текст, placeholder, aria-label, title, alt.
 *     Блоки с пользовательскими данными помечаются data-notr — их не трогаем (сообщения чата, имена).
 *
 * Где хранится выбранный язык (приоритет при старте):
 *   1) язык профиля на сервере (PUT /users/me/language, приходит в user.language) — «следует за пользователем»;
 *   2) cookie `lang` (её же ставит бэкенд в Set-Cookie) — доступна серверу до загрузки JS, поэтому
 *      сервер может сразу отдать страницу на нужном языке;
 *   3) localStorage — запасной вариант, если cookie запрещены;
 *   4) язык браузера (navigator.languages);  5) русский.
 * ========================================================================== */
const I18N_DICT = { be: {}, en: {} };    // заполняются i18n/be.js и i18n/en.js
const I18N_RULES = { be: [], en: [] };   // строки с числами: [RegExp, 'Перевод $1']
const LANGS = [['ru', 'Русский', 'RU'], ['be', 'Беларуская', 'BE'], ['en', 'English', 'EN']];

const I18n = (() => {
  const KEY = 'medcomplex.lang', OK = l => LANGS.some(x => x[0] === l);
  const LOCALE = { ru: 'ru-RU', be: 'be-BY', en: 'en-GB' };
  let lang = 'ru', chosen = false;

  const readCookie = () => { const m = document.cookie.match(/(?:^|;\s*)lang=(ru|be|en)(?:;|$)/); return m && m[1]; };
  const readStore = () => { try { const v = localStorage.getItem(KEY); return OK(v) ? v : null; } catch (e) { return null; } };
  const fromBrowser = () => { for (const l of (navigator.languages || [navigator.language || 'ru'])) { const c = String(l).slice(0, 2).toLowerCase(); if (OK(c)) return c; } return 'ru'; };
  function persist(l) {
    try { localStorage.setItem(KEY, l); } catch (e) { /* ignore */ }
    document.cookie = `lang=${l}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }
  function t(s, vars) {
    let r = s;
    if (lang !== 'ru') {
      const d = I18N_DICT[lang][s];
      if (d !== undefined) r = d;
      else for (const [re, to] of I18N_RULES[lang]) if (re.test(s)) { r = s.replace(re, to); break; }
    }
    return vars ? r.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : r;
  }
  function apply(root) {
    root = root || document.body; if (!root) return;
    if (lang !== 'ru') {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = [];
      for (let n; (n = w.nextNode());) nodes.push(n);
      nodes.forEach(n => {
        const p = n.parentElement; if (!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName) || p.closest('[data-notr]')) return;
        const raw = n.nodeValue, tr = raw.trim(); if (!tr) return;
        const out = t(tr); if (out !== tr) n.nodeValue = raw.replace(tr, out);
      });
      root.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach(el => {
        if (el.closest('[data-notr]')) return;
        ['placeholder', 'aria-label', 'title', 'alt'].forEach(a => { const v = el.getAttribute(a); if (v) { const o = t(v); if (o !== v) el.setAttribute(a, o); } });
      });
    }
    document.documentElement.lang = lang;
    document.title = t('МедАналитика');
  }
  function init() { lang = readCookie() || readStore() || fromBrowser(); document.documentElement.lang = lang; return lang; }
  /* Пользователь выбрал язык сам (переключатель). */
  function set(l, o = {}) {
    if (!OK(l) || l === lang && !o.force) return;
    lang = l; chosen = !o.fromServer; persist(l);
    if (!o.silent && typeof Api !== 'undefined' && typeof Session !== 'undefined' && Session.load()) Api.setLanguage(l).catch(() => { /* сервер без поддержки — язык останется на клиенте */ });
    if (typeof paint === 'function' && !o.silent) paint();
  }
  /* После входа: если язык не выбирали до входа на этом устройстве — берём язык профиля с сервера. */
  function afterLogin(user) {
    const srv = user && user.language;
    if (chosen && Session.load()) { if (srv !== lang) Api.setLanguage(lang).catch(() => {}); return; }
    if (OK(srv) && srv !== lang) { lang = srv; persist(srv); }
  }
  /* Переключатель (select — доступен с клавиатуры и экранных читалок). */
  const switcher = () => { const narrow = window.matchMedia && window.matchMedia('(max-width: 700px)').matches; return `<label class="lang"><span class="vh">Язык интерфейса</span><select data-act="lang" aria-label="Язык интерфейса" title="Язык интерфейса">${LANGS.map(x => `<option value="${x[0]}"${x[0] === lang ? ' selected' : ''}>${narrow ? x[2] : x[2] + ' · ' + x[1]}</option>`).join('')}</select></label>`; };
  return { init, t, apply, set, afterLogin, switcher, get lang() { return lang; }, get locale() { return LOCALE[lang]; }, LANGS };
})();
I18n.init();
