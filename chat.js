'use strict';
/* ============================================================================
 * Чат (отчёты 5/4, 6/3-чат, 6/4): общий чат и личные сообщения. Контракт — API.md, раздел «Чат».
 *
 *   REST  GET /chat/users?page&size   — список собеседников (активные учётные записи, без текущего), { items, page, size, hasNext }
 *   WS    ws://host:8080/ws/chat       — текстовые JSON-кадры, без STOMP:
 *         → {"type":"AUTH","token":"<JWT>"}  (первым кадром, в течение 10 с)     ← {"type":"AUTH_OK","userId":3}
 *         → {"type":"GROUP_SEND","text":"…"}                                       ← GROUP_MESSAGE   (всем подключённым, включая отправителя)
 *         → {"type":"PRIVATE_SEND","recipientId":7,"text":"…"}                     ← PRIVATE_MESSAGE (отправителю и получателю, во всех их вкладках)
 *         ← {"type":"ERROR","code":"RECIPIENT_UNAVAILABLE|BAD_REQUEST|UNAUTHORIZED","message":"…"}
 *
 * Особенности контракта, которые учтены в интерфейсе:
 *   • сообщение появляется в ленте ТОЛЬКО по событию сервера (иначе будет дубль) — поэтому нет «оптимистичных» пузырей;
 *   • история на сервере не хранится и офлайн-доставки нет: лента живёт в памяти вкладки и в sessionStorage
 *     (очищается при выходе); получатель должен быть подключён — иначе RECIPIENT_UNAVAILABLE;
 *   • список /chat/users — не «кто онлайн», а все активные сотрудники; статус «в сети» сервер не сообщает;
 *   • сокет открывается один раз после входа и живёт на всех страницах — чтобы считать непрочитанные в шапке.
 * ========================================================================== */
const Chat = (() => {
  const C = Object.assign({ maxLength: 2000 }, CFG.chat || {});
  const QUICK = ['Здравствуйте!', 'Принято, спасибо', 'Уточните, пожалуйста', 'Проблема решена'];
  const S = {
    ws: null, conn: 'off', users: [], hasNext: false, usersPage: 0, usersReady: false, usersLoading: false, usersErr: '',
    convos: {}, active: 'g', text: '', err: '', q: '', search: false, side: false, uq: '', unseen: 0,
    backoff: 1000, timer: null, authT: null, last: null, uid: null
  };
  const me = () => SES && SES.user;
  const key = id => (id == null ? 'g' : 'u' + id);
  const cv = k => S.convos[k] || (S.convos[k] = { msgs: [], unread: 0 });
  const total = () => Object.values(S.convos).reduce((a, c) => a + c.unread, 0);
  const user = id => S.users.find(u => u.id === id);
  const nameOf = id => (me() && id === me().id ? me().fullName : (user(id) || {}).fullName || ('№' + id));
  const dayKey = s => new Intl.DateTimeFormat('en-CA', { timeZone: CFG.timeZone }).format(new Date(s));
  const dayLabel = s => { const k = dayKey(s); return k === dayKey(new Date()) ? I18n.t('Сегодня') : k === dayKey(new Date(Date.now() - 864e5)) ? I18n.t('Вчера') : dmy(k); };
  const onChatPage = () => /-chat$/.test(ui.route || '');
  const STORE = () => 'medcomplex.chat.' + S.uid;

  /* ---------------------------- хранение ленты (только вкладка) ---------------------------- */
  function save() { try { const o = {}; Object.entries(S.convos).forEach(([k, c]) => { o[k] = { msgs: c.msgs.slice(-200), unread: c.unread }; }); sessionStorage.setItem(STORE(), JSON.stringify(o)); } catch (e) { /* ignore */ } }
  function restore() { try { const o = JSON.parse(sessionStorage.getItem(STORE())); if (o) S.convos = o; } catch (e) { /* ignore */ } }

  /* ------------------------------------ соединение ------------------------------------ */
  function ensure() {
    if (!SES) return;
    if (S.uid !== SES.user.id) { stop(); S.uid = SES.user.id; restore(); }
    if (!S.ws && S.conn !== 'wait' && S.conn !== 'down') connect();
    if (!S.usersReady && !S.usersLoading) loadUsers().catch(() => { });
  }
  function connect() {
    clearTimeout(S.timer); S.conn = 'wait'; sync();
    let ws;
    try { ws = new WebSocket(Api.wsUrl()); } catch (e) { return down(); }
    S.ws = ws;
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'AUTH', token: SES.token })); S.authT = setTimeout(() => { try { ws.close(); } catch (e) { /* ignore */ } }, 8000); };
    ws.onmessage = ev => { let d; try { d = JSON.parse(ev.data); } catch (e) { return; } onFrame(d); };
    ws.onclose = () => { if (S.ws === ws) { S.ws = null; clearTimeout(S.authT); if (SES) down(); } };
    ws.onerror = () => { /* onclose всегда следует за ошибкой */ };
  }
  function down() {
    S.conn = 'down'; sync();
    if (!SES) return;
    clearTimeout(S.timer); S.timer = setTimeout(() => { S.ws = null; if (SES) connect(); }, S.backoff);
    S.backoff = Math.min(15000, S.backoff * 2);
  }
  function stop() {
    clearTimeout(S.timer); clearTimeout(S.authT);
    if (S.ws) { const w = S.ws; S.ws = null; try { w.close(); } catch (e) { /* ignore */ } }
    if (S.uid != null) { try { sessionStorage.removeItem(STORE()); } catch (e) { /* ignore */ } }
    usersP = null;
    Object.assign(S, { conn: 'off', users: [], hasNext: false, usersPage: 0, usersReady: false, usersLoading: false, usersErr: '', convos: {}, active: 'g', text: '', err: '', q: '', search: false, side: false, uq: '', backoff: 1000, last: null, uid: null });
  }

  function onFrame(d) {
    if (d.type === 'AUTH_OK') { clearTimeout(S.authT); S.conn = 'ok'; S.backoff = 1000; S.err = ''; sync(); return; }
    if (d.type === 'GROUP_MESSAGE' || d.type === 'PRIVATE_MESSAGE') return onMessage(d);
    if (d.type === 'ERROR') {
      if (d.code === 'UNAUTHORIZED') { clearTimeout(S.authT); S.conn = 'down'; sync(); return; }
      // сервер отклонил отправку: возвращаем текст в поле, чтобы его не пришлось набирать заново
      const reason = d.code === 'RECIPIENT_UNAVAILABLE' ? 'Получатель сейчас не подключён к чату. Сообщение не доставлено — отправьте позже.' : (d.message || 'Сообщение не отправлено');
      if (S.last) { S.text = S.last; S.last = null; const ta = $('#chat-text'); if (ta) { ta.value = S.text; fit(); setCount(); } }
      setErr(reason);
    }
  }
  function onMessage(d) {
    const priv = d.type === 'PRIVATE_MESSAGE', mine = me() && d.senderId === me().id;
    const k = priv ? key(mine ? d.recipientId : d.senderId) : 'g', c = cv(k);
    if (c.msgs.some(m => m.id === d.id)) return;
    c.msgs.push({ id: d.id, senderId: d.senderId, text: d.text, at: d.sentAt });
    if (mine) S.last = null;
    const seen = onChatPage() && S.active === k && document.visibilityState === 'visible';
    if (!mine && !seen) c.unread++;
    save(); sync(); if (k === S.active) renderLog(mine || seen);
  }

  /* Список собеседников: параллельные вызовы (ensure + загрузчик маршрута) делят один запрос — иначе список задваивается. */
  let usersP = null;
  function loadUsers() {
    if (usersP) return usersP;
    S.usersLoading = true; S.usersErr = '';
    usersP = (async () => {
      const all = []; let page = 0;
      for (;;) { const r = await Api.chatUsers(page, 50); all.push(...r.items); if (!r.hasNext) break; page++; }
      S.users = all; S.usersPage = page; S.hasNext = false; S.usersReady = true;
    })().catch(e => { S.usersErr = e.message; throw e; }).finally(() => { S.usersLoading = false; usersP = null; if (SES) { renderSide(); renderLog(); } });
    return usersP;
  }

  /* -------------------------------------- разметка -------------------------------------- */
  const hl = (text, q) => {
    if (!q) return esc(text);
    const low = text.toLowerCase(), ql = q.toLowerCase(); let i = 0, out = '';
    for (let j; (j = low.indexOf(ql, i)) >= 0; i = j + ql.length) out += esc(text.slice(i, j)) + '<mark>' + esc(text.slice(j, j + ql.length)) + '</mark>';
    return out + esc(text.slice(i));
  };
  function bubble(m) {
    const mine = m.senderId === me().id, grp = S.active === 'g';
    const nm = nameOf(m.senderId), who = !mine && grp ? `<span class="who-n" data-notr>${esc(nm)}</span>` : '';
    return `<div class="msg${mine ? ' mine' : ''}" data-id="${esc(m.id)}">${mine ? '' : Avatar.html(m.senderId, nm, 32)}<div class="bub">${who}<span class="txt" data-notr>${hl(m.text, S.q)}</span><span class="meta">${esc(tm(m.at))}</span></div></div>`;
  }
  function logHTML() {
    const q = S.q.trim().toLowerCase(), c = cv(S.active); let L = c.msgs;
    const note = `<div class="sys" role="note">${esc(I18n.t(S.active === 'g' ? 'История не хранится на сервере: сообщения видны, пока открыта эта вкладка. Общий чат получают все подключённые сотрудники.' : 'История не хранится на сервере. Личное сообщение дойдёт, только если собеседник сейчас подключён к чату.'))}</div>`;
    if (q) L = L.filter(m => !m.sys && m.text.toLowerCase().includes(q));
    if (!L.length) return note + (q ? `<p class="empty">${esc(I18n.t('По запросу «{q}» ничего не найдено в этой переписке.', { q: S.q }))}</p>`
      : `<p class="empty">${esc(I18n.t('Сообщений пока нет.'))}<br><span class="mu">${esc(I18n.t(S.active === 'g' ? 'Напишите первое — его получат все, кто сейчас подключён.' : 'Напишите первое сообщение.'))}</span></p>`);
    let h = note, last = '';
    L.forEach(m => {
      const k = dayKey(m.at); if (k !== last) { h += `<div class="day-sep">${esc(dayLabel(m.at))}</div>`; last = k; }
      h += bubble(m);
    });
    return h;
  }
  function convRow(k, name, sub, id) {
    const c = S.convos[k], un = c ? c.unread : 0, last = c && c.msgs.slice(-1)[0];
    return `<li><button class="conv${S.active === k ? ' on' : ''}" type="button" data-act="chat-open" data-k="${k}" aria-current="${S.active === k}">`
      + (id == null ? `<span class="av grp" aria-hidden="true">#</span>` : Avatar.html(id, name, 36))
      + `<span class="cmain"><span class="nm"${id == null ? '' : ' data-notr'}>${esc(name)}</span><span class="sub"${last ? ' data-notr' : ''}>${esc(last ? last.text.slice(0, 40) : sub)}</span></span>`
      + (un ? `<span class="nbadge">${un > 99 ? '99+' : un}</span>` : '') + `</button></li>`;
  }
  function sideHTML() {
    const q = S.uq.trim().toLowerCase(), L = S.users.filter(u => !q || u.fullName.toLowerCase().includes(q));
    return convRow('g', 'Общий чат', 'Все подключённые сотрудники', null)
      + (S.usersErr ? `<li class="alert warn" role="alert">${esc(S.usersErr)} <button class="btn sec sm" data-act="chat-reload" type="button">Повторить</button></li>` : '')
      + (!S.usersReady && !S.usersErr ? `<li class="empty"><span class="spin"></span>Загрузка…</li>` : '')
      + L.map(u => convRow(key(u.id), u.fullName, 'Личные сообщения', u.id)).join('')
      + (S.usersReady && !L.length ? `<li class="empty">${q ? 'Сотрудники не найдены' : 'Других сотрудников пока нет'}</li>` : '');
  }
  const connL = () => ({ ok: 'Подключено', wait: 'Подключение…', down: 'Нет связи', off: 'Не подключено' }[S.conn]);
  const banner = () => S.conn === 'down' ? `<div class="alert warn" role="alert">Нет связи с чатом. Переподключаемся автоматически — отправка станет доступна после подключения.</div>` : '';

  function html() {
    const id = S.active === 'g' ? null : +S.active.slice(1), t = id == null ? 'Общий чат' : nameOf(id), s = id == null ? 'Сообщение получат все подключённые сотрудники' : 'Личный диалог', left = C.maxLength - S.text.length;
    return `<div class="chat"><aside class="chat-side${S.side ? ' open' : ''}" id="chat-side" aria-label="Диалоги"><div class="side-h"><h2>Диалоги</h2><button class="btn sec sm users-btn" type="button" data-act="chat-users">Закрыть</button></div>`
      + `<input id="chat-uq" type="search" placeholder="Найти сотрудника" aria-label="Найти сотрудника" value="${esc(S.uq)}" autocomplete="off"><ul class="chat-users" id="chat-users">${sideHTML()}</ul></aside>`
      + `<section class="chat-main"><header class="chat-head">${id == null ? '' : Avatar.html(id, t, 36)}<div class="ttl"><b${id == null ? '' : ' data-notr'}>${esc(t)}</b><small>${esc(s)}</small></div><span class="conn ${S.conn}" id="chat-conn"><span class="dot"></span><span class="lbl">${esc(connL())}</span></span>`
      + `<button class="btn sec sm users-btn" type="button" data-act="chat-users">Диалоги</button><button class="btn sec sm" type="button" data-act="chat-search" aria-pressed="${S.search}">Поиск</button></header>`
      + (S.search ? `<div class="chat-search"><input id="chat-q" type="search" placeholder="Поиск по переписке" aria-label="Поиск по переписке" value="${esc(S.q)}" autocomplete="off"><button class="btn sec sm" type="button" data-act="chat-clear">Закрыть</button></div>` : '')
      + `<div id="chat-banner">${banner()}</div><div class="chat-log" id="chat-log" role="log" aria-live="polite" aria-label="История сообщений">${logHTML()}</div>`
      + `<button class="btn sm newmsg" id="chat-newbtn" type="button" data-act="chat-bottom" hidden>Новые сообщения ↓</button>`
      + `<div class="chat-quick" aria-label="Быстрые ответы">${QUICK.map(x => `<button class="chip" type="button" data-act="chat-quick" data-t="${esc(x)}">${esc(x)}</button>`).join('')}</div>`
      + `<form class="chat-compose" data-form="chat" novalidate><textarea id="chat-text" rows="1" placeholder="Введите сообщение…" aria-label="Текст сообщения" aria-describedby="chat-err"${S.err ? ' aria-invalid="true"' : ''}>${esc(S.text)}</textarea><button class="btn send" type="submit" aria-label="Отправить сообщение" title="Отправить (Enter)">➤</button></form>`
      + `<div class="compose-meta"><span class="err" id="chat-err" role="alert"${S.err ? '' : ' hidden'}>${esc(S.err)}</span><span class="sp"></span><span id="chat-count" class="${left < 0 ? 'over' : ''}">${S.text.length}/${C.maxLength}</span></div></section></div>`;
  }

  /* ------------------------------------ частичные обновления ------------------------------------ */
  function renderLog(stick) {
    const el = $('#chat-log'); if (!el || !onChatPage()) return;
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    el.innerHTML = logHTML(); I18n.apply(el); Avatar.scan(el);
    if (stick || near) { el.scrollTop = el.scrollHeight; S.unseen = 0; if (cv(S.active).unread && document.visibilityState === 'visible') { cv(S.active).unread = 0; save(); sync(); } }
    else S.unseen++;
    const nb = $('#chat-newbtn'); if (nb) nb.hidden = !(S.unseen && !near);
  }
  function renderSide() { const u = $('#chat-users'); if (u) { u.innerHTML = sideHTML(); I18n.apply(u); Avatar.scan(u); } }
  function sync() {
    const c = $('#chat-conn'); if (c) { c.className = 'conn ' + S.conn; c.innerHTML = `<span class="dot"></span><span class="lbl">${esc(connL())}</span>`; I18n.apply(c); }
    const b = $('#chat-banner'); if (b) { b.innerHTML = banner(); I18n.apply(b); }
    renderSide(); badge();
  }
  function badge() { const n = total(), b = $('#chat-nb'); if (b) { b.textContent = n > 99 ? '99+' : n; b.hidden = !n; b.setAttribute('aria-label', I18n.t('Непрочитанных: {n}', { n })); } }
  function setErr(t) {
    S.err = t ? I18n.t(t) : '';
    const e = $('#chat-err'), ta = $('#chat-text');
    if (e) { e.textContent = S.err; e.hidden = !S.err; }
    if (ta) { if (S.err) ta.setAttribute('aria-invalid', 'true'); else ta.removeAttribute('aria-invalid'); }
  }
  const setCount = () => { const c = $('#chat-count'); if (c) { c.textContent = `${S.text.length}/${C.maxLength}`; c.className = S.text.length > C.maxLength ? 'over' : ''; } };
  const fit = () => { const ta = $('#chat-text'); if (ta) { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; } };

  /* ------------------------------------------ отправка ------------------------------------------ */
  function send() {
    const ta = $('#chat-text'); if (!ta) return;
    const text = ta.value.trim(); S.text = ta.value;
    if (!text) { setErr('Введите сообщение — пустое отправить нельзя'); ta.focus(); return; }
    if (text.length > C.maxLength) { setErr(I18n.t('Сообщение слишком длинное: {n} из {m} символов. Сократите текст.', { n: text.length, m: C.maxLength })); ta.focus(); return; }
    if (S.conn !== 'ok' || !S.ws || S.ws.readyState !== 1) { setErr('Нет соединения с чатом. Дождитесь подключения и повторите.'); return; }
    const frame = S.active === 'g' ? { type: 'GROUP_SEND', text } : { type: 'PRIVATE_SEND', recipientId: +S.active.slice(1), text };
    setErr(''); S.last = ta.value; S.ws.send(JSON.stringify(frame));
    ta.value = ''; S.text = ''; setCount(); fit(); ta.focus();
  }
  function open(k) {
    S.active = k; cv(k).unread = 0; S.side = false; S.q = ''; S.search = false; S.err = ''; S.text = ''; save();
    paint();
  }
  const actions = {
    'chat-open'(b) { open(b.dataset.k); },
    'chat-reload'() { S.usersErr = ''; renderSide(); loadUsers().catch(() => renderSide()); },
    'chat-search'() { S.search = !S.search; if (!S.search) S.q = ''; paint(); const q = $('#chat-q'); if (q) q.focus(); },
    'chat-clear'() { S.search = false; S.q = ''; paint(); },
    'chat-users'() { S.side = !S.side; const s = $('#chat-side'); if (s) s.classList.toggle('open', S.side); },
    'chat-quick'(t) { const ta = $('#chat-text'); if (!ta) return; ta.value = (ta.value ? ta.value.replace(/\s*$/, ' ') : '') + I18n.t(t.dataset.t); S.text = ta.value; setCount(); setErr(''); fit(); ta.focus(); },
    'chat-bottom'() { const el = $('#chat-log'); if (el) { el.scrollTop = el.scrollHeight; S.unseen = 0; const b = $('#chat-newbtn'); if (b) b.hidden = true; } }
  };
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'chat-text') { S.text = t.value; setCount(); fit(); if (S.err) setErr(S.text.length > C.maxLength ? I18n.t('Сообщение слишком длинное: {n} из {m} символов. Сократите текст.', { n: S.text.length, m: C.maxLength }) : ''); }
    else if (t.id === 'chat-q') { S.q = t.value; renderLog(true); }
    else if (t.id === 'chat-uq') { S.uq = t.value; renderSide(); }
  });
  document.addEventListener('keydown', e => {
    if (e.target.id === 'chat-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
    else if (e.key === 'Escape' && S.side) { S.side = false; const s = $('#chat-side'); if (s) s.classList.remove('open'); }
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && onChatPage() && cv(S.active).unread) { cv(S.active).unread = 0; save(); sync(); } });

  const view = () => [html(), ''];
  const loader = async () => { ensure(); if (!S.usersReady) await loadUsers(); };
  return {
    ensure, stop, send, badge, S, actions, modals: {}, ok: {}, pub: {},
    views: { 'doctor-chat': view, 'nurse-chat': view, 'admin-chat': view },
    loaders: { 'doctor-chat': loader, 'nurse-chat': loader, 'admin-chat': loader },
    mounted() { const el = $('#chat-log'); if (el) el.scrollTop = el.scrollHeight; fit(); Avatar.scan($('#app')); cv(S.active).unread = 0; save(); badge(); }
  };
})();
