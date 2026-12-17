'use strict';
/* ============================================================================
 * Лабораторный модуль (отчёт 6/2): сущности и сценарии из API.md → «Лабораторный API».
 *   ADMIN        — отделения, назначение сотрудников, справочники расходников и оборудования, статистика всех отделений
 *   DOCTOR       — шаблоны исследований (создать / изменить / архивировать), статистика своего отделения
 *   STATISTICIAN — пациенты (поиск, создание), исследования (черновик → результаты → завершение), статистика
 * Порядок работы медсестры: найти/создать пациента → выбрать шаблон → черновик → форма по снимку definition.fields → завершить.
 * Списки пациентов и исследований бэкенд отдаёт обычным массивом (page/size), поэтому фильтры исследований — на клиенте.
 * ========================================================================== */
const Lab = (() => {
  const LS = {
    tpl: [], supply: [], equip: [], tq: '',
    patients: [], pq: '', pErr: '', pBusy: false,
    studies: [], more: false, sp: 0, sf: { status: '', tpl: '', pat: '', from: '', to: '', sort: 'new' },
    deps: [], users: [], assign: {}, items: [], kind: 'SUPPLY', inactive: false,
    stats: null, sErr: '', sm: 'quarter', sy: +todayISO().slice(0, 4), sq: Math.ceil(+todayISO().slice(5, 7) / 3), sfrom: '', sto: todayISO(), sdep: '', stq: ''
  };
  LS.sfrom = todayISO().slice(0, 8) + '01';
  try { LS.assign = JSON.parse(sessionStorage.getItem('medcomplex.assign') || '{}'); } catch (e) { /* нет storage */ }
  const PAGE = 100;
  const day = s => new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone }).format(new Date(s));
  const KIND = { SUPPLY: 'Расходники', EQUIPMENT: 'Оборудование' };
  const nameIn = (list, id) => { const x = list.find(i => i.id === id); return x ? x.name : '№' + id; };
  const TYPE = { NUMBER: 'Число', TEXT: 'Текст' };
  const num = s => parseFloat(String(s).replace(',', '.'));
  const NUM_RE = /^-?\d{1,12}([.,]\d{1,6})?$/;

  /* ============================== ВРАЧ: шаблоны исследований ============================== */
  function vTemplates() {
    const q = LS.tq.trim().toLowerCase(), L = LS.tpl.filter(t => t.name.toLowerCase().includes(q));
    const rows = L.map(t => {
      const d = t.definition;
      return `<tr><td class="n"><b data-notr>${esc(t.name)}</b><span class="sub">${d.fields.length} ${esc(I18n.t('полей'))}: <span data-notr>${esc(d.fields.map(f => f.label).join(', '))}</span></span></td>`
        + `<td data-l="Расходники"><span data-notr>${d.supplyIds.length ? esc(d.supplyIds.map(i => nameIn(LS.supply, i)).join(', ')) : '—'}</span></td>`
        + `<td data-l="Оборудование"><span data-notr>${d.equipment.length ? esc(d.equipment.map(e => `${nameIn(LS.equip, e.equipmentId)} (${fmt(e.units)})`).join(', ')) : '—'}</span></td>`
        + `<td data-l="У.Е." class="r"><b>${fmt(t.units)}</b></td>`
        + `<td data-l="Действия" class="acts-c"><button class="btn sec sm" data-act="tedit" data-id="${t.id}">Изменить</button><button class="btn dng sm" data-act="tarch" data-id="${t.id}">В архив</button></td></tr>`;
    }).join('');
    return [`<div class="row filters"><input type="search" data-live="tsrch" placeholder="Поиск по названию шаблона" aria-label="Поиск шаблонов" value="${esc(LS.tq)}"><span class="sp"></span><button class="btn" data-act="tadd">Новый шаблон</button></div>`
      + `<div class="card"><table class="rt"><thead><tr><th>Шаблон</th><th>Расходники</th><th>Оборудование (У.Е.)</th><th class="r">У.Е.</th><th>Действия</th></tr></thead><tbody id="tb">${rows || `<tr><td class="empty n" colspan="5">${LS.tpl.length ? 'Шаблоны не найдены. Измените запрос.' : 'Шаблонов пока нет. Создайте первый — по нему медсестра будет регистрировать исследования.'}</td></tr>`}</tbody></table></div>`, ''];
  }
  const blankTpl = () => ({ name: '', fields: [{ key: '', label: '', type: 'NUMBER' }], supply: [], equip: {} });
  function collectTpl(t) {
    const fields = [...document.querySelectorAll('.fe-row')].map(r => ({ key: r.querySelector('.fk').value.trim(), label: r.querySelector('.fl').value.trim(), type: r.querySelector('.ft').value }));
    const supply = [...document.querySelectorAll('.sc:checked')].map(c => +c.value), equip = {};
    document.querySelectorAll('.ec:checked').forEach(c => { equip[c.value] = document.querySelector('#eu-' + c.value).value.trim(); });
    t.v = { name: val('name').trim(), fields, supply, equip };
  }
  const costOf = v => r2(Object.values(v.equip).reduce((s, x) => s + (num(x) > 0 ? num(x) : 0), 0));
  const tplModal = (t, v, e) => wrap(t.mode === 'add' ? 'Новый шаблон исследования' : 'Редактирование шаблона', fatal(e)
    + fld('Название шаблона', `<input id="f-name" value="${esc(v.name)}" maxlength="200" placeholder="Например, Биохимическое исследование" autocomplete="off">`, 'name', e)
    + `<fieldset class="fs${e.fields ? ' has-err' : ''}"><legend>Поля результата</legend><div id="f-fields">${v.fields.map((f, i) => `<div class="fe-row"><input class="fk" aria-label="Ключ поля" placeholder="glucose" value="${esc(f.key)}" maxlength="40" autocomplete="off"><input class="fl" aria-label="Подпись поля" placeholder="Глюкоза" value="${esc(f.label)}" maxlength="120" autocomplete="off"><select class="ft" aria-label="Тип поля">${opts(Object.entries(TYPE), f.type)}</select><button class="btn sec sm" type="button" data-act="tfdel" data-i="${i}" aria-label="Удалить поле"${v.fields.length < 2 ? ' disabled' : ''}>✕</button></div>`).join('')}</div>`
    + `<button class="btn sec sm" type="button" data-act="tfadd">+ Добавить поле</button><span class="note">Ключ — латиница и цифры, начинается с буквы; уникален в шаблоне.</span>${e.fields ? `<span class="err">${esc(e.fields)}</span>` : ''}</fieldset>`
    + `<fieldset class="fs${e.supplyIds ? ' has-err' : ''}"><legend>Расходники</legend>${LS.supply.length ? LS.supply.map(s => `<label class="chk"><input class="sc" type="checkbox" value="${s.id}"${v.supply.includes(s.id) ? ' checked' : ''}> <span data-notr>${esc(s.name)}</span></label>`).join('') : '<span class="note">В справочнике нет активных расходников.</span>'}${e.supplyIds ? `<span class="err">${esc(e.supplyIds)}</span>` : ''}</fieldset>`
    + `<fieldset class="fs${e.equipment ? ' has-err' : ''}"><legend>Оборудование и У.Е. за использование</legend>${LS.equip.length ? LS.equip.map(q => `<div class="eq-row"><label class="chk"><input class="ec" type="checkbox" value="${q.id}" data-live="tplcalc"${q.id in v.equip ? ' checked' : ''}> <span data-notr>${esc(q.name)}</span></label><input class="eu" id="eu-${q.id}" data-live="tplcalc" inputmode="decimal" aria-label="У.Е." placeholder="0,0" value="${esc(q.id in v.equip ? v.equip[q.id] : '')}"></div>`).join('') : '<span class="note">В справочнике нет активного оборудования.</span>'}${e.equipment ? `<span class="err">${esc(e.equipment)}</span>` : ''}</fieldset>`
    + `<p class="mu">Стоимость исследования: <b id="tpl-cost">${fmt(costOf(v))}</b> У.Е. <span class="note">(сумма У.Е. по оборудованию; сервер пересчитает её сам)</span></p>`,
    cancelBtn(t) + okBtn(t, t.mode === 'add' ? 'Создать шаблон' : 'Сохранить'), true);
  function okTpl(t) {
    collectTpl(t);
    return submit(t, v => {
      const e = {}, keys = new Set();
      if (!v.name) e.name = 'Введите название'; else if (v.name.length > 200) e.name = 'Не длиннее 200 символов';
      else if (LS.tpl.some(x => x.name.toLowerCase() === v.name.toLowerCase() && x.id !== t.id)) e.name = 'Шаблон с таким названием уже есть';
      if (!v.fields.length) e.fields = 'Добавьте хотя бы одно поле результата';
      for (const f of v.fields) {
        if (!/^[a-z][A-Za-z0-9_]{0,39}$/.test(f.key)) { e.fields = 'Ключ поля: латиница и цифры, начинается со строчной буквы (например, glucose)'; break; }
        if (keys.has(f.key)) { e.fields = `Ключ «${f.key}» повторяется — ключи должны быть уникальны`; break; } keys.add(f.key);
        if (!f.label) { e.fields = 'У каждого поля должна быть подпись'; break; }
      }
      for (const [id, u] of Object.entries(v.equip)) if (!NUM_RE.test(u) || !(num(u) > 0) || num(u) > 1000) { e.equipment = `Для «${nameIn(LS.equip, +id)}» укажите У.Е. от 0,01 до 1000`; break; }
      return e;
    }, v => {
      const body = { name: v.name, fields: v.fields, supplyIds: v.supply, equipment: Object.entries(v.equip).map(([id, u]) => ({ equipmentId: +id, units: num(u) })) };
      return t.mode === 'add' ? Api.labTemplateCreate(body) : Api.labTemplateUpdate(t.id, { ...body, version: t.version });
    }, t.mode === 'add' ? 'Шаблон создан' : 'Шаблон сохранён');
  }
  const tplFromServer = t => {
    const d = t.definition, equip = {}; d.equipment.forEach(e => { equip[e.equipmentId] = String(e.units).replace('.', ','); });
    return { name: t.name, fields: d.fields.map(f => ({ ...f })), supply: [...d.supplyIds], equip };
  };

  /* ============================== МЕДСЕСТРА: пациенты ============================== */
  function vPatients() {
    const L = LS.patients, searched = LS.pq.length >= 2;
    const rows = L.map(p => `<tr><td class="n"><b data-notr>${esc(p.full_name)}</b><span class="sub" data-notr>${esc(p.address || '—')}</span></td><td data-l="Телефон"><span data-notr>${esc(p.phone || '—')}</span></td><td data-l="Действия" class="acts-c"><button class="btn sm" data-act="pstudy" data-id="${p.id}">Создать исследование</button></td></tr>`).join('');
    return [`<form class="row filters" data-form="psearch" novalidate><input id="pq" type="search" placeholder="ФИО или адрес пациента" aria-label="Поиск пациента" value="${esc(LS.pq)}"${LS.pErr ? ' aria-invalid="true"' : ''}><button class="btn" type="submit">Найти</button><span class="sp"></span><button class="btn sec" type="button" data-act="padd">Новый пациент</button></form>`
      + (LS.pErr ? `<span class="err">${esc(LS.pErr)}</span>` : '')
      + `<div class="card"><table class="rt"><thead><tr><th>Пациент</th><th>Телефон</th><th>Действия</th></tr></thead><tbody>${rows || `<tr><td class="empty n" colspan="3">${!searched ? 'Введите не менее 2 символов ФИО или адреса и нажмите «Найти».' : 'Пациент не найден. Проверьте написание или добавьте его в справочник — кнопка «Новый пациент».'}</td></tr>`}</tbody></table></div>`, ''];
  }
  const patientModal = (t, v, e) => wrap('Новый пациент', fatal(e)
    + fld('ФИО', `<input id="f-fullName" value="${esc(v.fullName)}" maxlength="200" autocomplete="off">`, 'fullName', e)
    + fld('Адрес', `<input id="f-address" value="${esc(v.address)}" maxlength="300" autocomplete="off">`, 'address', e)
    + fld('Телефон', `<input id="f-phone" type="tel" value="${esc(v.phone)}" maxlength="40" placeholder="+375 00 000-00-00" autocomplete="off">`, 'phone', e),
    cancelBtn(t) + okBtn(t, 'Добавить'), true);
  const okPatient = t => {
    t.v = { fullName: val('fullName').trim(), address: val('address').trim(), phone: val('phone').trim() };
    return submit(t, v => {
      const e = {};
      if (!v.fullName) e.fullName = 'Введите ФИО'; else if (v.fullName.length > 200) e.fullName = 'Не длиннее 200 символов';
      if (v.phone && !/^[+\d][\d\s()\-]{5,39}$/.test(v.phone)) e.phone = 'Телефон: цифры, пробелы, скобки и дефис';
      return e;
    }, async v => { const p = await Api.labPatientCreate(v); LS.pq = p.full_name; }, 'Пациент добавлен');
  };

  /* ============================== МЕДСЕСТРА: исследования ============================== */
  const sdate = s => s.completed_at || s.created_at;
  function filteredStudies() {
    const f = LS.sf, q = f.pat.trim().toLowerCase();
    const L = LS.studies.filter(s => (!f.status || (f.status === 'done') === !!s.completed_at) && (!f.tpl || String(s.template_id) === f.tpl) && (!q || s.patient_name.toLowerCase().includes(q))
      && (!f.from || day(sdate(s)) >= f.from) && (!f.to || day(sdate(s)) <= f.to));
    L.sort((a, b) => f.sort === 'old' ? a.id - b.id : f.sort === 'units' ? b.units - a.units : f.sort === 'patient' ? a.patient_name.localeCompare(b.patient_name, 'ru') : b.id - a.id);
    return L;
  }
  const studyRows = L => L.map(s => `<tr><td data-l="№">${s.id}</td><td data-l="Дата">${esc(dd(sdate(s)))}</td><td class="n"><b data-notr>${esc(s.patient_name)}</b><span class="sub" data-notr>${esc(s.template_name)}</span></td>`
    + `<td data-l="Статус">${s.completed_at ? badge('Завершено', 'ok') : badge('Черновик', 'warn')}</td><td data-l="У.Е." class="r">${fmt(s.units)}</td>`
    + `<td data-l="Действия" class="acts-c"><button class="btn sm ${s.completed_at ? 'sec' : ''}" data-act="sopen" data-id="${s.id}">${s.completed_at ? 'Открыть' : 'Заполнить'}</button></td></tr>`).join('');
  function vStudies() {
    const f = LS.sf, L = filteredStudies(), badRange = f.from && f.to && f.from > f.to;
    return [`<div class="row filters"><select data-act="sfstatus" aria-label="Статус">${opts([['', 'Все статусы'], ['draft', 'Черновики'], ['done', 'Завершённые']], f.status)}</select>`
      + `<select data-act="sftpl" aria-label="Шаблон">${opts([['', 'Все шаблоны']].concat(LS.tpl.map(t => [t.id, t.name])), f.tpl)}</select>`
      + `<input type="search" data-live="sfpat" placeholder="Пациент" aria-label="Фильтр по пациенту" value="${esc(f.pat)}">`
      + `<label class="inl-l">с <input type="date" data-act="sffrom" aria-label="Дата с" value="${esc(f.from)}"></label><label class="inl-l">по <input type="date" data-act="sfto" aria-label="Дата по" value="${esc(f.to)}"></label>`
      + `<select data-act="sfsort" aria-label="Сортировка">${opts([['new', 'Сначала новые'], ['old', 'Сначала старые'], ['units', 'По У.Е.'], ['patient', 'По пациенту']], f.sort)}</select>`
      + `<button class="btn sec" data-act="sfreset">Сбросить</button><span class="sp"></span><button class="btn" data-act="sadd">Новое исследование</button></div>`
      + (badRange ? `<div class="alert" role="alert">Дата «с» позже даты «по» — измените период.</div>` : '')
      + `<p class="mu" id="s-count">${esc(I18n.t('Показано {n} из {m}', { n: L.length, m: LS.studies.length }))}</p>`
      + `<div class="card"><table class="rt"><thead><tr><th>№</th><th>Дата</th><th>Пациент / шаблон</th><th>Статус</th><th class="r">У.Е.</th><th>Действия</th></tr></thead><tbody id="sb">${studyRows(L) || `<tr><td class="empty n" colspan="6">${LS.studies.length ? 'По выбранным фильтрам исследований нет. Измените фильтры или нажмите «Сбросить».' : 'Исследований пока нет. Найдите пациента и создайте первое исследование.'}</td></tr>`}</tbody></table>${LS.more ? `<div class="pager"><button class="btn sec sm" data-act="smore">Показать ещё</button></div>` : ''}</div>`, ''];
  }
  const studyModal = (t, v, e) => wrap('Новое исследование', fatal(e)
    + (v.patient ? `<p class="mu">Пациент: <b data-notr>${esc(v.patient.name)}</b> <button class="btn sec sm" type="button" data-act="spatclear">Изменить</button></p>`
      : fld('Пациент', `<input id="f-pq" type="search" data-live="pfind" placeholder="Начните вводить ФИО (от 2 символов)" autocomplete="off" value="${esc(v.pq || '')}"><select id="f-patient" size="5" aria-label="Найденные пациенты"></select><span class="note" id="pf-hint">Введите ФИО или адрес пациента</span>`, 'patientId', e))
    + fld('Шаблон исследования', `<select id="f-tpl">${opts([['', 'Выберите шаблон…']].concat(LS.tpl.map(x => [x.id, `${x.name} · ${fmt(x.units)} У.Е.`])), v.tpl)}</select>`, 'templateId', e),
    cancelBtn(t) + okBtn(t, 'Создать черновик'), true);
  async function okStudy(t) {
    const v = t.v; v.tpl = val('tpl'); if (!v.patient) { const s = $('#f-patient'); v.patient = s && s.value ? { id: +s.value, name: s.options[s.selectedIndex].text } : null; }
    const err = {}; if (!v.patient) err.patientId = 'Выберите пациента из списка'; if (!v.tpl) err.templateId = 'Выберите шаблон';
    t.err = err; if (Object.keys(err).length) return showModal();
    t.busy = true; showModal();
    try {
      const s = await Api.labStudyCreate(+v.tpl, v.patient.id);
      ui.modal = { k: 'complete', study: s, v: {}, err: {} }; showModal(); toast('Черновик создан — введите результаты');
      await load(LOAD[ui.route], { silent: true });
    } catch (e) { if (!SES) return; t.busy = false; t.err = Object.assign({}, e.fields || {}); if (!Object.keys(t.err).length || e.status !== 400) t.err._ = e.message; showModal(); }
  }
  function completeModal(t, v, e) {
    const s = t.study, done = !!s.completed_at, r = s.results || {};
    const rows = s.definition.fields.map(f => {
      const cur = done ? (r[f.key] == null ? '' : String(r[f.key])) : (f.key in v ? v[f.key] : '');
      return fld(`<span data-notr>${esc(f.label)}</span> <span class="note">· ${esc(I18n.t(TYPE[f.type]))}</span>`, `<input id="f-r-${esc(f.key)}" ${f.type === 'NUMBER' ? 'inputmode="decimal" placeholder="0,0"' : 'maxlength="500"'} value="${esc(done ? cur.replace('.', I18n.lang === 'en' ? '.' : ',') : cur)}"${done ? ' readonly' : ''} autocomplete="off" data-notr>`, f.key, e);
    }).join('');
    return wrap(done ? 'Исследование завершено' : 'Ввод результатов', fatal(e)
      + `<p class="mu"><b data-notr>${esc(s.patient_name)}</b> · <span data-notr>${esc(s.template_name)}</span> · ${fmt(s.units)} У.Е.${done ? ` · ${esc(dtm(s.completed_at))}` : ''}</p>` + rows
      + (done ? '' : `<p class="note">После завершения изменить результаты нельзя. Не вносите лишние персональные данные.</p>`),
      done ? `<button class="btn sec" type="button" data-act="close">Закрыть</button>` : cancelBtn(t) + okBtn(t, 'Сохранить и завершить'), !done);
  }
  function okComplete(t) {
    const fields = t.study.definition.fields; t.v = {};
    fields.forEach(f => { t.v[f.key] = val('r-' + f.key).trim(); });
    return submit(t, v => {
      const e = {};
      fields.forEach(f => {
        if (f.type === 'NUMBER') { if (!NUM_RE.test(v[f.key])) e[f.key] = 'Введите число, например 5,4'; }
        else if (!v[f.key]) e[f.key] = 'Заполните поле'; else if (v[f.key].length > 500) e[f.key] = 'Не длиннее 500 символов';
      });
      return e;
    }, v => { const res = {}; fields.forEach(f => { res[f.key] = f.type === 'NUMBER' ? num(v[f.key]) : v[f.key]; }); return Api.labStudyComplete(t.study.id, res); }, 'Исследование завершено');
  }

  /* ============================== СТАТИСТИКА (все роли) ============================== */
  function statsQuery() {
    if (LS.sm === 'range') {
      if (!LS.sfrom || !LS.sto) return { err: 'Укажите обе даты периода' };
      if (LS.sfrom > LS.sto) return { err: 'Дата «с» позже даты «по» — измените период' };
      return { q: { from: LS.sfrom, to: LS.sto } };
    }
    return { q: LS.sm === 'quarter' ? { year: LS.sy, quarter: LS.sq } : { year: LS.sy } };
  }
  function vStats() {
    const yrs = []; for (let y = +todayISO().slice(0, 4); y >= +todayISO().slice(0, 4) - 5; y--) yrs.push([y, y]);
    const ctl = `<div class="row filters"><select data-act="stmode" aria-label="Тип периода">${opts([['quarter', 'Квартал'], ['year', 'Год'], ['range', 'Интервал дат']], LS.sm)}</select>`
      + (LS.sm === 'range' ? `<label class="inl-l">с <input type="date" data-act="stfrom" aria-label="Дата с" value="${esc(LS.sfrom)}"></label><label class="inl-l">по <input type="date" data-act="stto" aria-label="Дата по" value="${esc(LS.sto)}"></label>`
        : `<select data-act="styear" aria-label="Год">${opts(yrs, LS.sy)}</select>` + (LS.sm === 'quarter' ? `<select data-act="stq" aria-label="Квартал">${opts([[1, 'I квартал'], [2, 'II квартал'], [3, 'III квартал'], [4, 'IV квартал']], LS.sq)}</select>` : ''))
      + `<input type="search" data-live="sttype" placeholder="Тип исследования" aria-label="Фильтр по типу исследования" value="${esc(LS.stq)}">`;
    const S = LS.stats || [], tq = LS.stq.trim().toLowerCase();
    const depSel = SES.user.role === 'ADMIN' && S.length > 1 ? `<select data-act="stdep" aria-label="Отделение">${opts([['', 'Все отделения']].concat(S.map(d => [d.department_id, d.department_name])), LS.sdep)}</select>` : '';
    const view = S.filter(d => !LS.sdep || String(d.department_id) === LS.sdep).map(d => ({ ...d, by_type: d.by_type.filter(t => !tq || t.template_name.toLowerCase().includes(tq)) })).filter(d => d.by_type.length);
    const tot = view.reduce((a, d) => ({ n: a.n + d.by_type.reduce((s, t) => s + t.study_count, 0), u: a.u + d.by_type.reduce((s, t) => s + t.units, 0) }), { n: 0, u: 0 });
    const body = LS.sErr ? `<div class="alert" role="alert">${esc(LS.sErr)}</div>`
      : !view.length ? `<p class="empty">${S.length ? 'По фильтрам ничего не найдено.' : 'За выбранный период завершённых исследований нет. Измените период.'}</p>`
      : `<div class="stats"><div class="st"><small>Завершённых исследований</small><b>${tot.n}</b></div><div class="st"><small>Сумма У.Е.</small><b>${fmt(tot.u)}</b></div><div class="st"><small>Отделений</small><b>${view.length}</b></div></div>`
        + view.map(d => `<div class="card"><h2 class="card-h" data-notr>${esc(d.department_name)}</h2><table class="rt"><thead><tr><th>Тип исследования</th><th class="r">Исследований</th><th class="r">У.Е.</th><th class="r">Доля</th></tr></thead><tbody>${d.by_type.map(t => `<tr><td class="n"><b data-notr>${esc(t.template_name)}</b></td><td data-l="Исследований" class="r">${t.study_count}</td><td data-l="У.Е." class="r">${fmt(t.units)}</td><td data-l="Доля" class="r">${d.units ? pctOf(t.units / d.units) : '—'}</td></tr>`).join('')}<tr class="tot"><td class="n">Итого по отделению</td><td data-l="Исследований" class="r">${d.by_type.reduce((s, t) => s + t.study_count, 0)}</td><td data-l="У.Е." class="r">${fmt(d.by_type.reduce((s, t) => s + t.units, 0))}</td><td></td></tr></tbody></table></div>`).join('');
    return [ctl + depSel + `<span class="sp"></span><button class="btn sec" data-act="stcsv"${view.length ? '' : ' disabled'}>Скачать CSV</button></div>` + body, ''];
  }
  const pctOf = x => (Math.round(x * 1000) / 10).toFixed(1).replace('.', I18n.lang === 'en' ? '.' : ',') + '%';
  async function loadStats() {
    const r = statsQuery(); LS.sErr = r.err || '';
    LS.stats = r.err ? [] : await Api.labStats(r.q);
  }

  /* ============================== АДМИН: отделения и справочники ============================== */
  function vDeps() {
    const emp = LS.users.filter(u => u.active && (u.role === 'DOCTOR' || u.role === 'STATISTICIAN'));
    return [`<div class="row"><h2 class="sec-h">Отделения</h2><span class="sp"></span><button class="btn" data-act="dadd">Новое отделение</button></div>`
      + `<div class="card"><table class="rt"><thead><tr><th>№</th><th>Название</th></tr></thead><tbody>${LS.deps.map(d => `<tr><td data-l="№">${d.id}</td><td class="n"><b data-notr>${esc(d.name)}</b></td></tr>`).join('') || '<tr><td class="empty n" colspan="2">Отделений пока нет. Создайте первое.</td></tr>'}</tbody></table></div>`
      + `<h2 class="sec-h">Назначение сотрудников</h2><p class="note">Врач и медсестра работают с шаблонами и исследованиями своего отделения. Повторное назначение заменяет прежнее. Сервер не отдаёт текущее назначение, поэтому здесь показаны назначения, сделанные в этом сеансе.</p>`
      + `<div class="card"><table class="rt"><thead><tr><th>Сотрудник</th><th>Роль</th><th>Отделение</th><th>Действия</th></tr></thead><tbody>${emp.map(u => `<tr><td class="n"><b data-notr>${esc(u.fullName)}</b><span class="sub" data-notr>${esc(u.email)}</span></td><td data-l="Роль">${esc(I18n.t(ROLE[u.role].label))}</td>`
        + `<td data-l="Отделение"><select id="dep-${u.id}" aria-label="Отделение: ${esc(u.fullName)}">${opts([['', 'Выберите…']].concat(LS.deps.map(d => [d.id, d.name])), LS.assign[u.id] || '')}</select></td>`
        + `<td data-l="Действия" class="acts-c"><button class="btn sm" data-act="dassign" data-id="${u.id}">Назначить</button></td></tr>`).join('') || '<tr><td class="empty n" colspan="4">Нет активных врачей и медсестёр. Создайте учётные записи на вкладке «Сотрудники».</td></tr>'}</tbody></table></div>`, ''];
  }
  const nameModal = title => (t, v, e) => wrap(title, fatal(e) + fld('Название', `<input id="f-name" value="${esc(v.name)}" maxlength="120" autocomplete="off">`, 'name', e), cancelBtn(t) + okBtn(t, 'Добавить'), true);
  function vItems() {
    const L = LS.items;
    return [`<div class="row filters"><div class="seg" role="tablist" aria-label="Тип справочника">${Object.entries(KIND).map(([k, l]) => `<button type="button" role="tab" aria-selected="${LS.kind === k}" data-act="ikind" data-k="${k}">${l}</button>`).join('')}</div>`
      + `<label class="chk"><input type="checkbox" data-act="iinact"${LS.inactive ? ' checked' : ''}> Показывать отключённые</label><span class="sp"></span><button class="btn" data-act="iadd">${LS.kind === 'SUPPLY' ? 'Добавить расходник' : 'Добавить оборудование'}</button></div>`
      + `<div class="card"><table class="rt"><thead><tr><th>Название</th><th>Статус</th><th>Действия</th></tr></thead><tbody>${L.map(i => `<tr><td class="n"><b data-notr>${esc(i.name)}</b></td><td data-l="Статус">${i.active ? badge('Активна', 'ok') : badge('Отключена', 'off')}</td><td data-l="Действия" class="acts-c"><button class="btn sm ${i.active ? 'sec' : ''}" data-act="iactive" data-id="${i.id}">${i.active ? 'Отключить' : 'Включить'}</button></td></tr>`).join('') || '<tr><td class="empty n" colspan="3">Позиций нет. Добавьте первую.</td></tr>'}</tbody></table></div>`, ''];
  }

  /* ------------------------------ загрузка данных ------------------------------ */
  const loadTpls = async () => { [LS.tpl, LS.supply, LS.equip] = await Promise.all([Api.labTemplates(), Api.labItems('SUPPLY'), Api.labItems('EQUIPMENT')]); };
  async function loadStudies() {
    const [st, tp] = await Promise.all([Api.labStudies(0, PAGE), Api.labTemplates()]);
    LS.studies = st; LS.sp = 0; LS.more = st.length === PAGE; LS.tpl = tp;
    const id = +ui.hq.get('study');                       // переход из поиска: #nurse?study=ID
    if (id) { const s = st.find(x => x.id === id); if (s) setTimeout(() => A.sopen({ dataset: { id } }), 0); }
  }
  const rerenderStudies = () => { const L = filteredStudies(); const b = $('#sb'); if (!b) return paint(); b.innerHTML = studyRows(L) || `<tr><td class="empty n" colspan="6">По выбранным фильтрам исследований нет.</td></tr>`; const c = $('#s-count'); if (c) c.textContent = I18n.t('Показано {n} из {m}', { n: L.length, m: LS.studies.length }); I18n.apply(b); };

  const A = {
    /* шаблоны */
    tsrch(t) { LS.tq = t.value; const b = $('#tb'); const [m] = vTemplates(); const d = document.createElement('div'); d.innerHTML = m; b.innerHTML = d.querySelector('#tb').innerHTML; I18n.apply(b); },
    tadd() { ui.modal = { k: 'tpl', mode: 'add', v: blankTpl() }; showModal(); },
    tedit(t) {
      const x = LS.tpl.find(i => i.id == t.dataset.id); if (!x) return;
      ui.modal = { k: 'tpl', mode: 'edit', id: x.id, version: x.version, v: tplFromServer(x), sync: m => { const y = LS.tpl.find(i => i.id === m.id); if (y) m.version = y.version; } }; showModal();
    },
    tfadd() { const t = ui.modal; collectTpl(t); t.v.fields.push({ key: '', label: '', type: 'NUMBER' }); showModal(); },
    tfdel(b) { const t = ui.modal; collectTpl(t); t.v.fields.splice(+b.dataset.i, 1); showModal(); },
    tplcalc() { const t = { v: null }; collectTpl(t); const c = $('#tpl-cost'); if (c) c.textContent = fmt(costOf(t.v)); },
    async tarch(b) {
      const x = LS.tpl.find(i => i.id == b.dataset.id); if (!x) return;
      if (!(await askConfirm({ title: 'Архивировать шаблон?', text: `«${x.name}» исчезнет из списка, по нему нельзя будет создавать новые исследования. Уже созданные исследования сохранятся.`, ok: 'В архив', danger: true }))) return;
      return act(() => Api.labTemplateArchive(x.id, x.version), 'Шаблон архивирован');
    },
    /* пациенты */
    'form-psearch'() {
      LS.pq = $('#pq').value.trim(); LS.pErr = '';
      if (LS.pq.length < 2) { LS.pErr = 'Введите не менее 2 символов'; LS.patients = []; return paint(); }
      return load(LOAD['nurse-patients']);
    },
    padd() { ui.modal = { k: 'patient', v: { fullName: '', address: '', phone: '' } }; showModal(); },
    pstudy(b) { const p = LS.patients.find(x => x.id == b.dataset.id); if (p) { ui.modal = { k: 'study', v: { patient: { id: p.id, name: p.full_name }, tpl: '' } }; showModal(); } },
    /* исследования */
    sadd() { ui.modal = { k: 'study', v: { patient: null, tpl: '' } }; showModal(); },
    spatclear() { const t = ui.modal; t.v.patient = null; showModal(); },
    pfind(inp) {
      clearTimeout(LS.pfTimer);
      LS.pfTimer = setTimeout(async () => {
        const q = inp.value.trim(), sel = $('#f-patient'), hint = $('#pf-hint'); if (!sel) return;
        if (q.length < 2) { sel.innerHTML = ''; hint.textContent = I18n.t('Введите ФИО или адрес пациента'); return; }
        try {
          const L = await Api.labPatients(q, 0, 20);
          sel.innerHTML = L.map(p => `<option value="${p.id}">${esc(p.full_name)}${p.address ? ' — ' + esc(p.address) : ''}</option>`).join('');
          hint.textContent = L.length ? I18n.t('Выберите пациента из списка') : I18n.t('Пациент не найден — добавьте его на вкладке «Пациенты»');
          if (L.length === 1) sel.selectedIndex = 0;
        } catch (e) { hint.textContent = e.message; }
      }, 350);
    },
    sopen(b) {
      const s = LS.studies.find(x => x.id == b.dataset.id); if (!s) return;
      ui.modal = { k: 'complete', study: s, v: {}, err: {} }; showModal();
    },
    smore() { return (async () => { try { const r = await Api.labStudies(LS.sp + 1, PAGE); LS.sp++; LS.studies.push(...r); LS.more = r.length === PAGE; paint(); } catch (e) { toast(e.message, true); } })(); },
    sfstatus(t) { LS.sf.status = t.value; rerenderStudies(); },
    sftpl(t) { LS.sf.tpl = t.value; rerenderStudies(); },
    sfpat(t) { LS.sf.pat = t.value; rerenderStudies(); },
    sffrom(t) { LS.sf.from = t.value; paint(); },
    sfto(t) { LS.sf.to = t.value; paint(); },
    sfsort(t) { LS.sf.sort = t.value; rerenderStudies(); },
    sfreset() { LS.sf = { status: '', tpl: '', pat: '', from: '', to: '', sort: 'new' }; paint(); },
    /* статистика */
    stmode(t) { LS.sm = t.value; return load(LOAD[ui.route], { silent: true }); },
    styear(t) { LS.sy = +t.value; return load(LOAD[ui.route], { silent: true }); },
    stq(t) { LS.sq = +t.value; return load(LOAD[ui.route], { silent: true }); },
    stfrom(t) { LS.sfrom = t.value; return load(LOAD[ui.route], { silent: true }); },
    stto(t) { LS.sto = t.value; return load(LOAD[ui.route], { silent: true }); },
    stdep(t) { LS.sdep = t.value; paint(); },
    sttype(t) { LS.stq = t.value; clearTimeout(LS.stT); LS.stT = setTimeout(paint, 250); },
    stcsv() {
      const rows = [['Отделение', 'Тип исследования', 'Исследований', 'У.Е.']];
      (LS.stats || []).forEach(d => d.by_type.forEach(t => rows.push([d.department_name, t.template_name, t.study_count, String(t.units).replace('.', ',')])));
      saveBlob(new Blob(['\ufeff' + rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `statistics-${todayISO()}.csv`);
    },
    /* админ */
    dadd() { ui.modal = { k: 'dept', v: { name: '' } }; showModal(); },
    async dassign(b) {
      const u = LS.users.find(x => x.id == b.dataset.id), sel = $('#dep-' + b.dataset.id); if (!u || !sel.value) return toast('Выберите отделение', true);
      if (await act(() => Api.labAssign(u.id, +sel.value), 'Сотрудник назначен в отделение')) { LS.assign[u.id] = sel.value; try { sessionStorage.setItem('medcomplex.assign', JSON.stringify(LS.assign)); } catch (e) { /* ignore */ } paint(); }
    },
    ikind(b) { LS.kind = b.dataset.k; return load(LOAD['admin-items'], { silent: true }); },
    iinact(t) { LS.inactive = t.checked; return load(LOAD['admin-items'], { silent: true }); },
    iadd() { ui.modal = { k: 'item', v: { name: '' } }; showModal(); },
    async iactive(b) {
      const i = LS.items.find(x => x.id == b.dataset.id); if (!i) return;
      if (i.active && !(await askConfirm({ title: 'Отключить позицию?', text: `«${i.name}» нельзя будет выбрать в новых шаблонах. Существующие шаблоны не изменятся.`, ok: 'Отключить', danger: true }))) return;
      return act(() => Api.labItemActive(i.id, !i.active), i.active ? 'Позиция отключена' : 'Позиция включена');
    }
  };

  const nameOnly = (call, okMsg) => t => { t.v = { name: val('name').trim() }; return submit(t, v => { const e = {}; if (!v.name) e.name = 'Введите название'; else if (v.name.length > 120) e.name = 'Не длиннее 120 символов'; return e; }, v => call(v.name), okMsg); };

  return {
    views: { doctor: vTemplates, 'doctor-stats': vStats, nurse: vStudies, 'nurse-patients': vPatients, 'nurse-stats': vStats, 'admin-lab': vDeps, 'admin-items': vItems, 'admin-stats': vStats },
    loaders: {
      doctor: loadTpls, nurse: loadStudies,
      'nurse-patients': async () => {
        const q = ui.hq.get('q'); if (q != null && q !== LS.pq) { LS.pq = q; LS.pErr = ''; }
        LS.tpl = await Api.labTemplates();
        LS.patients = LS.pq.length >= 2 ? await Api.labPatients(LS.pq) : [];
      },
      'doctor-stats': loadStats, 'nurse-stats': loadStats, 'admin-stats': loadStats,
      'admin-lab': async () => { [LS.deps, LS.users] = await Promise.all([Api.labDepartments(), listAll('/users')]); },
      'admin-items': async () => { LS.items = await Api.labItems(LS.kind, LS.inactive); }
    },
    actions: A,
    modals: { tpl: tplModal, patient: patientModal, study: studyModal, complete: completeModal, dept: nameModal('Новое отделение'), item: (t, v, e) => nameModal(LS.kind === 'SUPPLY' ? 'Новый расходник' : 'Новое оборудование')(t, v, e) },
    ok: { tpl: okTpl, patient: okPatient, study: okStudy, complete: okComplete, dept: nameOnly(n => Api.labDepartmentCreate(n), 'Отделение создано'), item: nameOnly(n => Api.labItemCreate(LS.kind, n), 'Позиция добавлена') }
  };
})();
