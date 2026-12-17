'use strict';
/* ============================================================================
 * Аккаунт (отчёт 6/3): регистрация, подтверждение email по ссылке с токеном, личный кабинет и аватар.
 *
 * Поток подтверждения:
 *   1) регистрация (#register) или смена email в кабинете (#profile) → POST /auth/register | PUT /users/me;
 *   2) сервер проверяет уникальность, создаёт токен и отправляет письмо со ссылкой  <страница>/#verify-email?token=…;
 *   3) страница #verify-email берёт токен из адреса и вызывает POST /auth/verify-email → аккаунт/email подтверждён;
 *   4) токен одноразовый и ограничен по времени; повторную отправку делает POST /auth/resend-verification.
 * Аватар: POST /users/me/avatar (multipart, поле file, PNG/JPEG/WebP до 2 МБ), DELETE /users/me/avatar,
 * GET /users/{id}/avatar (нужен Bearer, поэтому картинка скачивается через fetch и кэшируется как blob-URL).
 * Контракт и примеры: docs/API_SPRINT_6_7.md.
 * ========================================================================== */
const AV_TYPES = ['image/png', 'image/jpeg', 'image/webp'], AV_MAX = 2 * 1024 * 1024;

/* ----------------------------- аватары: кэш и отрисовка ----------------------------- */
const Avatar = (() => {
  const C = new Map();                                   // id → { url } | { none: true } | { pending: true }
  const ini = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase();
  const img = u => `<img src="${u}" alt="">`;
  function html(id, name, size) {
    const c = C.get(id), st = size ? ` style="width:${size}px;height:${size}px;font-size:${Math.max(10, Math.round(size * .38))}px"` : '';
    return `<span class="av" data-av="${id}" data-notr aria-hidden="true"${st}>${c && c.url ? img(c.url) : esc(ini(name))}</span>`;
  }
  async function fetchOne(id) {
    if (C.has(id)) return; C.set(id, { pending: true });
    try { const r = await Api.avatarBlob(id); C.set(id, { url: URL.createObjectURL(r.blob) }); } catch (e) { C.set(id, { none: true }); }
    paintOne(id);
  }
  function paintOne(id) { const c = C.get(id); if (c && c.url) document.querySelectorAll(`[data-av="${id}"]`).forEach(el => { el.innerHTML = img(c.url); }); }
  function scan(root) { (root || document).querySelectorAll('[data-av]').forEach(el => { const id = +el.dataset.av; if (!C.has(id)) fetchOne(id); else paintOne(id); }); }
  function invalidate(id) { const c = C.get(id); if (c && c.url) URL.revokeObjectURL(c.url); C.delete(id); }
  function reset() { C.forEach(c => { if (c.url) URL.revokeObjectURL(c.url); }); C.clear(); }
  return { html, scan, invalidate, reset };
})();

const Account = (() => {
  /* ============================== регистрация ============================== */
  const RS = { busy: false, err: {}, fatal: '', done: false, email: '', v: { fullName: '', email: '' }, mail: null };
  function vRegister() {
    if (RS.done) return `<div class="lgw"><div class="lg-top">${I18n.switcher()}</div><div class="login" role="status"><h1>Проверьте почту</h1>`
      + `<p>Мы отправили письмо на <b data-notr>${esc(RS.email)}</b>. Откройте его и перейдите по ссылке, чтобы подтвердить адрес и активировать учётную запись. Ссылка действует 24 часа.</p>`
      + `<p class="mu">Письма нет? Проверьте папку «Спам» или отправьте письмо ещё раз.</p>`
      + `<button class="btn sec" data-act="resend" data-email="${esc(RS.email)}">Отправить письмо ещё раз</button>`
      + (RS.mail ? `<div class="alert info" role="note">Демо-режим: письмо не уходит наружу. <a href="${esc(RS.mail.link)}">Открыть ссылку из письма</a></div>` : '')
      + `<a class="btn" href="#login">К входу</a></div></div>`;
    const e = RS.err, v = RS.v, f = (id, label, type, extra = '', key = id) => `<label class="fld${e[key] ? ' has-err' : ''}">${label}<input id="rg-${id}" type="${type}" ${extra}${e[key] ? ` aria-invalid="true" aria-describedby="rg-${id}-e"` : ''}>${e[key] ? `<span class="err" id="rg-${id}-e">${esc(e[key])}</span>` : ''}</label>`;
    return `<div class="lgw"><div class="lg-top">${I18n.switcher()}</div><form class="login" data-form="register" novalidate><h1>Регистрация</h1><p class="mu">После регистрации мы отправим письмо для подтверждения email.</p>`
      + (RS.fatal ? `<div class="alert" role="alert">${esc(RS.fatal)}</div>` : '')
      + f('fullName', 'ФИО', 'text', `value="${esc(v.fullName)}" maxlength="200" autocomplete="name"`)
      + f('email', 'Email', 'email', `value="${esc(v.email)}" maxlength="254" autocomplete="email" autocapitalize="off" spellcheck="false"`)
      + f('pass', 'Пароль', 'password', 'autocomplete="new-password"', 'password')
      + f('pass2', 'Повторите пароль', 'password', 'autocomplete="new-password"', 'password2')
      + `<p class="note">Пароль: от 12 до 72 символов, латиница, цифры и знаки.</p>`
      + `<button class="btn" type="submit"${RS.busy ? ' disabled' : ''}>${RS.busy ? 'Отправка…' : 'Зарегистрироваться'}</button>`
      + `<p class="mu center">Уже есть учётная запись? <a href="#login">Войти</a></p></form></div>`;
  }
  async function submitRegister() {
    if (RS.busy) return;
    RS.v = { fullName: $('#rg-fullName').value.trim(), email: $('#rg-email').value.trim() };
    const p = $('#rg-pass').value, p2 = $('#rg-pass2').value, e = {};
    if (!RS.v.fullName) e.fullName = 'Введите ФИО'; else if (RS.v.fullName.length > 200) e.fullName = 'Не длиннее 200 символов';
    if (!EMAIL_RE.test(RS.v.email)) e.email = 'Введите корректный email, например name@clinic.by';
    checkPass(p, e); if (!e.password && p !== p2) e.password2 = 'Пароли не совпадают';
    RS.err = e; RS.fatal = '';
    if (Object.keys(e).length) { paint(); const k = Object.keys(e)[0]; const el = $('#rg-' + ({ password: 'pass', password2: 'pass2' }[k] || k)); if (el) el.focus(); return; }
    RS.busy = true; paint();
    try {
      await Api.register({ fullName: RS.v.fullName, email: RS.v.email, password: p });
      RS.done = true; RS.email = RS.v.email; RS.mail = null; RS.err = {};
      if (CFG.demoMailbox !== false) { try { const r = await fetch(API_ROOT + '/dev/mailbox'); if (r.ok) RS.mail = (await r.json()).items.find(m => m.to === RS.email) || null; } catch (x) { /* реальный сервер: ящика нет */ } }
    } catch (x) {
      RS.err = Object.assign({}, x.fields || {}); if (!Object.keys(RS.err).length || x.status !== 400) { if (x.status === 409 && !RS.err.email) RS.err.email = x.message; else if (x.status !== 409) RS.fatal = x.message; }
    }
    RS.busy = false; paint();
  }

  /* ============================== подтверждение email ============================== */
  const VS = { state: 'loading', msg: '', email: '', token: null, resend: '', rmsg: '' };
  function vVerify() {
    const out = VS.state === 'loading' ? `<p class="empty" role="status"><span class="spin"></span>Проверяем ссылку…</p>`
      : VS.state === 'ok' ? `<div class="alert ok" role="status">Email <b data-notr>${esc(VS.email)}</b> подтверждён.</div><p class="mu">Теперь можно ${SES ? 'пользоваться системой' : 'войти в систему'}.</p><a class="btn" href="${SES ? '#profile' : '#login'}">${SES ? 'В личный кабинет' : 'Войти'}</a>`
      : `<div class="alert" role="alert">${esc(VS.msg)}</div><p class="mu">Запросите новое письмо — укажите email, на который регистрировались.</p>`
        + `<form data-form="resendv" class="inl" novalidate><input id="rv-email" type="email" placeholder="name@clinic.by" aria-label="Email" value="${esc(VS.resend)}"><button class="btn" type="submit">Отправить письмо</button></form>`
        + (VS.rmsg ? `<span class="${VS.rerr ? 'err' : 'note'}">${esc(VS.rmsg)}</span>` : '') + `<a class="btn sec" href="#login">К входу</a>`;
    return `<div class="lgw"><div class="lg-top">${I18n.switcher()}</div><div class="login"><h1>Подтверждение email</h1>${out}</div></div>`;
  }
  async function loadVerify() {
    const token = ui.hq.get('token');
    if (VS.token === token && VS.state !== 'loading') return;
    VS.token = token; VS.state = 'loading'; VS.rmsg = '';
    if (!token) { VS.state = 'err'; VS.msg = 'В ссылке нет токена подтверждения. Откройте ссылку из письма целиком.'; return; }
    try {
      const r = await Api.verifyEmail(token); VS.state = 'ok'; VS.email = r.email;
      if (SES) { try { const me = await Api.me(); SES.user = me; Session.save(SES); } catch (e) { /* не критично */ } }
    } catch (e) { VS.state = 'err'; VS.msg = e.status === 0 ? e.message : (e.message || 'Ссылка недействительна или уже использована'); }
    if (ui.route === 'verify-email') paint();
  }

  /* ============================== личный кабинет ============================== */
  const PS = { p: null, err: {}, fatal: '', busy: false, avErr: '', avBusy: false, ok: '' };
  function vProfile() {
    const p = PS.p, e = PS.err, me = SES.user;
    const st = p.pendingEmail ? `<div class="alert warn" role="status">Новый адрес <b data-notr>${esc(p.pendingEmail)}</b> ожидает подтверждения. Пока вы не перешли по ссылке из письма, вход выполняется по <b data-notr>${esc(p.email)}</b>. <button class="btn sec sm" type="button" data-act="resend" data-email="${esc(p.pendingEmail)}">Отправить письмо ещё раз</button></div>`
      : p.emailVerified === false ? `<div class="alert warn" role="status">Email не подтверждён. <button class="btn sec sm" type="button" data-act="resend" data-email="${esc(p.email)}">Отправить письмо</button></div>`
      : `<span class="badge ok">Email подтверждён</span>`;
    return [`<div class="prof"><section class="card pad"><h2>Аватар</h2><div class="av-row">${Avatar.html(me.id, p.fullName, 96)}<div class="av-ctl">`
      + `<input id="av-file" type="file" accept="image/png,image/jpeg,image/webp" data-act="avfile" hidden>`
      + `<button class="btn" type="button" data-act="avpick"${PS.avBusy ? ' disabled' : ''}>${PS.avBusy ? 'Загрузка…' : p.hasAvatar ? 'Заменить фото' : 'Загрузить фото'}</button>`
      + (p.hasAvatar ? `<button class="btn dng" type="button" data-act="avdel"${PS.avBusy ? ' disabled' : ''}>Удалить</button>` : '')
      + `<span class="note">PNG, JPEG или WebP, до 2 МБ. Фото видят все сотрудники — в чате и в шапке.</span>${PS.avErr ? `<span class="err" role="alert">${esc(PS.avErr)}</span>` : ''}</div></div></section>`
      + `<section class="card pad"><h2>Личные данные</h2><form data-form="profile" novalidate>${PS.fatal ? `<div class="alert" role="alert">${esc(PS.fatal)}</div>` : ''}${PS.ok ? `<div class="alert ok" role="status">${esc(PS.ok)}</div>` : ''}`
      + `<label class="fld${e.fullName ? ' has-err' : ''}">ФИО<input id="pf-fullName" value="${esc(PS._v ? PS._v.fullName : p.fullName)}" maxlength="200" autocomplete="name"${e.fullName ? ' aria-invalid="true"' : ''}>${e.fullName ? `<span class="err">${esc(e.fullName)}</span>` : ''}</label>`
      + `<label class="fld${e.email ? ' has-err' : ''}">Email<input id="pf-email" type="email" value="${esc(PS._v ? PS._v.email : p.email)}" maxlength="254" autocomplete="email" autocapitalize="off"${e.email ? ' aria-invalid="true"' : ''}>${e.email ? `<span class="err">${esc(e.email)}</span>` : '<span class="note">При смене email мы отправим письмо с подтверждением на новый адрес.</span>'}</label>${st}`
      + `<div class="fld"><span>Роль</span><b>${esc(I18n.t(ROLE[p.role].label))}</b></div>`
      + `<label class="fld">Язык интерфейса${I18n.switcher()}</label>`
      + `<div class="acts"><button class="btn" type="submit"${PS.busy ? ' disabled' : ''}>${PS.busy ? 'Сохранение…' : 'Сохранить'}</button></div></form></section></div>`, ''];
  }
  async function loadProfile() {
    PS.p = await Api.profile(); PS.err = {}; PS.fatal = ''; PS._v = null;
    SES.user = Object.assign({}, SES.user, PS.p); Session.save(SES);
  }
  async function saveProfile() {
    if (PS.busy) return;
    const v = { fullName: $('#pf-fullName').value.trim(), email: $('#pf-email').value.trim() }, e = {};
    if (!v.fullName) e.fullName = 'Введите ФИО'; else if (v.fullName.length > 200) e.fullName = 'Не длиннее 200 символов';
    if (!EMAIL_RE.test(v.email) || v.email.length > 254) e.email = 'Введите корректный email';
    PS.err = e; PS.fatal = ''; PS.ok = ''; PS._v = v;
    if (Object.keys(e).length) { paint(); return; }
    PS.busy = true; paint();
    try {
      const was = PS.p.email, r = await Api.profileUpdate(v);
      PS.p = r; PS._v = null; SES.user = Object.assign({}, SES.user, r); Session.save(SES);
      PS.ok = r.pendingEmail && r.pendingEmail !== was ? `Данные сохранены. Мы отправили письмо на ${r.pendingEmail} — перейдите по ссылке, чтобы подтвердить новый адрес.` : 'Данные сохранены';
    } catch (x) { PS.err = Object.assign({}, x.fields || {}); if (!Object.keys(PS.err).length || x.status !== 400) { if (x.status === 409 && !PS.err.email) PS.err.email = x.message; else if (x.status !== 409) PS.fatal = x.message; } }
    PS.busy = false; paint();
  }

  const actions = {
    async resend(b) {
      const em = b.dataset.email; if (!em) return;
      try { await Api.resendVerification(em); toast('Письмо отправлено — проверьте почту'); if (RS.done && CFG.demoMailbox !== false) { try { const r = await fetch(API_ROOT + '/dev/mailbox'); if (r.ok) { RS.mail = (await r.json()).items.find(m => m.to === em) || RS.mail; paint(); } } catch (x) { /* ignore */ } } }
      catch (e) { toast(e.message, true); }
    },
    'form-register': submitRegister,
    'form-profile': saveProfile,
    async 'form-resendv'() {
      const em = $('#rv-email').value.trim(); VS.resend = em; VS.rerr = false;
      if (!EMAIL_RE.test(em)) { VS.rmsg = 'Введите корректный email'; VS.rerr = true; return paint(); }
      try { await Api.resendVerification(em); VS.rmsg = 'Если такой адрес ожидает подтверждения, мы отправили новое письмо.'; } catch (e) { VS.rmsg = e.message; VS.rerr = true; }
      paint();
    },
    avpick() { $('#av-file').click(); },
    async avfile(inp) {
      const f = inp.files && inp.files[0]; if (!f) return;
      PS.avErr = '';
      if (!AV_TYPES.includes(f.type)) PS.avErr = 'Допустимы только PNG, JPEG и WebP';
      else if (f.size > AV_MAX) PS.avErr = `Файл слишком большой (${(f.size / 1048576).toFixed(1).replace('.', ',')} МБ). Максимум — 2 МБ`;
      else if (!f.size) PS.avErr = 'Файл пустой';
      if (PS.avErr) return paint();
      PS.avBusy = true; paint();
      try { await Api.avatarUpload(f); PS.p.hasAvatar = true; Avatar.invalidate(SES.user.id); toast('Фото обновлено'); }
      catch (e) { PS.avErr = (e.fields && e.fields.file) || e.message; }
      PS.avBusy = false; paint();
    },
    async avdel() {
      if (!(await askConfirm({ title: 'Удалить фото?', text: 'Вместо фото будут показаны ваши инициалы.', ok: 'Удалить', danger: true }))) return;
      PS.avBusy = true; paint();
      try { await Api.avatarDelete(); PS.p.hasAvatar = false; Avatar.invalidate(SES.user.id); toast('Фото удалено'); } catch (e) { PS.avErr = e.message; }
      PS.avBusy = false; paint();
    }
  };
  return {
    views: { profile: vProfile }, loaders: { profile: loadProfile }, actions,
    pub: { register: { view: vRegister }, 'verify-email': { view: vVerify, load: loadVerify, always: true } },
    modals: {}, ok: {}
  };
})();
