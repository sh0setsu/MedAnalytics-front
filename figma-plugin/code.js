// Med Complex UI Generator — планшет (1024×768) и телефон (390×844).
// Запуск: Plugins → Development → Import plugin from manifest… → manifest.json → Run.

const COL = {
  primary: "#2563EB",
  text: "#111827",
  muted: "#6B7280",
  border: "#E5E7EB",
  borderDark: "#D1D5DB",
  zebra: "#F9FAFB",
  head: "#F3F4F6",
  white: "#FFFFFF",
  red: "#DC2626",
  green: "#16A34A",
  barDoctor: "#E6F0FA",
  barNurse: "#FFF3CD",
  barAdmin: "#E6FFE6",
};

function hex(h) {
  const n = parseInt(h.slice(1), 16);
  return { r: ((n >> 16) & 255) / 255, g: ((n >> 8) & 255) / 255, b: (n & 255) / 255 };
}
function solid(h) {
  return [{ type: "SOLID", color: hex(h) }];
}
function def(v, d) {
  return v === undefined ? d : v;
}

// ---------- Базовые помощники ----------
function text(chars, o) {
  o = o || {};
  const t = figma.createText();
  t.fontName = { family: "Inter", style: o.weight || "Regular" };
  t.fontSize = o.size || 14;
  t.characters = chars;
  t.fills = solid(o.color || COL.text);
  if (o.width) {
    t.resize(o.width, 20);
    t.textAutoResize = "HEIGHT";
  }
  if (o.align) t.textAlignHorizontal = o.align;
  return t;
}

function frame(name, o) {
  o = o || {};
  const f = figma.createFrame();
  f.name = name;
  f.fills = o.fill ? solid(o.fill) : [];
  f.layoutMode = o.dir || "HORIZONTAL";
  f.itemSpacing = o.gap || 0;
  f.paddingLeft = f.paddingRight = def(o.px, def(o.pad, 0));
  f.paddingTop = f.paddingBottom = def(o.py, def(o.pad, 0));
  f.cornerRadius = o.radius || 0;
  f.clipsContent = !!o.clip;
  f.primaryAxisAlignItems = o.main || "MIN";
  f.counterAxisAlignItems = o.cross || "CENTER";
  const horiz = f.layoutMode === "HORIZONTAL";
  if (o.w || o.h) f.resize(o.w || 100, o.h || 100);
  f.primaryAxisSizingMode = (horiz ? o.w : o.h) ? "FIXED" : "AUTO";
  f.counterAxisSizingMode = (horiz ? o.h : o.w) ? "FIXED" : "AUTO";
  return f;
}

function border(f, color) {
  f.strokes = solid(color || COL.border);
  f.strokeWeight = 1;
  f.strokeAlign = "INSIDE";
  return f;
}
function bottomBorder(f, color) {
  f.strokes = solid(color || COL.border);
  f.strokeAlign = "INSIDE";
  if ("strokeBottomWeight" in f) {
    f.strokeTopWeight = 0;
    f.strokeLeftWeight = 0;
    f.strokeRightWeight = 0;
    f.strokeBottomWeight = 1;
  } else {
    f.strokeWeight = 1;
  }
  return f;
}
function topBorder(f, color) {
  f.strokes = solid(color || COL.border);
  f.strokeAlign = "INSIDE";
  if ("strokeTopWeight" in f) {
    f.strokeBottomWeight = 0;
    f.strokeLeftWeight = 0;
    f.strokeRightWeight = 0;
    f.strokeTopWeight = 1;
  } else {
    f.strokeWeight = 1;
  }
  return f;
}
function shadow(f, a) {
  f.effects = [
    {
      type: "DROP_SHADOW",
      color: { r: 0, g: 0, b: 0, a: a || 0.08 },
      offset: { x: 0, y: 2 },
      radius: 8,
      spread: 0,
      visible: true,
      blendMode: "NORMAL",
    },
  ];
  return f;
}
function stretch(n) {
  n.layoutAlign = "STRETCH";
  return n;
}
function grow(n) {
  n.layoutGrow = 1;
  return n;
}
function spacer() {
  const s = figma.createFrame();
  s.name = "Spacer";
  s.fills = [];
  s.resize(1, 1);
  s.layoutGrow = 1;
  return s;
}
function add(parent) {
  for (let i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]);
  return parent;
}
function fmt(n) {
  return String(Math.round(n * 100) / 100).replace(".", ",");
}
function num(s) {
  return parseFloat(String(s).replace(",", "."));
}

// ---------- Компоненты ----------
function btn(label, kind, small) {
  const styles = {
    primary: { fill: COL.primary, color: COL.white, stroke: null },
    secondary: { fill: COL.white, color: COL.text, stroke: COL.borderDark },
    danger: { fill: COL.white, color: COL.red, stroke: COL.red },
    dangerSolid: { fill: COL.red, color: COL.white, stroke: null },
  };
  const s = styles[kind || "primary"];
  const b = frame("Button / " + label, {
    h: small ? 36 : 40,
    px: small ? 12 : 16,
    radius: 8,
    fill: s.fill,
    main: "CENTER",
    cross: "CENTER",
  });
  if (s.stroke) border(b, s.stroke);
  b.appendChild(text(label, { size: small ? 13 : 14, weight: "Medium", color: s.color }));
  return b;
}

function dropdown(label, w) {
  const d = frame("Dropdown", { w: w, h: 40, px: 12, fill: COL.white, radius: 8, main: "SPACE_BETWEEN", cross: "CENTER" });
  border(d, COL.borderDark);
  add(d, text(label, { size: 14 }), text("▾", { size: 14, color: COL.muted }));
  return d;
}

function input(placeholder, w, filled) {
  const d = frame("Input", { w: w, h: 40, px: 12, fill: COL.white, radius: 8, cross: "CENTER" });
  border(d, COL.borderDark);
  d.appendChild(text(placeholder, { size: 14, color: filled ? COL.text : COL.muted }));
  return d;
}

function badge(label, kind) {
  const c = kind === "neuro" ? { bg: "#EDE9FE", fg: "#6D28D9" } : { bg: "#DBEAFE", fg: "#1D4ED8" };
  const b = frame("Badge", { px: 10, py: 4, radius: 999, fill: c.bg });
  b.appendChild(text(label, { size: 12, weight: "Medium", color: c.fg }));
  return b;
}

function cell(v, w, o) {
  const c = frame("Cell", { w: w, h: o.head ? 40 : 44, px: 12, cross: "CENTER", main: o.right ? "MAX" : "MIN" });
  if (typeof v === "object") {
    c.appendChild(badge(v.badge, v.kind));
    return c;
  }
  c.appendChild(
    text(String(v), {
      size: o.head ? 13 : 14,
      weight: o.head || o.bold ? "Semi Bold" : "Regular",
      color: o.head ? "#374151" : COL.text,
      width: w - 24,
      align: o.right ? "RIGHT" : "LEFT",
    })
  );
  return c;
}

function table(cols, rows, widths, o) {
  o = o || {};
  const rf = def(o.rightFrom, 999);
  const t = frame("Table", { dir: "VERTICAL" });
  const hdr = frame("Header", { fill: COL.head });
  bottomBorder(hdr, COL.borderDark);
  cols.forEach(function (c, i) {
    hdr.appendChild(cell(c, widths[i], { head: true, right: i >= rf }));
  });
  t.appendChild(hdr);
  rows.forEach(function (r, ri) {
    const last = o.boldLast && ri === rows.length - 1;
    const bg = o.selected === ri ? "#DBEAFE" : last ? "#E5E7EB" : ri % 2 ? COL.zebra : COL.white;
    const row = frame("Row " + (ri + 1), { fill: bg });
    bottomBorder(row);
    r.forEach(function (v, i) {
      row.appendChild(cell(v, widths[i], { bold: last, right: i >= rf }));
    });
    t.appendChild(row);
  });
  return t;
}

function card(child, name) {
  const c = frame(name || "Card", { dir: "VERTICAL", fill: COL.white, radius: 8, clip: true });
  border(c);
  c.appendChild(child);
  return c;
}

function statCard(label, value, w, vs) {
  const c = frame("Stat card", { dir: "VERTICAL", w: w, pad: 16, gap: 4, fill: COL.white, radius: 8, cross: "MIN" });
  border(c);
  add(c, text(label, { size: 13, color: COL.muted, width: w - 32 }), text(value, { size: vs || 24, weight: "Semi Bold" }));
  return c;
}

function topBar(title, bg, items, w, h, fs) {
  const small = w < 600;
  const b = frame("Top bar", { w: w, h: h, px: small ? 16 : 24, gap: small ? 8 : 16, fill: bg, cross: "CENTER" });
  b.appendChild(text(title, { size: fs || 18, weight: "Semi Bold" }));
  b.appendChild(spacer());
  items.forEach(function (i) {
    b.appendChild(i);
  });
  bottomBorder(b, COL.borderDark);
  shadow(b, 0.06);
  return b;
}

function footerBar(h, px) {
  const f = frame("Bottom bar", { h: h, px: px, gap: 12, fill: COL.white, cross: "CENTER" });
  topBorder(f);
  return f;
}

function screen(name, bg, w, h) {
  const s = frame(name, { dir: "VERTICAL", w: w, h: h, fill: bg || COL.zebra, cross: "MIN" });
  s.clipsContent = true;
  return s;
}

function body(px, py, gap) {
  return frame("Body", { dir: "VERTICAL", px: px, py: py, gap: gap, cross: "MIN" });
}

// ---------- Данные ----------
const DOC_COLS = ["Исследование", "Кол-во у.е.", "1 (№)", "1 (У.Е.)", "2 (№)", "2 (У.Е.)", "3 (№)", "3 (У.Е.)", "4 (№)", "4 (У.Е.)"];
const DOC_ROWS = [
  ["ЭХО КГ", "6,6", "1", "6,6", "0", "0", "0", "0", "4", "26,4"],
  ["ЭХО КГ (ОИТР)", "6,9", "0", "0", "0", "0", "0", "0", "1", "6,9"],
  ["ЭХО КГ совм. осмотр", "6,6", "1", "6,6", "0", "0", "1", "6,6", "1", "6,6"],
  ["УЗИ БЦА", "4,8", "0", "0", "0", "0", "0", "0", "0", "0"],
  ["УЗИ вен н/к (ОИТР)", "6,25", "1", "6,25", "0", "0", "0", "0", "0", "0"],
];
const NURSE_COLS = [
  "Вид исследования",
  "I кв. (Всего)", "I кв. (%)",
  "II кв. (Всего)", "II кв. (%)",
  "6 мес. (Всего)", "6 мес. (%)",
  "III кв. (Всего)", "III кв. (%)",
  "9 мес. (Всего)", "9 мес. (%)",
];
const NURSE_ROWS = [
  ["1. Электрокардиография", "0", "0,0%", "0", "0,0%", "0", "0,0%", "0", "0,0%", "0", "0,0%"],
  ["2. ЭКГ с мед. пробами", "1", "2,6%", "0", "0,0%", "1", "2,1%", "0", "0,0%", "1", "1,8%"],
  ["4. ЭКГ - картирование", "7", "17,9%", "0", "0,0%", "7", "14,6%", "0", "0,0%", "7", "12,5%"],
  ["6. Тредмил - тест", "4", "10,3%", "0", "0,0%", "4", "8,3%", "0", "0,0%", "4", "7,1%"],
  ["8. ЭФИ ЧПЭКС", "0", "0,0%", "9", "100,0%", "9", "18,8%", "0", "0,0%", "9", "16,1%"],
  ["9. Эхокардиография", "3", "7,7%", "0", "0,0%", "3", "6,3%", "0", "0,0%", "3", "5,4%"],
  ["14. ХМ ЭКГ", "0", "0,0%", "0", "0,0%", "0", "0,0%", "8", "100,0%", "8", "14,3%"],
  ["15. СМАД", "9", "23,1%", "0", "0,0%", "9", "18,8%", "0", "0,0%", "9", "16,1%"],
  ["ВСЕГО:", "39", "100,0%", "9", "100,0%", "48", "100,0%", "8", "100,0%", "56", "100,0%"],
];
const FD = { badge: "Функциональная диагностика", kind: "fd" };
const NF = { badge: "Нейрофизиология", kind: "neuro" };
const ADMIN_ROWS = [
  ["1", "ЭКГ с пробами, ФН", FD, "1.2"],
  ["2", "ВЭМ, тредмил", FD, "4.8"],
  ["3", "ЭЭГ (фс+0.5; гв+0.6)", NF, "5.1"],
  ["4", "ЭХО КГ", FD, "6.6"],
];

// ---------- Авторизация (общая для планшета и телефона) ----------
function buildLogin(name, w, h, cardW, pad) {
  const s = screen(name, "#EEF2F7", w, h);
  s.primaryAxisAlignItems = "CENTER";
  s.counterAxisAlignItems = "CENTER";
  const inner = cardW - pad * 2;
  const c = frame("Login card", { dir: "VERTICAL", w: cardW, pad: pad, gap: 16, fill: COL.white, radius: 12, cross: "MIN" });
  shadow(c, 0.1);
  const loginBtn = btn("Войти в систему", "primary");
  add(
    c,
    text("Авторизация в медицинском комплексе", { size: 20, weight: "Semi Bold", width: inner }),
    text("Выберите вашу роль в системе:", { size: 14, color: COL.muted }),
    dropdown("Врач (ФД и Нейрофизиология)", inner),
    loginBtn
  );
  stretch(loginBtn);
  s.appendChild(c);
  return { node: s, loginBtn: loginBtn };
}

// ===================== ПЛАНШЕТ 1024×768 =====================
function tabletDoctor() {
  const W = 1024, H = 768;
  const s = screen("T2. АРМ Врача (планшет)", COL.zebra, W, H);
  const back = btn("Выход к ролям", "secondary");
  s.appendChild(
    topBar("АРМ Врача — Журнал исследований и У.Е.", COL.barDoctor, [
      text("Врач: Хотько Н.Г.", { size: 14, weight: "Medium" }),
      dropdown("Декабрь", 130),
      back,
    ], W, 64, 17)
  );
  const rows = DOC_ROWS.slice();
  const total = ["Итого", ""];
  for (let i = 2; i < DOC_COLS.length; i++) {
    let sum = 0;
    DOC_ROWS.forEach(function (r) {
      sum += num(r[i]);
    });
    total.push(fmt(sum));
  }
  rows.push(total);
  const widths = [180, 90, 88, 88, 88, 88, 88, 88, 88, 88];
  const b = body(24, 24, 16);
  b.appendChild(card(table(DOC_COLS, rows, widths, { rightFrom: 1, boldLast: true }), "Journal table"));
  s.appendChild(b);
  stretch(b);
  grow(b);
  const f = footerBar(64, 24);
  const dot = figma.createEllipse();
  dot.resize(8, 8);
  dot.fills = solid(COL.green);
  add(f, dot, text("Все изменения сохранены", { size: 13, color: COL.muted }), spacer(), btn("Сохранить дневной журнал", "primary"));
  s.appendChild(f);
  stretch(f);
  return { node: s, back: back };
}

function tabletNurse() {
  const W = 1024, H = 768;
  const s = screen("T3. АРМ Медсестры (планшет)", COL.zebra, W, H);
  const back = btn("Выход к ролям", "secondary");
  s.appendChild(
    topBar("АРМ Медсестры — Сводный отчёт по периодам", COL.barNurse, [
      text("Период:", { size: 14, color: COL.muted }),
      dropdown("III квартал", 160),
      back,
    ], W, 64, 17)
  );
  const widths = [170, 78, 78, 78, 78, 78, 78, 78, 78, 78, 78];
  const b = body(24, 24, 16);
  const stats = frame("Summary cards", { gap: 16, cross: "MIN" });
  add(stats, statCard("Всего исследований (III кв.)", "8", 300), statCard("Самое частое исследование", "14. ХМ ЭКГ", 300), statCard("Всего за 9 месяцев", "56", 300));
  b.appendChild(stats);
  b.appendChild(card(table(NURSE_COLS, NURSE_ROWS, widths, { rightFrom: 1, boldLast: true }), "Report table"));
  s.appendChild(b);
  stretch(b);
  grow(b);
  const f = footerBar(64, 24);
  f.primaryAxisAlignItems = "MAX";
  f.appendChild(btn("Печать отчета / Экспорт  ▾", "primary"));
  s.appendChild(f);
  stretch(f);
  return { node: s, back: back };
}

function tabletAdmin() {
  const W = 1024, H = 768;
  const s = screen("T4. Администратор (планшет)", COL.zebra, W, H);
  const back = btn("Выход к ролям", "secondary");
  s.appendChild(topBar("Справочник услуг: нормативы У.Е.", COL.barAdmin, [back], W, 64, 17));
  const widths = [60, 330, 320, 170];
  const b = body(24, 24, 16);
  const tools = frame("Toolbar", { gap: 12, cross: "CENTER" });
  add(
    tools,
    input("Поиск по названию", 220, false),
    dropdown("Все категории", 180),
    spacer(),
    btn("Добавить исследование", "primary"),
    btn("Изменить", "secondary"),
    btn("Удалить", "danger")
  );
  b.appendChild(tools);
  stretch(tools);
  b.appendChild(card(table(["ID", "Наименование исследования", "Категория", "Коэффициент У.Е."], ADMIN_ROWS, widths, { selected: 2, rightFrom: 3 }), "Catalog table"));
  s.appendChild(b);
  stretch(b);
  grow(b);
  return { node: s, back: back };
}

// ===================== ТЕЛЕФОН 390×844 =====================
function chip(label, active) {
  const c = frame("Chip", { px: 14, py: 8, radius: 999, fill: active ? COL.primary : COL.white, main: "CENTER" });
  if (!active) border(c, COL.borderDark);
  c.appendChild(text(label, { size: 13, weight: "Medium", color: active ? COL.white : COL.text }));
  return c;
}

function metric(label, value, editable) {
  const m = frame("Metric", { dir: "VERTICAL", gap: 4, cross: "MIN" });
  m.appendChild(text(label, { size: 12, color: COL.muted }));
  const box = frame("Value", { w: 161, h: 40, px: 12, radius: 8, fill: editable ? COL.white : COL.head, cross: "CENTER" });
  border(box, editable ? COL.primary : COL.border);
  box.appendChild(text(value, { size: 14, weight: "Medium" }));
  m.appendChild(box);
  return m;
}

function entryCard(name, rate, n, ue) {
  const c = frame("Entry", { dir: "VERTICAL", pad: 12, gap: 8, fill: COL.white, radius: 12, cross: "MIN" });
  border(c);
  const head = frame("Head", { main: "SPACE_BETWEEN", cross: "CENTER" });
  add(head, text(name, { size: 14, weight: "Semi Bold" }), spacer(), text(rate + " у.е.", { size: 13, color: COL.muted }));
  const m = frame("Metrics", { gap: 12, cross: "MIN" });
  add(m, metric("Кол-во (№)", n, true), metric("У.Е.", ue, false));
  add(c, head, m);
  stretch(head);
  return c;
}

function phoneDoctor() {
  const W = 390, H = 844;
  const s = screen("P2. АРМ Врача (телефон)", COL.zebra, W, H);
  const back = btn("Выход", "secondary", true);
  s.appendChild(topBar("АРМ Врача", COL.barDoctor, [back], W, 56, 17));

  const b = body(16, 16, 12);
  const info = frame("Info", { gap: 8, main: "SPACE_BETWEEN", cross: "CENTER" });
  add(info, text("Врач: Хотько Н.Г.", { size: 14, weight: "Medium" }), spacer(), text("Журнал за месяц", { size: 13, color: COL.muted }));
  const month = dropdown("Декабрь", 358);
  const chips = frame("Day chips", { gap: 8, cross: "CENTER" });
  add(chips, chip("День 1", true), chip("День 2", false), chip("День 3", false), chip("День 4", false));
  add(b, info, month, chips);
  stretch(info);
  stretch(month);

  const shown = DOC_ROWS.slice(0, 4);
  let cnt = 0, ue = 0;
  shown.forEach(function (r) {
    const e = entryCard(r[0], r[1], r[2], r[3]);
    b.appendChild(e);
    stretch(e);
    cnt += num(r[2]);
    ue += num(r[3]);
  });
  const tot = frame("Total", { pad: 14, fill: "#E5E7EB", radius: 12, main: "SPACE_BETWEEN", cross: "CENTER" });
  add(tot, text("Итого за день 1", { size: 14, weight: "Semi Bold" }), spacer(), text(fmt(cnt) + " · " + fmt(ue) + " у.е.", { size: 14, weight: "Semi Bold" }));
  b.appendChild(tot);
  stretch(tot);
  s.appendChild(b);
  stretch(b);
  grow(b);

  const f = footerBar(72, 16);
  const save = btn("Сохранить дневной журнал", "primary");
  f.appendChild(save);
  grow(save);
  s.appendChild(f);
  stretch(f);
  return { node: s, back: back };
}

function phoneNurse() {
  const W = 390, H = 844;
  const s = screen("P3. АРМ Медсестры (телефон)", COL.zebra, W, H);
  const back = btn("Выход", "secondary", true);
  s.appendChild(topBar("АРМ Медсестры", COL.barNurse, [back], W, 56, 17));

  const b = body(16, 16, 12);
  const period = dropdown("Период: III квартал", 358);
  const stats = frame("Summary cards", { gap: 12, cross: "MIN" });
  add(stats, statCard("Всего (III кв.)", "8", 173, 20), statCard("Самое частое", "ХМ ЭКГ", 173, 20));
  add(b, period, stats);
  stretch(period);
  stretch(stats);

  const rows = NURSE_ROWS.map(function (r) {
    return [r[0], r[7], r[8]];
  });
  const t = table(["Вид исследования", "Всего", "%"], rows, [200, 70, 88], { rightFrom: 1, boldLast: true });
  const c = card(t, "Report list");
  b.appendChild(c);
  stretch(c);
  s.appendChild(b);
  stretch(b);
  grow(b);

  const f = footerBar(72, 16);
  const exp = btn("Печать отчета / Экспорт  ▾", "primary");
  f.appendChild(exp);
  grow(exp);
  s.appendChild(f);
  stretch(f);
  return { node: s, back: back };
}

function adminCard(r, selected) {
  const c = frame("Item", { dir: "VERTICAL", pad: 12, gap: 8, fill: selected ? "#DBEAFE" : COL.white, radius: 12, cross: "MIN" });
  border(c, selected ? COL.primary : COL.border);
  const head = frame("Head", { main: "SPACE_BETWEEN", cross: "CENTER" });
  add(head, text(r[1], { size: 14, weight: "Semi Bold" }), spacer(), text("№ " + r[0], { size: 12, color: COL.muted }));
  const meta = frame("Meta", { main: "SPACE_BETWEEN", cross: "CENTER" });
  add(meta, badge(r[2].badge, r[2].kind), spacer(), text(r[3] + " у.е.", { size: 14, weight: "Medium" }));
  add(c, head, meta);
  stretch(head);
  stretch(meta);
  return c;
}

function phoneAdmin() {
  const W = 390, H = 844;
  const s = screen("P4. Администратор (телефон)", COL.zebra, W, H);
  const back = btn("Выход", "secondary", true);
  s.appendChild(topBar("Справочник услуг", COL.barAdmin, [back], W, 56, 17));

  const b = body(16, 16, 12);
  const search = input("Поиск по названию", 358, false);
  const cat = dropdown("Все категории", 358);
  add(b, search, cat);
  stretch(search);
  stretch(cat);
  ADMIN_ROWS.forEach(function (r, i) {
    const c = adminCard(r, i === 2);
    b.appendChild(c);
    stretch(c);
  });
  s.appendChild(b);
  stretch(b);
  grow(b);

  const f = footerBar(72, 16);
  const a = btn("Добавить", "primary");
  const e = btn("Изменить", "secondary");
  const d = btn("Удалить", "danger");
  add(f, a, e, d);
  grow(a);
  grow(e);
  grow(d);
  s.appendChild(f);
  stretch(f);
  return { node: s, back: back };
}

// ---------- Модальные окна ----------
function field(label, value, filled, w) {
  const f = frame("Field", { dir: "VERTICAL", gap: 6, cross: "MIN" });
  f.appendChild(text(label, { size: 13, weight: "Medium", color: "#374151" }));
  f.appendChild(input(value, w, filled));
  return f;
}

// sheet = true → нижняя шторка (телефон), иначе окно по центру (планшет)
function modalScreen(name, base, x, y, title, makeContent, buttons, sheet) {
  const W = base.width, H = base.height;
  const s = base.clone();
  s.name = name;
  s.x = x;
  s.y = y;

  const overlay = frame("Overlay", { dir: "VERTICAL", w: W, h: H, main: sheet ? "MAX" : "CENTER", cross: "CENTER" });
  s.appendChild(overlay);
  overlay.layoutPositioning = "ABSOLUTE";
  overlay.x = 0;
  overlay.y = 0;
  overlay.resize(W, H);
  overlay.fills = [{ type: "SOLID", color: hex("#111827"), opacity: 0.55 }];

  const mw = sheet ? W : 480;
  const pad = sheet ? 20 : 24;
  const inner = mw - pad * 2;
  const m = frame("Modal", { dir: "VERTICAL", w: mw, pad: pad, gap: sheet ? 14 : 16, fill: COL.white, radius: 12, cross: "MIN" });
  if (sheet) {
    m.topLeftRadius = 16;
    m.topRightRadius = 16;
    m.bottomLeftRadius = 0;
    m.bottomRightRadius = 0;
    m.paddingBottom = 32;
  }
  shadow(m, 0.2);
  m.appendChild(text(title, { size: 20, weight: "Semi Bold" }));
  makeContent(inner).forEach(function (c) {
    m.appendChild(c);
  });
  const row = frame("Actions", { gap: 8, main: "MAX", cross: "CENTER" });
  buttons.forEach(function (bt) {
    row.appendChild(bt);
    if (sheet) grow(bt);
  });
  m.appendChild(row);
  stretch(row);
  overlay.appendChild(m);
  return s;
}

function buildModals(adminNode, y, step, sheet) {
  const out = [];
  out.push(
    modalScreen(
      (sheet ? "P5" : "T5") + ". Модалка: Новое исследование", adminNode, 0, y, "Новое исследование",
      function (w) {
        return [field("Название исследования", "Введите название", false, w), field("Категория", "Функциональная диагностика", true, w), field("Коэффициент У.Е.", "0,0", false, w)];
      },
      [btn("Отмена", "secondary"), btn("Добавить", "primary")], sheet
    )
  );
  out.push(
    modalScreen(
      (sheet ? "P6" : "T6") + ". Модалка: Редактирование", adminNode, step, y, "Редактирование",
      function (w) {
        return [field("Название исследования", "ЭЭГ (фс+0.5; гв+0.6)", true, w), field("Категория", "Нейрофизиология", true, w), field("Коэффициент У.Е.", "5.1", true, w)];
      },
      [btn("Отмена", "secondary"), btn("Сохранить", "primary")], sheet
    )
  );
  out.push(
    modalScreen(
      (sheet ? "P7" : "T7") + ". Модалка: Удаление", adminNode, step * 2, y, "Удалить исследование?",
      function (w) {
        return [text("«ЭЭГ (фс+0.5; гв+0.6)» будет удалено из справочника. Это действие нельзя отменить.", { size: 14, color: COL.muted, width: w })];
      },
      [btn("Отмена", "secondary"), btn("Удалить", "dangerSolid")], sheet
    )
  );
  return out;
}

// ---------- Прототип ----------
async function link(node, dest) {
  const reactions = [
    {
      trigger: { type: "ON_CLICK" },
      actions: [{ type: "NODE", destinationId: dest.id, navigation: "NAVIGATE", transition: null, preserveScroll: false }],
    },
  ];
  try {
    if (node.setReactionsAsync) await node.setReactionsAsync(reactions);
    else node.reactions = reactions;
  } catch (e) {
    console.log("Не удалось создать связь прототипа: " + e);
  }
}

function label(str, x, y) {
  const t = text(str, { size: 24, weight: "Bold", color: COL.muted });
  figma.currentPage.appendChild(t);
  t.x = x;
  t.y = y - 56;
}

// ---------- Запуск ----------
async function main() {
  const styles = ["Regular", "Medium", "Semi Bold", "Bold"];
  for (let i = 0; i < styles.length; i++) {
    await figma.loadFontAsync({ family: "Inter", style: styles[i] });
  }

  const GAP = 120;
  const TW = 1024, TH = 768, PW = 390, PH = 844;
  const yT = 0;
  const yTM = TH + GAP;
  const yP = 2 * (TH + GAP);
  const yPM = yP + PH + GAP;

  // Планшет
  const tLogin = buildLogin("T1. Авторизация (планшет)", TW, TH, 420, 32);
  const tDoc = tabletDoctor();
  const tNur = tabletNurse();
  const tAdm = tabletAdmin();
  const tablets = [tLogin.node, tDoc.node, tNur.node, tAdm.node];
  tablets.forEach(function (n, i) {
    figma.currentPage.appendChild(n);
    n.x = i * (TW + GAP);
    n.y = yT;
  });
  const tModals = buildModals(tAdm.node, yTM, TW + GAP, false);

  // Телефон
  const pLogin = buildLogin("P1. Авторизация (телефон)", PW, PH, 358, 24);
  const pDoc = phoneDoctor();
  const pNur = phoneNurse();
  const pAdm = phoneAdmin();
  const phones = [pLogin.node, pDoc.node, pNur.node, pAdm.node];
  phones.forEach(function (n, i) {
    figma.currentPage.appendChild(n);
    n.x = i * (PW + GAP);
    n.y = yP;
  });
  const pModals = buildModals(pAdm.node, yPM, PW + GAP, true);

  tModals.concat(pModals).forEach(function (m) {
    figma.currentPage.appendChild(m);
  });

  label("ПЛАНШЕТ · 1024×768", 0, yT);
  label("ПЛАНШЕТ · модальные окна", 0, yTM);
  label("ТЕЛЕФОН · 390×844", 0, yP);
  label("ТЕЛЕФОН · нижние шторки", 0, yPM);

  // Кликабельный прототип
  await link(tLogin.loginBtn, tDoc.node);
  await link(tDoc.back, tLogin.node);
  await link(tNur.back, tLogin.node);
  await link(tAdm.back, tLogin.node);
  await link(pLogin.loginBtn, pDoc.node);
  await link(pDoc.back, pLogin.node);
  await link(pNur.back, pLogin.node);
  await link(pAdm.back, pLogin.node);

  const all = tablets.concat(tModals, phones, pModals);
  figma.currentPage.selection = all;
  figma.viewport.scrollAndZoomIntoView(all);
  figma.closePlugin("Готово: создано " + all.length + " фреймов (планшет + телефон)");
}

main().catch(function (e) {
  figma.closePlugin("Ошибка: " + e);
});
