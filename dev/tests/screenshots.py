"""Скриншоты для отчётов 3/2, 3/3, 5/4. Нужны запущенные: CHAT_BOTS=1 node dev/mock-server.js и python3 -m http.server 5173.
   SHOTS=./screenshots python3 dev/tests/screenshots.py"""
import re, os, json, urllib.request
from playwright.sync_api import sync_playwright
FRONT, API = 'http://localhost:5173/', 'http://localhost:8080/api/v1'
OUT = (os.environ.get('SHOTS') or 'screenshots').rstrip('/') + '/'; os.makedirs(OUT, exist_ok=True)

def api(method, path, token=None, body=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    r.add_header('Content-Type', 'application/json')
    if token: r.add_header('Authorization', 'Bearer ' + token)
    try: return json.loads(urllib.request.urlopen(r).read() or b'null')
    except urllib.error.HTTPError: return None

def page(ctx):
    p = ctx.new_page(); p.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort()); return p
def login(p, e, pw):
    p.goto(FRONT + '#login'); p.fill('#lg-email', e); p.fill('#lg-pass', pw); p.click('button[type=submit]')

tok = api('POST', '/auth/login', body={'email': 'doctor@example.org', 'password': 'DoctorPassw0rd!!'})['accessToken']
api('POST', '/shifts', tok)   # открыть смену на сегодня (если ещё не открыта)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    for name, vp in [('desktop', {'width': 1280, 'height': 800}), ('phone', {'width': 390, 'height': 844})]:
        ctx = b.new_context(viewport=vp, locale='ru-RU', timezone_id='Europe/Minsk'); p = page(ctx)
        p.goto(FRONT + '#login'); p.wait_for_selector('#lg-email'); p.screenshot(path=f'{OUT}3-2_01-login_{name}.png')
        # --- 3/3: ошибки на входе
        p.click('button[type=submit]'); p.wait_for_selector('.err'); p.screenshot(path=f'{OUT}3-3_01-login-field-errors_{name}.png')
        p.fill('#lg-email', 'doctor@example.org'); p.fill('#lg-pass', 'wrong-password'); p.click('button[type=submit]'); p.wait_for_selector('.alert')
        p.screenshot(path=f'{OUT}3-3_02-login-wrong-password_{name}.png')
        # --- врач
        p.fill('#lg-email', 'doctor@example.org'); p.fill('#lg-pass', 'DoctorPassw0rd!!'); p.click('button[type=submit]'); p.wait_for_selector('input.q')
        p.fill('input.q >> nth=0', '5'); p.screenshot(path=f'{OUT}3-2_02-doctor-journal_{name}.png')
        p.fill('input.q >> nth=1', '-3'); p.screenshot(path=f'{OUT}3-3_03-journal-invalid-quantity_{name}.png')
        p.fill('input.q >> nth=1', '1'); p.fill('input.q >> nth=0', '4')
        if not p.is_disabled('#save'): p.click('#save'); p.wait_for_selector('.toast')
        # --- чат
        p.click('a[href="#doctor-chat"]'); p.wait_for_selector('#chat-log .msg'); p.fill('#chat-text', 'Коллеги, добрый день! Аппарат №2 свободен.'); p.keyboard.press('Enter')
        p.wait_for_selector('.msg.mine'); p.wait_for_timeout(300); p.screenshot(path=f'{OUT}5-4_01-chat_{name}.png')
        p.click('.chat-head [data-act=chat-search]'); p.fill('#chat-q', 'аппарат'); p.screenshot(path=f'{OUT}5-4_02-chat-search_{name}.png')
        p.click('[data-act=chat-clear]'); p.fill('#chat-text', ''); p.click('.send'); p.wait_for_selector('#chat-err:not([hidden])')
        p.screenshot(path=f'{OUT}5-4_03-chat-empty-error_{name}.png')
        # --- ошибка загрузки (нет связи)
        ctx.set_offline(True); p.click('a[href="#doctor"]'); p.wait_for_selector('.errpage'); p.screenshot(path=f'{OUT}3-3_04-error-page-offline_{name}.png'); ctx.set_offline(False)
        p.click('[data-act=logout]') if p.locator('[data-act=logout]').count() else None
        # --- администратор: справочник и ошибка формы
        login(p, 'admin@example.org', 'ReplaceWithLongRandomPassword123!'); p.wait_for_selector('[data-act=add]'); p.screenshot(path=f'{OUT}3-2_03-admin-catalog_{name}.png')
        p.click('[data-act=add]'); p.wait_for_selector('.md'); p.click('.md button[type=submit], .md [data-act=ok]'); p.wait_for_selector('.md .err')
        p.screenshot(path=f'{OUT}3-3_05-form-validation_{name}.png')
        ctx.close()
    b.close()
print('saved to', OUT, sorted(os.listdir(OUT)))
