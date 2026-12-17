"""Общие функции E2E. Перед запуском: CHAT_BOTS=0 node dev/mock-server.js  и  python3 -m http.server 5173."""
import re, os, json, tempfile, urllib.request
from playwright.sync_api import sync_playwright
FRONT, API = 'http://localhost:5173/', 'http://localhost:8080/api/v1'
ACC = {'doctor': ('doctor@example.org', 'DoctorPassw0rd!!'), 'nurse': ('stat@example.org', 'StatPassw0rd!!!'), 'admin': ('admin@example.org', 'ReplaceWithLongRandomPassword123!')}
SHOTS = (os.environ.get('SHOTS') or tempfile.mkdtemp()).rstrip('/') + '/'; os.makedirs(SHOTS, exist_ok=True)

class T:
    def __init__(s): s.ok, s.fail, s.errors = 0, [], []
    def check(s, name, cond, extra=''):
        if cond: s.ok += 1; print(f'  ok   {name}')
        else: s.fail.append(name); print(f'  FAIL {name} {extra}')
    def done(s):
        s.check('JS-ошибок нет', not s.errors, str(s.errors[:3])); print(f'\nИТОГО: {s.ok} ok, {len(s.fail)} fail'); return 1 if s.fail else 0

def api(method, path, token=None, body=None):
    r = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    r.add_header('Content-Type', 'application/json')
    if token: r.add_header('Authorization', 'Bearer ' + token)
    try:
        x = urllib.request.urlopen(r); return x.status, json.loads(x.read() or b'null')
    except urllib.error.HTTPError as e:
        try: return e.code, json.loads(e.read() or b'null')
        except Exception: return e.code, None

def token(role): return api('POST', '/auth/login', body={'email': ACC[role][0], 'password': ACC[role][1]})[1]['accessToken']

def page(ctx, t=None):
    p = ctx.new_page(); p.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    if t: p.on('pageerror', lambda e: t.errors.append(str(e)))
    return p

def login(p, role, lang=None):
    p.goto(FRONT + '#login'); p.wait_for_selector('#lg-email')
    p.fill('#lg-email', ACC[role][0]); p.fill('#lg-pass', ACC[role][1]); p.click('button[type=submit]'); p.wait_for_selector('.tabs')
    if lang: p.evaluate(f"I18n.set('{lang}',{{force:true}})"); p.wait_for_timeout(400)

def goto(p, route, wait='main'):
    p.evaluate(f"location.hash='#{route}'"); p.wait_for_timeout(500)
    if wait: p.wait_for_selector(wait)

def ctx(b, w=1280, h=800, **kw): return b.new_context(viewport={'width': w, 'height': h}, locale='ru-RU', timezone_id='Europe/Minsk', **kw)
