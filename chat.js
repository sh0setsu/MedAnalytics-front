'use strict';
/* ============================================================================
 * Чат — групповая рассылка (спринт 5): сообщение получают все, кто сейчас online.
 * Зависит от api.js (Api, CFG, ApiError) и app.js (esc, $, tm, SES, ROLE, paint, toast) —
 * последние используются только во время работы, поэтому порядок загрузки: api.js → chat.js → app.js.
 *
 * Весь «контракт» с бэкендом сосредоточен в блоке ADAPTER ниже (norm*, Api.chat*) — если API из задания 5/2
 * отличается по путям или именам полей, правится только он. Описание: docs/CHAT_API.md.
 * ========================================================================== */
const Chat = (() => {
  const C = Object.assign({ pollMs: 3000, pageSize: 50, maxLength: 2000, wsUrl: null }, CFG.chat || {});
  const QUICK = ['Здравствуйте!', 'Принято, спасибо', 'Уточните, пожалуйста', 'Проблема решена'];
  const S = { msgs: [], parts: [], lastId: 0, hasMore: false, conn: 'wait', q: '', search: false, side: false, text: '', err: '', older: false, unseen: 0, typing: null };
  let timer = null, ws = null, fails = 0, tick_n = 0, tmpSeq = 0, active = false, typingT = null;

  /* ======================= ADAPTER: форма ответов бэкенда → внутренняя модель ======================= */
  const list = r => Array.isArray(r) ? r : (r && (r.items || r.content)) || [];
  const normMsg = m => ({
    id: m.id,
    senderId: m.senderId != null ? m.senderId : m.sender && m.sender.id,
    name: m.senderName || (m.sender && m.sender.fullName) || 'Сотрудник',
    role: m.senderRole || (m.sender && m.sender.role) || '',
    text: m.text != null ? m.text : m.content,
    at: m.sentAt || m.createdAt,
    system: m.type === 'SYSTEM'
  });
  const normPart = p => ({ id: p.id != null ? p.id : p.userId, name: p.fullName || p.name, role: p.role, online: p.online !== false });
  /* ================================================================================================ */

  const me = () => SES && SES.user;
  const initials = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const roleL = r => (ROLE[r] ? ROLE[r].label : '');
  const isMine = m => me() && m.senderId === me().id;
  const dayKey = s => new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone }).format(new Date(s));
  const dayLabel = s => {
    const k = dayKey(s), t = dayKey(new Date()), y = dayKey(new Date(Date.now() - 864e5));
    return k === t ? 'Сегодня' : k === y ? 'Вчера' : dmy(k);
  };
  function hl(text, q) {
    if (!q) return esc(text);
    const low = text.toLowerCase(), ql = q.toLowerCase();
    let i = 0, out = '';
    for (let j; (j = low.indexOf(ql, i)) >= 0; i = j + ql.length) out += esc(text.slice(i, j)) + '<mark>' + esc(text.slice(j, j + ql.length)) + '</mark>';
    return out + esc(text.slice(i));
  }
  const sortMsgs = () => S.msgs.sort((a, b) => (a.id && b.id ? a.id - b.id : new Date(a.at) - new Date(b.at)));
  function sys(text, bad) { S.msgs.push({ sysText: text, bad: !!bad, at: new Date().toISOString(), local: true }); }

  /* ------------------------------------------ разметка ------------------------------------------ */
  function bubble(m) {
    const mine = m.pending || m.failed || isMine(m);
    const cls = 'msg' + (mine ? ' mine' : '') + (m.pending ? ' pending' : '') + (m.failed ? ' failed' : '');
    const meta = tm(m.at) + (m.pending ? ' · отправляется…' : '');
    const retry = m.failed ? `<div class="retry"><span>Не отправлено: ${esc(m.error)}</span><button class="btn sec" type="button" data-act="chat-retry" data-tmp="${m.tmp}">Повторить</button><button class="btn sec" type="button" data-act="chat-drop" data-tmp="${m.tmp}">Удалить</button></div>` : '';
    return `<div class="${cls}"${m.id ? ` data-id="${m.id}"` : ''}>${mine ? '' : `<span class="av" aria-hidden="true">${esc(initials(m.name))}</span>`}`
      + `<div class="bub">${mine ? '' : `<span class="who-n">${esc(m.name)}${m.role ? ` <span class="role">· ${esc(roleL(m.role))}</span>` : ''}</span>`}`
      + `<span class="txt">${hl(m.text, S.q)}</span><span class="meta">${esc(meta)}</span>${retry}</div></div>`;
  }
  function logHTML() {
    const q = S.q.trim().toLowerCase();
    let L = S.msgs;
    if (q) L = L.filter(m => !m.sysText && m.text.toLowerCase().includes(q));
    if (!L.length) return q ? `<p class="empty">По запросу «${esc(S.q)}» ничего не найдено среди загруженных сообщений.</p>`
      : `<p class="empty">Сообщений пока нет.<br><span class="mu">Напишите первое — его получат все, кто сейчас в сети.</span></p>`;
    let h = S.hasMore && !q ? `<button class="btn sec sm older" type="button" data-act="chat-older"${S.older ? ' disabled' : ''}>${S.older ? 'Загрузка…' : 'Показать более ранние'}</button>` : '', last = '';
    L.forEach(m => {
      const k = dayKey(m.at); if (k !== last) { h += `<div class="day-sep">${esc(dayLabel(m.at))}</div>`; last = k; }
      h += m.sysText ? `<div class="sys${m.bad ? ' bad' : ''}" role="status">${esc(m.sysText)}</div>` : bubble(m);
    });
    return h;
  }
  const usersHTML = () => {
    const P = [...S.parts].sort((a, b) => (b.online - a.online) || String(a.name).localeCompare(b.name, 'ru'));
    return P.length ? P.map(p => `<li class="chat-user${p.online ? '' : ' off'}"><span class="av" aria-hidden="true">${esc(initials(p.name))}</span><span><span class="nm">${esc(p.name)}${me() && p.id === me().id ? ' (вы)' : ''}</span><span class="sub">${esc(roleL(p.role))}</span></span><span class="sp"></span><span class="dot" title="${p.online ? 'В сети' : 'Не в сети'}"></span><span class="note">${p.online ? 'в сети' : 'не в сети'}</li>`).join('')
      : '<li class="empty">Список участников пуст</li>';
  };
  const connText = () => ({ ok: 'Подключено', wait: 'Подключение…', down: 'Нет связи' }[S.conn]);
  const subText = () => { const n = S.parts.filter(p => p.online).length; return `${n} в сети · рассылка всем online`; };
  const banner = () => S.conn === 'down' ? '<div class="alert warn" role="alert" style="margin:8px 16px 0">Нет связи с сервером. Сообщения не уйдут, пока соединение не восстановится — мы продолжаем переподключаться.</div>' : '';

  function html() {
    const left = C.maxLength - S.text.length;
    return `<div class="chat"><aside class="chat-side${S.side ? ' open' : ''}" id="chat-side"><div class="row" style="padding:8px 16px 0"><h2 style="padding:6px 0">Участники</h2><span class="sp"></span><button class="btn sec sm users-btn" type="button" data-act="chat-users">Закрыть</button></div><ul class="chat-users" id="chat-users">${usersHTML()}</ul></aside>`
      + `<section class="chat-main"><header class="chat-head"><div class="ttl"><b>Общий чат</b><small id="chat-sub">${esc(subText())}</small></div><span class="conn ${S.conn}" id="chat-conn"><span class="dot"></span><span class="lbl">${connText()}</span></span>`
      + `<button class="btn sec sm users-btn" type="button" data-act="chat-users">Участники</button><button class="btn sec sm" type="button" data-act="chat-search" aria-pressed="${S.search}">Поиск</button></header>`
      + (S.search ? `<div class="chat-search"><input id="chat-q" type="search" placeholder="Поиск по истории сообщений" aria-label="Поиск по истории" value="${esc(S.q)}" autocomplete="off"><span class="mu" id="chat-found"></span><button class="btn sec sm" type="button" data-act="chat-clear">Закрыть</button></div>` : '')
      + `<div id="chat-banner">${banner()}</div><div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-label="История сообщений">${logHTML()}</div>`
      + `<div class="typing" id="chat-typing" aria-live="polite">${S.typing ? esc(S.typing) + ' печатает…' : ''}</div>`
      + `<div class="chat-quick" aria-label="Быстрые ответы">${QUICK.map(t => `<button class="chip" type="button" data-act="chat-quick" data-t="${esc(t)}">${esc(t)}</button>`).join('')}</div>`
      + `<form class="chat-compose" data-form="chat" novalidate><textarea id="chat-text" rows="1" placeholder="Введите сообщение…" aria-label="Текст сообщения" aria-describedby="chat-err"${S.err ? ' aria-invalid="true"' : ''}>${esc(S.text)}</textarea><button class="btn send" type="submit" aria-label="Отправить сообщение" title="Отправить (Enter)">➤</button></form>`
      + `<div class="compose-meta"><span class="err" id="chat-err" role="alert"${S.err ? '' : ' hidden'}>${esc(S.err)}</span><span class="sp"></span><span id="chat-count" class="${left < 0 ? 'over' : ''}">${S.text.length}/${C.maxLength}</span></div></section></div>`;
  }

  /* ------------------------------------ частичные обновления ------------------------------------ */
  function renderLog(force) {
    const el = $('#chat-log'); if (!el) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    el.innerHTML = logHTML();
    if (force || near) { el.scrollTop = el.scrollHeight; S.unseen = 0; }
    const f = $('#chat-found'); if (f) f.textContent = S.q.trim() ? `Найдено: ${S.msgs.filter(m => !m.sysText && m.text.toLowerCase().includes(S.q.trim().toLowerCase())).length}` : (S.hasMore ? 'Поиск по загруженным' : '');
    const nb = $('#chat-newbtn'); if (nb) nb.hidden = !S.unseen;
  }
  function renderMeta() {
    const c = $('#chat-conn'); if (c) { c.className = 'conn ' + S.conn; c.innerHTML = `<span class="dot"></span><span class="lbl">${connText()}</span>`; }
    const s = $('#chat-sub'); if (s) s.textContent = subText();
    const b = $('#chat-banner'); if (b) b.innerHTML = banner();
    const u = $('#chat-users'); if (u) u.innerHTML = usersHTML();
    const t = $('#chat-typing'); if (t) t.textContent = S.typing ? S.typing + ' печатает…' : '';
  }
  function setErr(t) {
    S.err = t || '';
    const e = $('#chat-err'); if (e) { e.textContent = S.err; e.hidden = !S.err; }
    const ta = $('#chat-text'); if (ta) { if (S.err) ta.setAttribute('aria-invalid', 'true'); else ta.removeAttribute('aria-invalid'); }
  }
  function setCount() {
    const c = $('#chat-count'); if (c) { c.textContent = `${S.text.length}/${C.maxLength}`; c.className = S.text.length > C.maxLength ? 'over' : ''; }
  }
  const fit = () => { const ta = $('#chat-text'); if (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; } };

  /* ------------------------------------------ данные ------------------------------------------ */
  function merge(items) {
    let added = 0;
    items.forEach(raw => {
      const m = normMsg(raw); if (m.id == null || S.msgs.some(x => x.id === m.id)) return;
      // своё сообщение, пришедшее с опросом раньше ответа на POST, заменяет локальную «ожидающую» копию
      const i = S.msgs.findIndex(x => x.pending && x.senderId === m.senderId && x.text === m.text);
      if (i >= 0) S.msgs.splice(i, 1);
      S.msgs.push(m); added++; if (m.id > S.lastId) S.lastId = m.id;
    });
    if (added) sortMsgs();
    return added;
  }
  const setConn = c => {
    if (c === S.conn) return;
    const prev = S.conn; S.conn = c;
    if (c === 'down') sys('Нет связи с сервером. Переподключаемся…', true);
    else if (c === 'ok' && prev === 'down') sys('Связь восстановлена');
    renderMeta(); if (c === 'down' || prev === 'down') renderLog();
  };
  async function loadParts() { try { S.parts = list(await Api.chatParticipants()).map(normPart); renderMeta(); } catch (e) { /* список — вспомогательный */ } }
  async function tick() {
    if (!active) return;
    try {
      const r = await Api.chatSince(S.lastId);
      const el = $('#chat-log'), near = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      const n = merge(list(r));
      fails = 0; setConn('ok');
      if (n) { if (!near) S.unseen += n; renderLog(); }
      if (++tick_n % 3 === 0) await loadParts();
    } catch (e) {
      if (!active || !SES) return;
      fails++; if (fails >= 2 || e.status === 0) setConn('down'); else if (S.conn === 'ok') setConn('wait');
    }
    schedule();
  }
  function schedule() {
    clearTimeout(timer); if (!active) return;
    const base = C.pollMs * (document.hidden ? 3 : 1) * (ws && ws.readyState === 1 ? 5 : 1);
    timer = setTimeout(tick, Math.min(15000, base * Math.pow(2, Math.min(fails, 3))));
  }
  function openWs() {
    if (!C.wsUrl || !SES) return;
    try {
      ws = new WebSocket(C.wsUrl + (C.wsUrl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(SES.token));
      ws.onopen = () => { fails = 0; setConn('ok'); };
      ws.onmessage = ev => {
        let d; try { d = JSON.parse(ev.data); } catch (e) { return; }
        if (d.type === 'message' && d.message) { const n = merge([d.message]); if (n) { const el = $('#chat-log'); if (el && el.scrollHeight - el.scrollTop - el.clientHeight >= 80) S.unseen += n; renderLog(); } }
        else if (d.type === 'presence' && d.participants) { S.parts = list(d.participants).map(normPart); renderMeta(); }
        else if (d.type === 'typing' && d.name && (!me() || d.userId !== me().id)) { S.typing = d.name; renderMeta(); clearTimeout(typingT); typingT = setTimeout(() => { S.typing = null; renderMeta(); }, 4000); }
      };
      ws.onclose = () => { ws = null; };
    } catch (e) { ws = null; }
  }

  async function start() {
    stop(); active = true; fails = 0; tick_n = 0;
    Object.assign(S, { msgs: [], parts: [], lastId: 0, hasMore: false, conn: 'wait', q: '', search: false, side: false, err: '', unseen: 0, typing: null });
    try {
      const [h, p] = await Promise.all([Api.chatHistory(null, C.pageSize), Api.chatParticipants()]);
      const items = list(h); merge(items); S.hasMore = h && h.hasMore != null ? !!h.hasMore : items.length >= C.pageSize;
      S.parts = list(p).map(normPart); S.conn = 'ok';
    } catch (e) {
      active = false;
      if (e.status === 404) throw new ApiError(404, 'Сервер не поддерживает чат (нет /api/v1/chat). Обновите бэкенд до версии с чатом.');
      throw e;
    }
    openWs(); schedule();
  }
  function stop() { active = false; clearTimeout(timer); clearTimeout(typingT); if (ws) { try { ws.close(); } catch (e) { /* ignore */ } ws = null; } }

  /* ------------------------------------------ отправка ------------------------------------------ */
  function check(text) {
    if (!text) return 'Введите сообщение — пустое отправить нельзя';
    if (text.length > C.maxLength) return `Сообщение слишком длинное: ${text.length} из ${C.maxLength} символов. Сократите текст.`;
    return '';
  }
  async function deliver(t) {
    t.pending = true; t.failed = false; renderLog(true);
    try {
      const m = normMsg(await Api.chatSend(t.text));
      S.msgs = S.msgs.filter(x => x !== t);
      if (m.id != null && !S.msgs.some(x => x.id === m.id)) { S.msgs.push(m); if (m.id > S.lastId) S.lastId = m.id; sortMsgs(); }
      if (S.conn !== 'ok') { fails = 0; setConn('ok'); }
    } catch (e) {
      if (!SES) return;
      t.pending = false; t.failed = true;
      t.error = e.status === 0 ? 'нет связи с сервером' : e.status === 429 ? 'слишком часто, подождите несколько секунд' : (e.fields && e.fields.text) || e.message;
      if (e.status === 0) setConn('down');
    }
    renderLog(true);
  }
  function send() {
    const ta = $('#chat-text'); if (!ta) return;
    const text = ta.value.trim(), bad = check(text);
    S.text = ta.value; if (bad) { setErr(bad); ta.focus(); return; }
    setErr(''); ta.value = ''; S.text = ''; setCount(); fit();
    const t = { tmp: ++tmpSeq, senderId: me().id, name: me().fullName, role: me().role, text, at: new Date().toISOString(), pending: true };
    S.msgs.push(t); deliver(t); ta.focus();
  }

  /* ------------------------------------------ действия ------------------------------------------ */
  const byTmp = el => S.msgs.find(m => m.tmp === +el.dataset.tmp);
  const actions = {
    'chat-search'() { S.search = !S.search; if (!S.search) S.q = ''; paint(); const q = $('#chat-q'); if (q) q.focus(); },
    'chat-clear'() { S.search = false; S.q = ''; paint(); },
    'chat-users'() { S.side = !S.side; const s = $('#chat-side'); if (s) s.classList.toggle('open', S.side); },
    'chat-quick'(t) { const ta = $('#chat-text'); if (!ta) return; ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + t.dataset.t; S.text = ta.value; setCount(); setErr(''); fit(); ta.focus(); },
    'chat-retry'(t) { const m = byTmp(t); if (m && !m.pending) deliver(m); },
    'chat-drop'(t) { S.msgs = S.msgs.filter(m => m !== byTmp(t)); renderLog(); },
    async 'chat-older'() {
      if (S.older) return; const first = S.msgs.find(m => m.id);
      S.older = true; renderLog();
      const el = $('#chat-log'), h0 = el ? el.scrollHeight : 0;
      try {
        const r = await Api.chatHistory(first ? first.id : null, C.pageSize), items = list(r);
        merge(items); S.hasMore = r && r.hasMore != null ? !!r.hasMore : items.length >= C.pageSize;
      } catch (e) { toast(e.message, true); }
      S.older = false; renderLog();
      const e2 = $('#chat-log'); if (e2) e2.scrollTop = e2.scrollHeight - h0;
    },
    'chat-bottom'() { const el = $('#chat-log'); if (el) { el.scrollTop = el.scrollHeight; S.unseen = 0; const b = $('#chat-newbtn'); if (b) b.hidden = true; } }
  };

  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'chat-text') { S.text = t.value; setCount(); fit(); if (S.err) setErr(S.text.length > C.maxLength ? check(S.text.trim()) : ''); }
    else if (t.id === 'chat-q') { S.q = t.value; renderLog(true); }
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'chat-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.key === 'Escape' && S.side && S.search === false) { S.side = false; const s = $('#chat-side'); if (s) s.classList.remove('open'); }
  });
  document.addEventListener('visibilitychange', () => { if (active && !document.hidden) { clearTimeout(timer); tick(); } });

  return {
    html, start, stop, send, actions, S,
    mounted() { const el = $('#chat-log'); if (el) el.scrollTop = el.scrollHeight; fit(); }
  };
})();
