'use strict';
/* Расширение мока: то, что описано в API.md («Лабораторный API», «Чат») + предлагаемый контракт для
 * подтверждения email, аватара, языка и поиска (docs/API_SPRINT_6_7.md).  Подключается из mock-server.js. */
const crypto = require('crypto');

module.exports = function install(c) {
  const { route, E, body, created, db, audit, paging, today, addDays, R, PASS, vUser, ORIGINS } = c;
  const iso = () => new Date().toISOString();
  const dayAgo = n => new Date(Date.now() - n * 864e5).toISOString();
  const doc = db.users.find(u => u.role === 'DOCTOR'), nurse = db.users.find(u => u.role === 'STATISTICIAN'), adm = db.users.find(u => u.role === 'ADMIN');
  db.users.forEach(u => Object.assign(u, { emailVerified: true, pendingEmail: null, avatar: null, language: 'ru' }));
  db.mail = []; db.vtokens = new Map();
  const slice = (list, q) => { const { page, size } = paging(q); return list.slice(page * size, page * size + size); };

  /* ======================= подтверждение email (6/3) ======================= */
  function sendMail(to, userId, kind) {
    const token = crypto.randomBytes(20).toString('hex');
    db.vtokens.set(token, { userId, email: to, kind, exp: Date.now() + 24 * 3600e3 });
    const link = `${ORIGINS[0]}/#verify-email?token=${token}`;
    db.mail.push({ to, subject: kind === 'CHANGE' ? 'Подтвердите новый email' : 'Подтвердите email', link, sentAt: iso() });
    console.log(`[mail] → ${to}: ${link}`);
  }
  route('POST', '/auth/register', null, req => {
    const b = body(req, { email: [R.notBlank, R.email, R.size(0, 254)], fullName: [R.notBlank, R.size(0, 200)], password: PASS });
    const email = b.email.trim().toLowerCase();
    if (db.users.some(x => x.email === email || x.pendingEmail === email)) throw E(409, 'Email уже используется', { email: 'Этот email уже зарегистрирован' });
    const u = c.mkUser(email, b.fullName.trim(), b.password, 'DOCTOR');
    Object.assign(u, { emailVerified: false, pendingEmail: null, avatar: null, language: 'ru' });
    lab.emp.set(u.id, 1); sendMail(email, u.id, 'REGISTER'); audit(u.id, 'USER_CREATED', 'USER', u.id);
    return created({ email, message: 'Письмо с подтверждением отправлено' });
  });
  route('POST', '/auth/verify-email', null, req => {
    const b = body(req, { token: [R.notBlank, R.size(0, 200)] }), t = db.vtokens.get(b.token);
    if (!t) throw E(400, 'Ссылка недействительна или уже использована', { token: 'Недействительный токен' });
    if (t.exp < Date.now()) { db.vtokens.delete(b.token); throw E(400, 'Срок действия ссылки истёк. Запросите новое письмо.', { token: 'Токен просрочен' }); }
    const u = db.users.find(x => x.id === t.userId);
    if (t.kind === 'CHANGE') { u.email = t.email; u.pendingEmail = null; } else u.emailVerified = true;
    u.version++; db.vtokens.delete(b.token); audit(u.id, 'USER_UPDATED', 'USER', u.id);
    return { email: u.email, verified: true };
  });
  route('POST', '/auth/resend-verification', null, req => {
    const b = body(req, { email: [R.notBlank, R.email] }), e = b.email.trim().toLowerCase();
    const u = db.users.find(x => (x.email === e && !x.emailVerified) || x.pendingEmail === e);
    if (u) sendMail(e, u.id, u.pendingEmail === e ? 'CHANGE' : 'REGISTER');
    return 204;
  });
  route('GET', '/dev/mailbox', null, () => ({ items: [...db.mail].reverse() }));   // только для демонстрации: «почтовый ящик»

  /* ======================= личный кабинет и аватар ======================= */
  route('GET', '/users/me', [], (req, u) => vUser(u));
  route('PUT', '/users/me', [], (req, u) => {
    const b = body(req, { fullName: [R.notBlank, R.size(0, 200)], email: [R.notBlank, R.email, R.size(0, 254)] });
    const email = b.email.trim().toLowerCase();
    if (email !== u.email && email !== u.pendingEmail) {
      if (db.users.some(x => x.id !== u.id && (x.email === email || x.pendingEmail === email))) throw E(409, 'Email уже используется', { email: 'Этот email уже занят' });
      u.pendingEmail = email; sendMail(email, u.id, 'CHANGE');
    }
    u.fullName = b.fullName.trim(); u.version++; audit(u.id, 'USER_UPDATED', 'USER', u.id);
    return vUser(u);
  });
  route('POST', '/users/me/avatar', [], (req, u) => {
    const ct = req.headers['content-type'] || '', m = /boundary=(.+)$/.exec(ct);
    if (!m) throw E(400, 'Ожидается multipart/form-data с полем file', { file: 'Выберите файл' });
    const raw = req.buf, delim = Buffer.from('--' + m[1]), start = raw.indexOf(delim), hdrEnd = raw.indexOf('\r\n\r\n', start);
    if (start < 0 || hdrEnd < 0) throw E(400, 'Некорректный запрос', { file: 'Файл не найден в запросе' });
    const head = raw.slice(start, hdrEnd).toString('utf8'), mime = (/Content-Type:\s*([^\r\n]+)/i.exec(head) || [])[1] || '';
    const end = raw.indexOf(delim, hdrEnd), data = raw.slice(hdrEnd + 4, end - 2);
    if (!/^image\/(png|jpeg|webp)$/.test(mime)) throw E(400, 'Недопустимый формат файла', { file: 'Допустимы PNG, JPEG и WebP' });
    if (data.length > 2 * 1024 * 1024) throw E(413, 'Файл слишком большой', { file: 'Размер файла не более 2 МБ' });
    if (!data.length) throw E(400, 'Пустой файл', { file: 'Файл пустой' });
    u.avatar = { type: mime, buf: data, at: Date.now() }; u.version++;
    return { hasAvatar: true, avatarUrl: `/users/${u.id}/avatar?v=${u.avatar.at}` };
  });
  route('DELETE', '/users/me/avatar', [], (req, u) => { u.avatar = null; u.version++; return 204; });
  route('GET', '/users/(\\d+)/avatar', [], (req, u, m) => {
    const x = db.users.find(y => y.id === +m[1]);
    if (!x || !x.avatar) throw E(404, 'Аватар не найден');
    return { __send: { status: 200, data: x.avatar.buf, headers: { 'Content-Type': x.avatar.type, 'Cache-Control': 'private, max-age=60' } } };
  });
  route('PUT', '/users/me/language', [], (req, u) => {
    const b = body(req, { language: [R.notBlank, R.oneOf(['ru', 'be', 'en'])] });
    u.language = b.language;
    return { __send: { status: 204, data: null, headers: { 'Set-Cookie': `lang=${b.language}; Path=/; Max-Age=31536000; SameSite=Lax` } } };
  });

  /* ======================= чат: список собеседников (API.md) ======================= */
  route('GET', '/chat/users', [], (req, u) => {
    const { page, size } = paging(req.q), all = db.users.filter(x => x.active && x.id !== u.id && x.emailVerified !== false).sort((a, b) => a.fullName.localeCompare(b.fullName, 'ru'));
    return { items: all.slice(page * size, page * size + size).map(x => ({ id: x.id, fullName: x.fullName })), page, size, hasNext: (page + 1) * size < all.length };
  });

  /* ======================= лабораторный API (API.md) ======================= */
  const lab = { dep: 1, item: 0, tpl: 0, pat: 0, study: 0, deps: [{ id: 1, name: 'Лаборатория' }], emp: new Map(), items: [], tpls: [], pats: [], studies: [] };
  [doc, nurse].forEach(u => lab.emp.set(u.id, 1));
  [['SUPPLY', 'Пробирка'], ['SUPPLY', 'Реагент для глюкозы'], ['SUPPLY', 'Перчатки'], ['EQUIPMENT', 'Анализатор'], ['EQUIPMENT', 'Центрифуга'], ['SUPPLY', 'Старая пипетка', false]]
    .forEach(([kind, name, active = true]) => lab.items.push({ id: ++lab.item, kind, name, active }));
  const depOf = u => { if (u.role === 'ADMIN') return null; const d = lab.emp.get(u.id); if (!d) throw E(403, 'Сотрудник не назначен в отделение'); return d; };
  const r2 = n => Math.round(n * 100) / 100, own = (u, x) => u.role === 'ADMIN' || x.department_id === depOf(u);
  const vTpl = t => ({ id: t.id, name: t.name, definition: t.definition, units: t.units, version: t.version, department_id: t.department_id, author_id: t.author_id, created_at: t.created_at });
  const vPat = p => ({ id: p.id, full_name: p.fullName, address: p.address, phone: p.phone, created_at: p.created_at });
  const vStudy = s => ({ id: s.id, template_id: s.template_id, template_name: s.template_name, patient_id: s.patient_id, patient_name: s.patient_name, department_id: s.department_id, status: s.completed_at ? 'COMPLETED' : 'DRAFT', definition: s.definition, units: s.units, results: s.results, created_at: s.created_at, completed_at: s.completed_at });

  route('GET', '/lab/departments', ['ADMIN'], () => lab.deps.map(d => ({ id: d.id, name: d.name })));
  route('POST', '/lab/departments', ['ADMIN'], req => {
    const b = body(req, { name: [R.notBlank, R.size(0, 120)] }), name = b.name.trim();
    if (lab.deps.some(d => d.name.toLowerCase() === name.toLowerCase())) throw E(409, 'Отделение уже существует', { name: 'Такое отделение уже есть' });
    const d = { id: ++lab.dep, name }; lab.deps.push(d); return created(d);
  });
  route('PUT', '/lab/employees/(\\d+)/department', ['ADMIN'], (req, u, m) => {
    const b = body(req, { departmentId: [R.notNull] }), emp = db.users.find(x => x.id === +m[1]);
    if (!emp || !emp.active || !['DOCTOR', 'STATISTICIAN'].includes(emp.role)) throw E(404, 'Активный врач или медсестра не найдены');
    if (!lab.deps.some(d => d.id === b.departmentId)) throw E(404, 'Отделение не найдено', { departmentId: 'Нет такого отделения' });
    lab.emp.set(emp.id, b.departmentId); return 204;
  });
  route('GET', '/lab/items', ['ADMIN', 'DOCTOR'], req => {
    const kind = req.q.get('kind'); if (!['SUPPLY', 'EQUIPMENT'].includes(kind)) throw E(400, 'Укажите kind: SUPPLY или EQUIPMENT', { kind: 'Обязательный параметр' });
    const inc = req.q.get('includeInactive') === 'true';
    return lab.items.filter(i => i.kind === kind && (inc || i.active)).map(i => ({ id: i.id, kind: i.kind, name: i.name, active: i.active }));
  });
  route('POST', '/lab/items', ['ADMIN'], req => {
    const b = body(req, { kind: [R.notNull, R.oneOf(['SUPPLY', 'EQUIPMENT'])], name: [R.notBlank, R.size(0, 120)] }), name = b.name.trim();
    if (lab.items.some(i => i.kind === b.kind && i.name.toLowerCase() === name.toLowerCase())) throw E(409, 'Позиция уже существует', { name: 'Такая позиция уже есть' });
    const i = { id: ++lab.item, kind: b.kind, name, active: true }; lab.items.push(i); return created(i);
  });
  route('PUT', '/lab/items/(\\d+)/active', ['ADMIN'], (req, u, m) => {
    const i = lab.items.find(x => x.id === +m[1]); if (!i) throw E(404, 'Позиция не найдена');
    i.active = req.q.get('active') === 'true'; return { id: i.id, kind: i.kind, name: i.name, active: i.active };
  });

  /* шаблоны */
  function checkTpl(b, withVersion) {
    const schema = { name: [R.notBlank, R.size(0, 200)], fields: [R.notNull], supplyIds: [R.notNull], equipment: [R.notNull] };
    if (withVersion) schema.version = [R.notNull];
    body({ json: b }, schema);
    const f = {};
    if (!Array.isArray(b.fields) || !b.fields.length) f.fields = 'Добавьте хотя бы одно поле результата';
    else {
      const keys = new Set();
      for (const x of b.fields) {
        if (!x || typeof x !== 'object' || !/^[a-z][A-Za-z0-9_]{0,39}$/.test(x.key || '')) { f.fields = 'Ключ поля: латиница и цифры, начинается с буквы'; break; }
        if (keys.has(x.key)) { f.fields = `Ключ «${x.key}» повторяется`; break; } keys.add(x.key);
        if (!String(x.label || '').trim()) { f.fields = 'У каждого поля должна быть подпись'; break; }
        if (!['NUMBER', 'TEXT'].includes(x.type)) { f.fields = 'Тип поля: NUMBER или TEXT'; break; }
      }
    }
    if (!Array.isArray(b.supplyIds) || b.supplyIds.some(id => !lab.items.some(i => i.id === id && i.kind === 'SUPPLY' && i.active))) f.supplyIds = 'Выбраны недоступные расходники';
    if (!Array.isArray(b.equipment) || b.equipment.some(e => !e || !lab.items.some(i => i.id === e.equipmentId && i.kind === 'EQUIPMENT' && i.active) || !(e.units > 0 && e.units <= 1000))) f.equipment = 'Оборудование должно быть активным, У.Е. — от 0,01 до 1000';
    if (Object.keys(f).length) throw E(400, 'Некорректные данные', f);
  }
  const unitsOf = b => r2(b.equipment.reduce((s, e) => s + e.units, 0));
  const defOf = b => ({ fields: b.fields.map(x => ({ key: x.key, label: String(x.label).trim(), type: x.type })), supplyIds: [...b.supplyIds], equipment: b.equipment.map(e => ({ equipmentId: e.equipmentId, units: e.units })) });
  const mkTpl = (author, dep, name, fields, supplyIds, equipment, days) => { const t = { id: ++lab.tpl, name, definition: { fields, supplyIds, equipment }, units: r2(equipment.reduce((s, e) => s + e.units, 0)), version: 0, department_id: dep, author_id: author, created_at: dayAgo(days), archived: false }; lab.tpls.push(t); return t; };
  mkTpl(doc.id, 1, 'Биохимическое исследование', [{ key: 'glucose', label: 'Глюкоза', type: 'NUMBER' }, { key: 'observation', label: 'Наблюдение', type: 'TEXT' }], [1, 2], [{ equipmentId: 4, units: 2.5 }], 50);
  mkTpl(doc.id, 1, 'Общий анализ крови', [{ key: 'hb', label: 'Гемоглобин', type: 'NUMBER' }, { key: 'wbc', label: 'Лейкоциты', type: 'NUMBER' }, { key: 'comment', label: 'Заключение', type: 'TEXT' }], [1, 3], [{ equipmentId: 4, units: 1.2 }], 40);
  mkTpl(doc.id, 1, 'Анализ мочи', [{ key: 'ph', label: 'Кислотность (pH)', type: 'NUMBER' }, { key: 'colour', label: 'Цвет', type: 'TEXT' }], [1], [{ equipmentId: 5, units: 0.8 }], 30);
  route('GET', '/lab/templates', ['DOCTOR', 'STATISTICIAN'], (req, u) => lab.tpls.filter(t => !t.archived && t.department_id === depOf(u)).map(vTpl));
  route('POST', '/lab/templates', ['DOCTOR'], (req, u) => {
    checkTpl(req.json); const dep = depOf(u), name = req.json.name.trim();
    if (lab.tpls.some(t => !t.archived && t.department_id === dep && t.name.toLowerCase() === name.toLowerCase())) throw E(409, 'Шаблон с таким названием уже есть', { name: 'Такое название уже занято' });
    const t = { id: ++lab.tpl, name, definition: defOf(req.json), units: unitsOf(req.json), version: 0, department_id: dep, author_id: u.id, created_at: iso(), archived: false };
    lab.tpls.push(t); return created(vTpl(t));
  });
  route('PUT', '/lab/templates/(\\d+)', ['DOCTOR'], (req, u, m) => {
    const t = lab.tpls.find(x => x.id === +m[1] && !x.archived && x.department_id === depOf(u)); if (!t) throw E(404, 'Шаблон не найден');
    checkTpl(req.json, true); if (req.json.version !== t.version) throw E(409, 'Объект уже изменен. Обновите данные.');
    Object.assign(t, { name: req.json.name.trim(), definition: defOf(req.json), units: unitsOf(req.json) }); t.version++; return vTpl(t);
  });
  route('DELETE', '/lab/templates/(\\d+)', ['DOCTOR'], (req, u, m) => {
    const t = lab.tpls.find(x => x.id === +m[1] && !x.archived && x.department_id === depOf(u)); if (!t) throw E(404, 'Шаблон не найден');
    if (+req.q.get('version') !== t.version) throw E(409, 'Объект уже изменен. Обновите данные.');
    t.archived = true; t.version++; return 204;
  });

  /* пациенты */
  [['Иванов Иван Иванович', 'ул. Советская, 12', '+375 29 111-22-33'], ['Петрова Анна Сергеевна', 'ул. Ленина, 4-15', '+375 33 222-33-44'], ['Сидоров Пётр Николаевич', 'пр. Победителей, 80', '+375 44 333-44-55'],
    ['Козлова Мария Андреевна', 'ул. Берёзовая, 7', '+375 29 444-55-66'], ['Новик Дмитрий Олегович', 'ул. Садовая, 21', '+375 25 555-66-77'], ['Иванова Елена Петровна', 'ул. Мира, 3', '+375 29 666-77-88']]
    .forEach((p, i) => lab.pats.push({ id: ++lab.pat, fullName: p[0], address: p[1], phone: p[2], created_at: dayAgo(70 - i * 5) }));
  route('GET', '/lab/patients', ['STATISTICIAN'], req => {
    const q = (req.q.get('q') || '').trim().toLowerCase(); if (q.length < 2) throw E(400, 'Введите не менее 2 символов', { q: 'Не менее 2 символов' });
    return slice(lab.pats.filter(p => (p.fullName + ' ' + p.address).toLowerCase().includes(q)), req.q).map(vPat);
  });
  route('POST', '/lab/patients', ['STATISTICIAN'], req => {
    const b = body(req, { fullName: [R.notBlank, R.size(0, 200)], address: [R.size(0, 300)], phone: [R.size(0, 40)] });
    if (lab.pats.some(p => p.fullName.toLowerCase() === b.fullName.trim().toLowerCase() && p.phone === (b.phone || ''))) throw E(409, 'Такой пациент уже есть', { fullName: 'Пациент с таким ФИО и телефоном уже есть' });
    const p = { id: ++lab.pat, fullName: b.fullName.trim(), address: (b.address || '').trim(), phone: (b.phone || '').trim(), created_at: iso() }; lab.pats.push(p); return created(vPat(p));
  });

  /* исследования */
  const mkStudy = (tpl, pat, dep, completedDays, results) => {
    const s = { id: ++lab.study, template_id: tpl.id, template_name: tpl.name, patient_id: pat.id, patient_name: pat.fullName, department_id: dep, definition: JSON.parse(JSON.stringify(tpl.definition)), units: tpl.units, results: null, created_at: dayAgo((completedDays == null ? 0 : completedDays) + 0.1), completed_at: null };
    if (completedDays != null) { s.results = results; s.completed_at = dayAgo(completedDays); } lab.studies.push(s); return s;
  };
  const T = lab.tpls, P = lab.pats;
  [[0, 0, 3, { glucose: 5.4, observation: 'в норме' }], [1, 1, 6, { hb: 132, wbc: 6.1, comment: 'без отклонений' }], [2, 2, 9, { ph: 6, colour: 'соломенный' }], [0, 3, 12, { glucose: 7.8, observation: 'повышена' }],
    [1, 4, 15, { hb: 118, wbc: 9.4, comment: 'лёгкая анемия' }], [0, 5, 22, { glucose: 4.9, observation: 'в норме' }], [2, 0, 28, { ph: 5.5, colour: 'жёлтый' }], [1, 2, 35, { hb: 141, wbc: 5.8, comment: 'в норме' }], [0, 1, 41, { glucose: 6.2, observation: 'на верхней границе' }]]
    .forEach(([t, p, d, r]) => mkStudy(T[t], P[p], 1, d, r));
  mkStudy(T[1], P[3], 1, null);
  route('GET', '/lab/studies', ['STATISTICIAN'], (req, u) => slice(lab.studies.filter(s => own(u, { department_id: s.department_id })).sort((a, b) => b.id - a.id), req.q).map(vStudy));
  route('GET', '/lab/studies/(\\d+)', ['STATISTICIAN'], (req, u, m) => { const s = lab.studies.find(x => x.id === +m[1] && x.department_id === depOf(u)); if (!s) throw E(404, 'Исследование не найдено'); return vStudy(s); });
  route('POST', '/lab/studies', ['STATISTICIAN'], (req, u) => {
    const b = body(req, { templateId: [R.notNull], patientId: [R.notNull] }), dep = depOf(u);
    const t = lab.tpls.find(x => x.id === b.templateId && x.department_id === dep), p = lab.pats.find(x => x.id === b.patientId);
    if (!t) throw E(404, 'Шаблон не найден', { templateId: 'Нет такого шаблона' }); if (t.archived) throw E(409, 'Шаблон архивирован', { templateId: 'Шаблон архивирован' });
    if (!p) throw E(404, 'Пациент не найден', { patientId: 'Нет такого пациента' });
    return created(vStudy(mkStudy(t, p, dep, null)));
  });
  route('POST', '/lab/studies/(\\d+)/complete', ['STATISTICIAN'], (req, u, m) => {
    const s = lab.studies.find(x => x.id === +m[1] && x.department_id === depOf(u)); if (!s) throw E(404, 'Исследование не найдено');
    const b = body(req, { results: [R.notNull] }); if (s.completed_at) throw E(409, 'Исследование уже завершено');
    const f = {}, r = b.results, keys = s.definition.fields.map(x => x.key);
    if (typeof r !== 'object' || r === null || Object.keys(r).some(k => !keys.includes(k))) f.results = 'Передайте только поля шаблона';
    else for (const x of s.definition.fields) {
      const v = r[x.key];
      if (x.type === 'NUMBER' && !(typeof v === 'number' && isFinite(v))) f[x.key] = 'Введите число';
      if (x.type === 'TEXT' && !(typeof v === 'string' && v.trim() && v.length <= 500)) f[x.key] = 'Введите текст (до 500 символов)';
    }
    if (Object.keys(f).length) throw E(400, 'Некорректные данные', f);
    s.results = r; s.completed_at = iso(); return vStudy(s);
  });
  route('GET', '/lab/statistics', ['ADMIN', 'DOCTOR', 'STATISTICIAN'], (req, u) => {
    const q = req.q, y = q.get('year'), qu = q.get('quarter'), from = q.get('from'), to = q.get('to'), D = /^\d{4}-\d{2}-\d{2}$/;
    if ((y || qu) && (from || to)) throw E(400, 'Не смешивайте from/to с year/quarter', { from: 'Выберите один способ задать период' });
    let a, z;
    if (from || to) { if (!D.test(from || '') || !D.test(to || '')) throw E(400, 'Укажите обе даты', { from: 'Формат ГГГГ-ММ-ДД' }); if (from > to) throw E(400, 'Дата «с» позже даты «по»', { from: 'Начало позже конца' }); a = from; z = to; }
    else if (y) { if (!/^\d{4}$/.test(y)) throw E(400, 'Некорректный год', { year: 'Четыре цифры' }); if (qu) { if (!['1', '2', '3', '4'].includes(qu)) throw E(400, 'Квартал от 1 до 4', { quarter: '1–4' }); a = `${y}-${String((+qu - 1) * 3 + 1).padStart(2, '0')}-01`; z = addDays(`${y}-${String(+qu * 3 + 1 > 12 ? 12 : +qu * 3 + 1).padStart(2, '0')}-01`, +qu === 4 ? 30 : -1); } else { a = `${y}-01-01`; z = `${y}-12-31`; } }
    else throw E(400, 'Укажите период: year[/quarter] или from+to', { year: 'Обязательный параметр' });
    const day = s => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Minsk' }).format(new Date(s));
    const out = new Map();
    lab.studies.filter(s => s.completed_at && day(s.completed_at) >= a && day(s.completed_at) <= z && (u.role === 'ADMIN' || s.department_id === depOf(u))).forEach(s => {
      let d = out.get(s.department_id); if (!d) out.set(s.department_id, d = { department_id: s.department_id, department_name: lab.deps.find(x => x.id === s.department_id).name, study_count: 0, units: 0, by_type: new Map() });
      d.study_count++; d.units += s.units; let t = d.by_type.get(s.template_id); if (!t) d.by_type.set(s.template_id, t = { template_id: s.template_id, template_name: s.template_name, study_count: 0, units: 0 });
      t.study_count++; t.units += s.units;
    });
    return [...out.values()].map(d => ({ ...d, units: r2(d.units), by_type: [...d.by_type.values()].map(t => ({ ...t, units: r2(t.units) })) }));
  });

  /* ======================= поиск (7/3) ======================= */
  const CAN = { DOCTOR: ['TEMPLATE', 'ITEM'], STATISTICIAN: ['PATIENT', 'STUDY', 'TEMPLATE'], ADMIN: ['TEMPLATE', 'ITEM', 'DEPARTMENT', 'USER'] };
  const au = id => { const x = db.users.find(y => y.id === id); return x ? { id: x.id, fullName: x.fullName } : null; };
  function corpus(u) {
    const L = [], at = CAN[u.role];
    if (at.includes('ITEM')) lab.items.forEach((x, i) => L.push({ type: 'ITEM', id: x.id, title: x.name, text: (x.kind === 'SUPPLY' ? 'Расходник' : 'Оборудование') + (x.active ? '' : '. Отключено'), author: au(adm.id), createdAt: dayAgo(90 - i) }));
    if (at.includes('DEPARTMENT')) lab.deps.forEach(d => L.push({ type: 'DEPARTMENT', id: d.id, title: d.name, text: 'Отделение', author: au(adm.id), createdAt: dayAgo(120) }));
    if (at.includes('TEMPLATE')) lab.tpls.filter(t => !t.archived).forEach(t => L.push({ type: 'TEMPLATE', id: t.id, title: t.name, text: 'Поля: ' + t.definition.fields.map(f => f.label).join(', ') + '. Расходники: ' + t.definition.supplyIds.map(i => (lab.items.find(x => x.id === i) || {}).name).join(', '), author: au(t.author_id), createdAt: t.created_at }));
    if (at.includes('PATIENT')) lab.pats.forEach(p => L.push({ type: 'PATIENT', id: p.id, title: p.fullName, text: `${p.address}. Тел. ${p.phone}`, author: au(nurse.id), createdAt: p.created_at }));
    if (at.includes('STUDY')) lab.studies.forEach(s => L.push({ type: 'STUDY', id: s.id, title: `${s.template_name} — ${s.patient_name}`, text: (s.completed_at ? 'Завершено. ' : 'Черновик. ') + Object.values(s.results || {}).join(', '), author: au(nurse.id), createdAt: s.completed_at || s.created_at }));
    if (at.includes('USER')) db.users.forEach(x => L.push({ type: 'USER', id: x.id, title: x.fullName, text: `${x.email}. ${x.role}`, author: au(adm.id), createdAt: dayAgo(100) }));
    return L;
  }
  route('GET', '/search', [], (req, u) => {
    const q = (req.q.get('q') || '').trim().toLowerCase();
    if (q.length < 2) throw E(400, 'Введите не менее 2 символов', { q: 'Не менее 2 символов' });
    const types = (req.q.get('type') || '').split(',').filter(Boolean), author = +req.q.get('author') || 0, from = req.q.get('from'), to = req.q.get('to'), sort = req.q.get('sort') || 'relevance';
    if (from && to && from > to) throw E(400, 'Дата «с» позже даты «по»', { from: 'Начало позже конца' });
    const words = q.split(/\s+/);
    let hits = corpus(u).map(x => { const t = x.title.toLowerCase(), b = (x.title + ' ' + x.text).toLowerCase(); return words.every(w => b.includes(w)) ? { ...x, score: words.reduce((s, w) => s + (t.includes(w) ? 3 : 1), 0) } : null; }).filter(Boolean);
    const facets = {}; hits.forEach(h => { facets[h.type] = (facets[h.type] || 0) + 1; });
    hits = hits.filter(h => (!types.length || types.includes(h.type)) && (!author || (h.author && h.author.id === author)) && (!from || h.createdAt.slice(0, 10) >= from) && (!to || h.createdAt.slice(0, 10) <= to));
    hits.sort(sort === 'date_desc' ? (a, b) => b.createdAt.localeCompare(a.createdAt) : sort === 'date_asc' ? (a, b) => a.createdAt.localeCompare(b.createdAt) : sort === 'title' ? (a, b) => a.title.localeCompare(b.title, 'ru') : (a, b) => b.score - a.score || b.createdAt.localeCompare(a.createdAt));
    const { page, size } = paging(req.q);
    return { items: hits.slice(page * size, page * size + size).map(({ score, ...x }) => x), page, size, totalElements: hits.length, totalPages: Math.ceil(hits.length / size), facets };
  });
  route('GET', '/search/authors', [], () => db.users.filter(x => x.active).map(x => ({ id: x.id, fullName: x.fullName })));

  /* ======================= WebSocket /ws/chat (API.md) ======================= */
  const conns = new Set();
  const enc = s => { const p = Buffer.from(s), n = p.length; let h; if (n < 126) h = Buffer.from([0x81, n]); else if (n < 65536) { h = Buffer.alloc(4); h[0] = 0x81; h[1] = 126; h.writeUInt16BE(n, 2); } else { h = Buffer.alloc(10); h[0] = 0x81; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2); } return Buffer.concat([h, p]); };
  const tell = (cn, o) => { try { cn.sock.write(enc(JSON.stringify(o))); } catch (e) { /* закрыт */ } };
  function handle(cn, text) {
    let m; try { m = JSON.parse(text); } catch (e) { return tell(cn, { type: 'ERROR', code: 'BAD_REQUEST', message: 'Некорректный кадр' }); }
    if (!cn.uid) {
      const t = m && m.type === 'AUTH' && db.tokens.get(m.token), u = t && t.exp > Date.now() && db.users.find(x => x.id === t.id);
      if (!u || !u.active || u.tokenVersion !== t.ver) { tell(cn, { type: 'ERROR', code: 'UNAUTHORIZED', message: 'Ошибка аутентификации' }); return cn.sock.end(); }
      cn.uid = u.id; clearTimeout(cn.timer); return tell(cn, { type: 'AUTH_OK', userId: u.id });
    }
    const txt = typeof m.text === 'string' ? m.text.trim() : '';
    if (m.type !== 'GROUP_SEND' && m.type !== 'PRIVATE_SEND') return tell(cn, { type: 'ERROR', code: 'BAD_REQUEST', message: 'Неизвестная команда' });
    if (!txt || m.text.length > 2000) return tell(cn, { type: 'ERROR', code: 'BAD_REQUEST', message: 'Текст — от 1 до 2000 символов' });
    const ev = { id: crypto.randomUUID(), senderId: cn.uid, recipientId: null, text: m.text, sentAt: iso() };
    if (m.type === 'GROUP_SEND') { ev.type = 'GROUP_MESSAGE'; return conns.forEach(x => x.uid && tell(x, ev)); }
    const rid = m.recipientId;
    if (!Number.isInteger(rid) || rid === cn.uid) return tell(cn, { type: 'ERROR', code: 'BAD_REQUEST', message: 'Некорректный получатель' });
    const target = [...conns].filter(x => x.uid === rid);
    if (!target.length || !db.users.some(x => x.id === rid && x.active)) return tell(cn, { type: 'ERROR', code: 'RECIPIENT_UNAVAILABLE', message: 'Получатель сейчас недоступен' });
    ev.type = 'PRIVATE_MESSAGE'; ev.recipientId = rid;
    conns.forEach(x => (x.uid === rid || x.uid === cn.uid) && tell(x, ev));
  }
  return {
    upgrade(req, sock) {
      if (req.url.split('?')[0] !== '/ws/chat') return sock.destroy();
      const origin = req.headers.origin; if (origin && !ORIGINS.includes(origin)) { sock.write('HTTP/1.1 403 Forbidden\r\n\r\n'); return sock.destroy(); }
      const key = req.headers['sec-websocket-key']; if (!key) return sock.destroy();
      sock.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
      const cn = { sock, uid: null }; conns.add(cn);
      cn.timer = setTimeout(() => { if (!cn.uid) { tell(cn, { type: 'ERROR', code: 'UNAUTHORIZED', message: 'Не получен токен за 10 секунд' }); sock.end(); } }, 10000);
      let buf = Buffer.alloc(0);
      sock.on('data', d => {
        buf = Buffer.concat([buf, d]);
        for (;;) {
          if (buf.length < 2) return;
          const op = buf[0] & 15; let len = buf[1] & 127, off = 2;
          if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; } else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
          const masked = buf[1] & 128, total = off + (masked ? 4 : 0) + len; if (buf.length < total) return;
          let p = buf.slice(off + (masked ? 4 : 0), total); if (masked) { const k = buf.slice(off, off + 4); p = Buffer.from(p.map((b, i) => b ^ k[i % 4])); }
          buf = buf.slice(total);
          if (op === 8) { sock.end(); return; } if (op === 9) { sock.write(Buffer.from([0x8A, 0])); continue; } if (op === 1) handle(cn, p.toString('utf8'));
        }
      });
      const gone = () => { clearTimeout(cn.timer); conns.delete(cn); }; sock.on('close', gone); sock.on('error', gone);
    }
  };
};
