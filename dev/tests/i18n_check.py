"""Проверка полноты переводов (7/2). Обходит экраны всех ролей на русском, собирает видимый интерфейсный текст
(данные пользователей — имена, названия шаблонов, сообщения — исключаются: они пришли с сервера),
затем проверяет, что у каждой строки есть перевод в be и en.  Запуск: python3 dev/tests/i18n_check.py"""
import sys, os, re, json
sys.path.insert(0, os.path.dirname(__file__))
from common import *
CYR = re.compile(r'[А-Яа-яЁё]'); found = {}; data_blob = []
JS = """() => { const out=[]; const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
 for(let n;(n=w.nextNode());){const p=n.parentElement; if(!p||/^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(p.tagName)||p.closest('[data-notr]'))continue; const t=n.nodeValue.trim(); if(t) out.push(t)}
 document.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach(e=>{ if(e.closest('[data-notr]'))return; ['placeholder','aria-label','title','alt'].forEach(a=>{const v=e.getAttribute(a); if(v)out.push(v)})});
 document.querySelectorAll('select option').forEach(o=>{ if(!o.closest('[data-notr]')) out.push(o.textContent.trim())});
 return out }"""
def grab(p, where):
    for s in p.evaluate(JS):
        if CYR.search(s): found.setdefault(s, where)
with sync_playwright() as pw:
    b = pw.chromium.launch(); c = ctx(b); p = page(c)
    p.on('response', lambda r: data_blob.append(r.text()) if 'json' in (r.headers.get('content-type') or '') else None)
    w = lambda ms=600: p.wait_for_timeout(ms)
    def go(h): p.evaluate(f"location.hash='#{h}'"); w()
    def modals(where):
        for txt in ['Нов', 'Добав', 'Создать', 'Измен', 'Сменить пароль', 'Отключить', 'В архив']:
            sel = f'main button:has-text("{txt}"), main .btn:has-text("{txt}")'
            for i in range(min(3, p.locator(sel).count())):
                try:
                    p.locator(sel).nth(i).click(timeout=1500); w(300); grab(p, where + '/modal')
                    sb = p.locator('.md button[type=submit]')
                    if sb.count(): sb.first.click(); w(400); grab(p, where + '/modal-errors')
                    p.keyboard.press('Escape'); w(200)
                    if p.locator('.ov').count(): p.locator('.ov .btn.sec').first.click(timeout=800); w(200)
                except Exception: p.keyboard.press('Escape')
    p.goto(FRONT + '#login'); w(800); grab(p, 'login'); p.click('button[type=submit]'); w(300); grab(p, 'login-errors')
    p.fill('#lg-email', 'x@y.by'); p.fill('#lg-pass', 'wrongwrongwrong'); p.click('button[type=submit]'); w(800); grab(p, 'login-401')
    go('register'); grab(p, 'register'); p.click('button[type=submit]'); w(300); grab(p, 'register-errors')
    go('verify-email'); grab(p, 'verify-empty'); go('verify-email?token=bad'); w(800); grab(p, 'verify-bad')
    for role, routes in [('doctor', ['doctor', 'doctor-stats', 'doctor-chat', 'profile', 'search?q=ан', 'search?q=zzzzzz']), ('nurse', ['nurse', 'nurse-patients', 'nurse-stats', 'nurse-chat']), ('admin', ['admin', 'admin-lab', 'admin-items', 'admin-stats', 'admin-log', 'admin-chat'])]:
        p.goto(FRONT + '#login'); w(500)
        if p.locator('[data-act=logout]').count(): p.click('[data-act=logout]'); w(500)
        login(p, role, 'ru'); w(500); grab(p, role + '/home')
        for r in routes: go(r); grab(p, role + '/' + r); modals(role + '/' + r)
        go('search?q=a'); w(400); grab(p, 'search-short'); p.click('[data-act=logout]'); w(400)
    blob = '\n'.join(data_blob)
    strings = [s for s in found if s not in blob and s not in ('RU · Русский', 'BE · Беларуская', 'EN · English', 'Русский', 'Беларуская', 'English')]
    res = {}
    for lang in ('be', 'en'):
        p.evaluate(f"I18n.set('{lang}', {{silent: true, force: true}})")
        res[lang] = p.evaluate("""(ss) => { const L = I18n.lang; return ss.filter(s => I18n.t(s) === s && !Object.prototype.hasOwnProperty.call(I18N_DICT[L], s) && !I18N_RULES[L].some(r => r[0].test(s))); }""", strings)
    b.close()
print(f'Проверено строк интерфейса: {len(strings)}')
bad = 0
for lang, miss in res.items():
    print(f'[{lang}] без перевода: {len(miss)}'); bad += len(miss)
    for s in miss: print('   ', repr(s), '←', found[s])
sys.exit(1 if bad else 0)
