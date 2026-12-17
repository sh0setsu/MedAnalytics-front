'use strict';
/* ============================================================================
 * Полнотекстовый поиск (отчёт 7/3).
 *   • Search.form()  — форма быстрого поиска в шапке КАЖДОЙ страницы (подключается в shell() из app.js);
 *   • маршрут #search — расширенный поиск: категория (тип данных), автор, период, сортировка;
 *     результаты с подсветкой найденных слов, счётчиками по категориям и постраничной навигацией;
 *   • «ничего не найдено» — отдельное сообщение с подсказками (требование задания).
 * Всё состояние поиска хранится в адресе:  #search?q=анализ&type=TEMPLATE,STUDY&author=2&from=2026-11-01&to=2026-11-30&sort=date_desc&page=1
 * — поэтому результаты можно открыть по ссылке, а кнопка «Назад» возвращает к предыдущему запросу.
 * Контракт: docs/API_SPRINT_6_7.md → «Поиск».
 * ========================================================================== */
const Search = (() => {
  const TYPE_L = { TEMPLATE: 'Шаблон', STUDY: 'Исследование', PATIENT: 'Пациент', ITEM: 'Справочник', DEPARTMENT: 'Отделение', USER: 'Сотрудник' };
  const TYPES_BY_ROLE = { DOCTOR: ['TEMPLATE', 'STUDY', 'PATIENT'], STATISTICIAN: ['TEMPLATE', 'STUDY', 'PATIENT'], ADMIN: ['TEMPLATE', 'STUDY', 'PATIENT', 'ITEM', 'DEPARTMENT', 'USER'] };
  const SORTS = [['relevance', 'По релевантности'], ['date_desc', 'Сначала новые'], ['date_asc', 'Сначала старые'], ['title', 'По названию (А–Я)']];
  const SIZE = 10;
  const SS = { res: null, err: null, fields: {}, authors: [], q: '' };

  const params = () => {
    const h = ui.hq;
    return { q: (h.get('q') || '').trim(), type: (h.get('type') || '').split(',').filter(Boolean), author: h.get('author') || '', from: h.get('from') || '', to: h.get('to') || '', sort: h.get('sort') || 'relevance', page: Math.max(0, +h.get('page') || 0) };
  };
  const toHash = p => {
    const u = new URLSearchParams();
    if (p.q) u.set('q', p.q);
    if (p.type && p.type.length) u.set('type', p.type.join(','));
    if (p.author) u.set('author', p.author);
    if (p.from) u.set('from', p.from);
    if (p.to) u.set('to', p.to);
    if (p.sort && p.sort !== 'relevance') u.set('sort', p.sort);
    if (p.page) u.set('page', p.page);
    return '#search?' + u.toString();
  };
  const types = () => TYPES_BY_ROLE[SES.user.role] || TYPES_BY_ROLE.DOCTOR;

  /* Подсветка слов запроса: сначала экранируем, потом оборачиваем совпадения (без вставки HTML от сервера). */
  function hl(text, q) {
    const s = String(text == null ? '' : text), words = q.toLowerCase().split(/\s+/).filter(w => w.length > 1);
    if (!words.length) return esc(s);
    const low = s.toLowerCase(), mark = new Array(s.length).fill(false);
    words.forEach(w => { for (let i = low.indexOf(w); i >= 0; i = low.indexOf(w, i + w.length)) for (let k = i; k < i + w.length; k++) mark[k] = true; });
    let out = '', open = false;
    for (let i = 0; i < s.length; i++) {
      if (mark[i] && !open) { out += '<mark>'; open = true; } else if (!mark[i] && open) { out += '</mark>'; open = false; }
      out += esc(s[i]);
    }
    return out + (open ? '</mark>' : '');
  }
  /* Куда ведёт результат: раздел, доступный текущей роли (иначе — просто текст без ссылки). */
  function target(it) {
    const k = ROLE[SES.user.role].key, ok = r => V[r] && r.split('-')[0] === k ? '#' + r : null;
    return ({ TEMPLATE: ok('doctor'), STUDY: ok('nurse'), PATIENT: ok('nurse-patients') && '#nurse-patients?q=' + encodeURIComponent(it.title), ITEM: ok('admin-items'), DEPARTMENT: ok('admin-lab'), USER: ok('admin') })[it.type] || null;
  }

  /* ------------------------------- форма в шапке (все страницы) ------------------------------- */
  function form() {
    const q = ui.route === 'search' ? (ui.hq.get('q') || '') : '';
    return `<form class="hsearch" data-form="hsearch" role="search" novalidate><input id="hs-q" type="search" value="${esc(q)}" placeholder="Поиск по системе" aria-label="Поиск по системе" autocomplete="off" maxlength="200"><button class="btn sec sm" type="submit" aria-label="Найти">Найти</button></form>`;
  }

  /* ---------------------------------------- страница ---------------------------------------- */
  function vSearch() {
    const p = params(), R = SS.res, fe = SS.fields || {};
    const typeBoxes = types().map(t => `<label class="chk"><input type="checkbox" name="s-type" value="${t}"${p.type.includes(t) ? ' checked' : ''}> ${esc(TYPE_L[t])}${R && R.facets && R.facets[t] != null ? ` <span class="cnt">${R.facets[t]}</span>` : ''}</label>`).join('');
    const mobile = window.matchMedia && window.matchMedia('(max-width: 700px)').matches, active = (p.type.length ? 1 : 0) + (p.author ? 1 : 0) + (p.from ? 1 : 0) + (p.to ? 1 : 0) + (p.sort !== 'relevance' ? 1 : 0);
    const form = `<form class="card pad sform" data-form="search" novalidate role="search" aria-label="Расширенный поиск">`
      + `<label class="fld wide${fe.q ? ' has-err' : ''}">Что искать<input id="s-q" type="search" value="${esc(p.q)}" placeholder="Например: анализ, глюкоза, Иванов" maxlength="200" autocomplete="off"${fe.q ? ' aria-invalid="true"' : ''}>${fe.q ? `<span class="err">${esc(fe.q)}</span>` : '<span class="note">Минимум 2 символа. Ищем по названиям, полям шаблонов, ФИО, адресам и результатам.</span>'}</label>`
      + `<details class="adv wide"${!mobile || !R || Object.keys(fe).length ? ' open' : ''}><summary>Фильтры${active ? ` <span class="nbadge">${active}</span>` : ''}</summary><div class="adv-b">`
      + `<fieldset class="fld"><legend>Категория</legend><div class="chks">${typeBoxes}</div></fieldset>`
      + `<label class="fld">Автор<select id="s-author"><option value="">Любой автор</option>${SS.authors.map(a => `<option value="${a.id}"${String(a.id) === p.author ? ' selected' : ''}>${esc(a.fullName)}</option>`).join('')}</select></label>`
      + `<label class="fld${fe.from ? ' has-err' : ''}">Дата с<input id="s-from" type="date" value="${esc(p.from)}"${fe.from ? ' aria-invalid="true"' : ''}>${fe.from ? `<span class="err">${esc(fe.from)}</span>` : ''}</label>`
      + `<label class="fld">Дата по<input id="s-to" type="date" value="${esc(p.to)}"></label>`
      + `<label class="fld">Сортировка<select id="s-sort">${opts(SORTS, p.sort)}</select></label></div></details>`
      + `<div class="acts wide"><button class="btn sec" type="button" data-act="sreset">Сбросить</button><button class="btn" type="submit">Найти</button></div></form>`;

    let body;
    if (SS.err) body = `<div class="alert" role="alert">${esc(SS.err)}</div>`;
    else if (!p.q) body = `<p class="empty">Введите запрос, чтобы найти шаблоны, исследования, пациентов${SES.user.role === 'ADMIN' ? ', сотрудников и справочники' : ''}.</p>`;
    else if (p.q.length < 2) body = `<p class="empty">Введите не менее 2 символов.</p>`;
    else if (R && !R.items.length) {
      body = `<div class="card empty-card" role="status"><h2>Ничего не найдено</h2><p class="mu">По запросу «<b data-notr>${esc(p.q)}</b>» нет результатов${p.type.length || p.author || p.from || p.to ? ' с выбранными фильтрами' : ''}.</p>`
        + `<ul class="tips"><li>Проверьте написание или попробуйте другое слово.</li><li>Используйте меньше слов — все они должны встретиться в записи.</li>${p.type.length || p.author || p.from || p.to ? '<li>Ослабьте фильтры: выберите все категории, любого автора или другой период.</li>' : ''}</ul>`
        + `${p.type.length || p.author || p.from || p.to ? '<button class="btn sec" type="button" data-act="sreset-filters">Сбросить фильтры</button>' : ''}</div>`;
    } else if (R) {
      const facets = Object.entries(R.facets || {}).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<button class="chip${p.type.length === 1 && p.type[0] === t ? '' : ''}" type="button" data-act="sfacet" data-t="${t}" aria-pressed="${p.type.length === 1 && p.type[0] === t}">${esc(I18n.t(TYPE_L[t] || t))} · ${n}</button>`).join('');
      const items = R.items.map(it => {
        const href = target(it);
        return `<li class="hit"><div class="hit-h"><span class="badge">${esc(TYPE_L[it.type] || it.type)}</span><a${href ? ` href="${esc(href)}"` : ''} class="hit-t" data-notr>${hl(it.title, p.q)}</a></div>`
          + `<p class="hit-s" data-notr>${hl(it.text, p.q)}</p><p class="hit-m note">${it.author ? esc(I18n.t('Автор')) + ': <span data-notr>' + esc(it.author.fullName) + '</span> · ' : ''}${esc(dd(it.createdAt))}</p></li>`;
      }).join('');
      const pager = R.totalPages > 1 ? `<div class="pager"><button class="btn sec sm" data-act="spage" data-p="${R.page - 1}"${R.page <= 0 ? ' disabled' : ''}>← Назад</button><span class="mu">Страница ${R.page + 1} из ${R.totalPages}</span><button class="btn sec sm" data-act="spage" data-p="${R.page + 1}"${R.page + 1 >= R.totalPages ? ' disabled' : ''}>Вперёд →</button></div>` : '';
      body = `<div class="res-h"><h2>Найдено: <span data-notr>${R.totalElements}</span></h2><div class="chips">${facets}</div></div><ul class="hits card">${items}</ul>${pager}`;
    } else body = '';
    return [`<div class="search-pg"><h1>Поиск</h1>${form}<section aria-live="polite" id="s-res">${body}</section></div>`, ''];
  }

  async function loadSearch() {
    const p = params(); SS.err = null; SS.fields = {}; SS.res = null;
    if (!SS.authors.length) { try { SS.authors = await Api.searchAuthors(); } catch (e) { /* фильтр по автору необязателен */ } }
    if (p.q.length < 2) return;
    try { SS.res = await Api.search({ q: p.q, type: p.type.join(','), author: p.author, from: p.from, to: p.to, sort: p.sort, page: p.page, size: SIZE }); }
    catch (e) {
      if (e.status === 400) { SS.fields = e.fields || {}; if (!Object.keys(SS.fields).length) SS.err = e.message; }
      else if (e.status === 0 || e.status >= 500) throw e; else SS.err = e.message;
    }
  }

  const go = p => { const h = toHash(p); if (location.hash === h) render(); else location.hash = h; };
  const actions = {
    'form-hsearch'() {
      const q = ($('#hs-q').value || '').trim();
      if (q.length < 2) { toast('Введите не менее 2 символов для поиска', true); $('#hs-q').focus(); return; }
      go({ q, type: [], author: '', from: '', to: '', sort: 'relevance', page: 0 });
    },
    'form-search'() {
      const q = $('#s-q').value.trim(), from = $('#s-from').value, to = $('#s-to').value;
      const fe = {};
      if (q.length < 2) fe.q = q ? 'Введите не менее 2 символов' : 'Введите запрос';
      if (from && to && from > to) fe.from = 'Дата «с» позже даты «по»';
      if (Object.keys(fe).length) { SS.fields = fe; SS.res = null; SS.err = null; paint(); const el = $(fe.q ? '#s-q' : '#s-from'); if (el) el.focus(); return; }
      go({ q, type: [...document.querySelectorAll('input[name=s-type]:checked')].map(x => x.value), author: $('#s-author').value, from, to, sort: $('#s-sort').value, page: 0 });
    },
    sreset() { SS.fields = {}; const q = params().q; go({ q, type: [], author: '', from: '', to: '', sort: 'relevance', page: 0 }); },
    'sreset-filters'() { A.sreset(); },
    sfacet(b) { const p = params(), t = b.dataset.t; p.type = p.type.length === 1 && p.type[0] === t ? [] : [t]; p.page = 0; go(p); },
    spage(b) { const p = params(); p.page = Math.max(0, +b.dataset.p); go(p); window.scrollTo({ top: 0 }); }
  };
  return { form, views: { search: vSearch }, loaders: { search: loadSearch }, actions, modals: {}, ok: {}, pub: {} };
})();
