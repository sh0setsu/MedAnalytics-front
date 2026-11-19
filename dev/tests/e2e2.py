import json, re, sys, urllib.request, datetime
from playwright.sync_api import sync_playwright, expect

FRONT = 'http://localhost:5173/'
API = 'http://localhost:8080/api/v1'
import os, tempfile; SHOTS = tempfile.mkdtemp() + '/'
fails, passes = [], 0

def check(name, cond, extra=''):
    global passes
    if cond: passes += 1; print(f'  ok   {name}')
    else: fails.append(name); print(f'  FAIL {name} {extra}')

def api(method, path, token=None, body=None):
    req = urllib.request.Request(API + path, method=method, data=json.dumps(body).encode() if body is not None else None)
    req.add_header('Content-Type', 'application/json')
    if token: req.add_header('Authorization', 'Bearer ' + token)
    try:
        with urllib.request.urlopen(req) as r:
            t = r.read(); return r.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'null')

def login_api(email, pw): return api('POST', '/auth/login', body={'email': email, 'password': pw})[1]['accessToken']

errors = []
def new_page(ctx):
    p = ctx.new_page()
    p.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    p.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
    p.on('console', lambda m: errors.append('CONSOLE ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text else None)
    return p

def ui_login(p, email, pw):
    p.goto(FRONT); p.wait_for_selector('#lg-email')
    p.fill('#lg-email', email); p.fill('#lg-pass', pw); p.click('button[type=submit]')

def wait_main(p, route=None):
    p.wait_for_selector('main', timeout=8000)
    if route: p.wait_for_function(f"ui.route==='{route}'", timeout=8000)
    p.wait_for_function("!ui.loading && !ui.pending && !document.body.classList.contains('busy') && !document.querySelector('.spin') && !document.querySelector('.md')", timeout=8000)


def pick(p, sel, text):
    r = p.locator(sel, has_text=text).first
    if 'sel' not in (r.get_attribute('class') or '').split(): r.click()

today = datetime.date.today().isoformat()
Y = int(today[:4])
with sync_playwright() as pw:
    br = pw.chromium.launch()
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True, locale='ru-RU')
    p = new_page(ctx)

    print('\n[МЕДСЕСТРА: отчёт]')
    ui_login(p, 'stat@example.org', 'StatPassw0rd!!!'); wait_main(p, 'nurse')
    stok = login_api('stat@example.org', 'StatPassw0rd!!!')
    rep = api('GET', f'/reports/ward?year={Y}', stok)[1]
    check('роль STATISTICIAN → экран медсестры', p.evaluate('location.hash') == '#nurse')
    st = p.inner_text('.stats')
    check('всего исследований за год = API', str(rep['totalStudies']) in st, st)
    check('хирургия/терапия = API', str(rep['surgeryStudies']) in st and str(rep['therapyStudies']) in st)
    check('проценты как у сервера (2 знака)', str(rep['surgeryPercent']).replace('.', ',') in p.inner_text('table') or f"{rep['surgeryPercent']:.2f}".replace('.', ',') in p.inner_text('table'))
    p.screenshot(path=SHOTS + '06-nurse-report.png')
    q = max(1, (int(today[5:7]) - 1) // 3 + 1)
    p.select_option('select[data-act=rper]', str(q)); wait_main(p)
    rq = api('GET', f'/reports/ward?year={Y}&quarter={q}', stok)[1]
    check(f'квартал {q}: всего = API', str(rq['totalStudies']) in p.inner_text('.stats'))
    check('период в подписи', rq['from'][8:10] in p.inner_text('.row .mu:last-child'))
    p.select_option('select[data-act=ryear]', str(Y - 1)); wait_main(p)
    check('пустой период → понятная подпись', 'не вводилась' in p.inner_text('main') or 'ВСЕГО' in p.inner_text('main'))
    p.select_option('select[data-act=ryear]', str(Y)); wait_main(p)
    p.click('button[data-act=exp]'); p.select_option('#f-fmt', 'XLSX')
    with p.expect_download() as d: p.click('.md button[data-act=dl]')
    check('экспорт отчёта XLSX', d.value.suggested_filename == f'ward-{Y}-q{q}.xlsx', d.value.suggested_filename)
    p.wait_for_selector('.toast')

    print('\n[МЕДСЕСТРА: статистика отделений]')
    p.click('nav.tabs a[href="#nurse-ward"]'); wait_main(p, 'nurse-ward')
    first = p.locator('tbody tr[data-act=sel]').count()
    check('список записей загружен', first > 0, str(first))
    check('есть строка «Итого»', p.locator('tr.tot').count() == 1)
    p.screenshot(path=SHOTS + '07-nurse-ward.png')
    check('«Изменить» неактивна без выбора', p.locator('button[data-act=wedit]').is_disabled())
    # валидация формы
    p.click('button[data-act=wadd]'); p.wait_for_selector('.md')
    p.click('.md button[type=submit]')
    errs = p.locator('.md .err').all_inner_texts()
    check('пустая форма: ошибки по полям', len(errs) >= 3, str(errs))
    p.fill('#f-department', 'Неврология'); p.fill('#f-surgeryStudies', '4'); p.fill('#f-therapyStudies', '7')
    p.fill('#f-date', (datetime.date.today() + datetime.timedelta(days=2)).isoformat()); p.click('.md button[type=submit]')
    check('будущая дата отклонена', 'будущую дату' in p.inner_text('.md'))
    # дубль (дата+отделение уже есть)
    existing = p.evaluate("D.ward[0]")
    p.fill('#f-date', existing['date']); p.fill('#f-department', existing['department']); p.click('.md button[type=submit]')
    check('дубль даты+отделения отклонён', 'уже есть' in p.inner_text('.md'))
    p.fill('#f-date', today); p.fill('#f-department', 'Неврология'); p.click('.md button[type=submit]')
    p.wait_for_selector('.toast'); wait_main(p)
    check('запись добавлена и видна в списке', 'Неврология' in p.inner_text('tbody'))
    # правка
    p.locator('tbody tr', has_text='Неврология').first.click()
    check('строка выбрана → «Изменить» доступна', p.locator('button[data-act=wedit]').is_enabled())
    p.click('button[data-act=wedit]'); p.wait_for_selector('.md')
    check('форма правки предзаполнена', p.input_value('#f-department') == 'Неврология' and p.input_value('#f-surgeryStudies') == '4')
    # конфликт версий: параллельно меняем запись через API
    wid = p.evaluate("ui.modal.id"); ver = p.evaluate("ui.modal.version")
    s, _ = api('PUT', f'/ward-statistics/{wid}', stok, {'date': today, 'department': 'Неврология', 'surgeryStudies': 9, 'therapyStudies': 9, 'version': ver})
    check('(API) параллельная правка прошла', s == 200)
    p.fill('#f-surgeryStudies', '5'); p.click('.md button[type=submit]')
    p.wait_for_function("document.querySelector('.md .alert')")
    check('409 по версии показан в форме', 'уже изменен' in p.inner_text('.md .alert'), p.inner_text('.md'))
    check('сообщение просит перепроверить значения', 'сохраните ещё раз' in p.inner_text('.md .alert'))
    p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('повторное сохранение без закрытия формы проходит (версия обновлена)', p.locator('tbody tr', has_text='Неврология').first.inner_text().count('5') >= 1)
    p.click('button[data-act=wedit]')
    p.wait_for_selector('.md'); p.click('.md button[data-act=close]'); wait_main(p)
    check('строка осталась выбранной после обновления', p.locator('button[data-act=wedit]').is_enabled()); p.click('button[data-act=wedit]')
    p.click('.md button[data-act=close]'); wait_main(p)
    check('правка сохранена', '5' in p.locator('tbody tr', has_text='Неврология').first.inner_text())
    # диапазон
    p.fill('#wf', f'{Y-2}-01-01'); p.dispatch_event('#wf', 'change'); wait_main(p)
    check('слишком длинный период → сообщение без запроса', 'не должен превышать' in p.inner_text('main'))
    check('врач-маршруты недоступны медсестре', (p.evaluate("location.hash='#doctor'") or True) and p.wait_for_function("location.hash==='#nurse'") is not None)

    print('\n[ВЫХОД]')
    p.click('button[data-act=logout]'); p.wait_for_selector('#lg-email')
    check('выход → экран входа', p.evaluate('location.hash') == '#login')
    check('токен отозван на сервере', api('GET', '/auth/me', stok)[0] == 401)

    print('\n[АДМИН: справочник]')
    ui_login(p, 'admin@example.org', 'ReplaceWithLongRandomPassword123!'); wait_main(p, 'admin')
    check('админ → справочник', p.evaluate('location.hash') == '#admin')
    check('8 услуг, включая отключённую', p.locator('tbody#tb tr[data-act=sel]').count() == 8)
    check('бейдж «Отключена» виден', 'Отключена' in p.inner_text('#tb'))
    p.screenshot(path=SHOTS + '08-admin-catalog.png')
    p.fill('#srch', 'эхо'); check('поиск по названию', p.locator('#tb tr[data-act=sel]').count() == 3)
    p.fill('#srch', 'usd-'); check('поиск по коду', p.locator('#tb tr[data-act=sel]').count() == 2)
    p.fill('#srch', ''); p.select_option('select[data-act=catf]', 'off'); check('фильтр «отключённые»', p.locator('#tb tr[data-act=sel]').count() == 1)
    p.select_option('select[data-act=catf]', '')
    p.click('button[data-act=add]'); p.wait_for_selector('.md')
    p.fill('#f-code', 'bad code!'); p.fill('#f-name', 'Тест'); p.fill('#f-units', '0'); p.click('.md button[type=submit]')
    e = p.locator('.md .err').all_inner_texts()
    check('клиентская валидация кода и коэффициента', any('Код' in x for x in e) and any('больше 0' in x for x in e), str(e))
    p.fill('#f-code', 'eeg'); p.fill('#f-name', 'Новое ЭЭГ'); p.fill('#f-units', '5,5'); p.click('.md button[type=submit]')
    p.wait_for_function("document.querySelector('.md .alert')")
    check('серверный 409 «код уже существует»', 'Код услуги уже существует' in p.inner_text('.md .alert'))
    p.fill('#f-code', 'HOLTER-24'); p.fill('#f-units', '8,25'); p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('услуга добавлена (код в верхнем регистре, 8,25)', 'HOLTER-24' in p.inner_text('#tb') and '8,25' in p.inner_text('#tb'))
    pick(p, '#tb tr', 'HOLTER-24'); p.click('button[data-act=edit]'); p.wait_for_selector('.md')
    p.fill('#f-units', '9'); p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('правка коэффициента (PUT с версией)', '9' in p.locator('#tb tr', has_text='HOLTER-24').inner_text())
    pick(p, '#tb tr', 'HOLTER-24'); p.click('button[data-act=tog]'); p.wait_for_selector('.md')
    check('отключение требует подтверждения', 'Отключить услугу' in p.inner_text('.md'))
    p.click('.md button[data-act=cok]'); wait_main(p)
    check('услуга отключена', 'Отключена' in p.locator('#tb tr', has_text='HOLTER-24').inner_text())
    pick(p, '#tb tr', 'HOLTER-24'); p.click('button[data-act=tog]'); wait_main(p)
    check('услуга снова включена без подтверждения', 'Активна' in p.locator('#tb tr', has_text='HOLTER-24').inner_text())

    print('\n[АДМИН: сотрудники]')
    p.click('nav.tabs a[href="#admin-users"]'); wait_main(p, 'admin-users')
    check('3 сотрудника', p.locator('tbody tr').count() == 3)
    me = p.locator('tbody tr', has_text='вы')
    check('свои роль и отключение заблокированы', me.locator('select').is_disabled() and me.locator('button[data-act=uon]').is_disabled())
    p.click('button[data-act=uadd]'); p.wait_for_selector('.md')
    p.fill('#f-fullName', 'Петров П.П.'); p.fill('#f-email', 'petrov@example.org'); p.fill('#f-password', 'short'); p.click('.md button[type=submit]')
    check('слабый пароль отклонён', 'От 12 до 72' in p.inner_text('.md'))
    p.fill('#f-password', 'парольРусский123'); p.click('.md button[type=submit]')
    check('не-ASCII пароль отклонён', 'ASCII' in p.inner_text('.md'))
    p.click('.md button[data-act=gen]'); pwd = p.input_value('#f-password'); check('генератор: 16 символов', len(pwd) == 16)
    p.select_option('#f-role', 'STATISTICIAN'); p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('сотрудник создан', 'Петров' in p.inner_text('tbody'))
    check('новый сотрудник может войти (API)', api('POST', '/auth/login', None, {'email': 'petrov@example.org', 'password': pwd})[0] == 200)
    p.click('button[data-act=uadd]'); p.fill('#f-fullName', 'Дубль'); p.fill('#f-email', 'PETROV@example.org'); p.click('.md button[data-act=gen]'); p.click('.md button[type=submit]')
    p.wait_for_function("document.querySelector('.md .alert')")
    check('дубль email → 409 в форме', 'Email уже используется' in p.inner_text('.md .alert'))
    p.click('.md button[data-act=close]')
    row = p.locator('tbody tr', has_text='Петров')
    row.locator('select').select_option('DOCTOR'); p.wait_for_selector('.toast'); wait_main(p)
    check('смена роли через select', p.locator('tbody tr', has_text='Петров').locator('select').input_value() == 'DOCTOR')
    p.locator('tbody tr', has_text='Петров').locator('button[data-act=upwd]').click(); p.wait_for_selector('.md')
    p.fill('#f-password', 'NewPassword-12345'); p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('пароль сменён (старый не работает)', api('POST', '/auth/login', None, {'email': 'petrov@example.org', 'password': pwd})[0] == 401 and api('POST', '/auth/login', None, {'email': 'petrov@example.org', 'password': 'NewPassword-12345'})[0] == 200)
    p.locator('tbody tr', has_text='Петров').locator('button[data-act=uedit]').click(); p.wait_for_selector('.md')
    p.fill('#f-fullName', 'Петров Пётр'); p.click('.md button[type=submit]'); p.wait_for_selector('.toast'); wait_main(p)
    check('правка ФИО', 'Петров Пётр' in p.inner_text('tbody'))
    p.locator('tbody tr', has_text='Петров').locator('button[data-act=uon]').click(); p.wait_for_selector('.md'); p.click('.md button[data-act=cok]'); wait_main(p)
    check('сотрудник отключён', 'Отключён' in p.locator('tbody tr', has_text='Петров').inner_text())
    check('отключённый не может войти (API)', api('POST', '/auth/login', None, {'email': 'petrov@example.org', 'password': 'NewPassword-12345'})[0] == 401)
    p.screenshot(path=SHOTS + '09-admin-users.png')

    print('\n[АДМИН: отчёт и аудит]')
    p.click('nav.tabs a[href="#admin-stats"]'); wait_main(p, 'admin-stats')
    check('админ видит отчёт', 'ВСЕГО' in p.inner_text('main'))
    for _ in range(25): login_api('doctor@example.org', 'DoctorPassw0rd!!')
    p.click('nav.tabs a[href="#admin-log"]'); wait_main(p, 'admin-log')
    first = p.locator('tbody tr').first.inner_text(); page1 = p.inner_text('tbody')
    check('аудит: пейджер', p.locator('.pager').count() == 1)
    p.click('button[data-act=anext]'); wait_main(p)
    check('пейджер: «Страница 2 из N», кнопка «Назад» активна', 'Страница 2 из' in p.inner_text('.pager') and p.locator('button[data-act=aprev]').is_enabled())
    log = page1 + p.inner_text('tbody')
    check('аудит: действия по-русски', 'Вход в систему' in log and 'Создан сотрудник' in log and 'Изменена услуга справочника' in log)
    check('аудит: имена вместо id', 'Администратор' in log and 'Хотько' in log and 'Иванова' in log)
    check('аудит: нет сырых кодов действий', not re.search(r'[A-Z]+_[A-Z]+', log))
    p.click('button[data-act=aprev]'); wait_main(p)
    p.screenshot(path=SHOTS + '10-admin-log.png')
    p.evaluate("location.hash='#doctor'"); p.wait_for_function("location.hash==='#admin'")
    check('чужие маршруты редиректят на свой экран', True)

    ctx.close(); br.close()

print(f'\nИТОГО: {passes} ok, {len(fails)} fail')
for f in fails: print('  -', f)
if errors: print('\nОшибки консоли/страницы:'); [print('  ', e) for e in errors[:10]]
sys.exit(1 if fails or errors else 0)
