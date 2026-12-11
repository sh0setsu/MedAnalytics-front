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

today = datetime.date.today().isoformat()

with sync_playwright() as pw:
    br = pw.chromium.launch()
    ctx = br.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True, locale='ru-RU')
    p = new_page(ctx)

    print('\n[ЛОГИН]')
    ui_login(p, 'doctor@example.org', 'wrong-password-123')
    p.wait_for_selector('.alert')
    check('неверный пароль → сообщение', 'Неверный email или пароль' in p.inner_text('.alert'))
    check('остаёмся на экране входа', p.locator('#lg-email').count() == 1)
    p.fill('#lg-email', ''); p.fill('#lg-pass', ''); p.click('button[type=submit]')
    check('пустые поля → ошибки у полей', 'Введите email' in p.inner_text('#lg-email-e') and 'Введите пароль' in p.inner_text('#lg-pass-e'))
    check('поле помечено aria-invalid', p.get_attribute('#lg-email', 'aria-invalid') == 'true')
    p.fill('#lg-email', 'не-почта'); p.fill('#lg-pass', 'x'); p.click('button[type=submit]')
    check('неверный формат email → подсказка с примером', 'name@clinic.by' in p.inner_text('#lg-email-e'))
    p.screenshot(path=SHOTS + '01-login.png')
    p.fill('#lg-email', 'Doctor@Example.org'); p.fill('#lg-pass', 'DoctorPassw0rd!!'); p.click('button[type=submit]')
    wait_main(p)
    check('врач попал в журнал (hash)', p.evaluate('location.hash') == '#doctor')
    check('в шапке имя пользователя', 'Хотько' in p.inner_text('.bar .who'))

    print('\n[ВРАЧ: журнал]')
    check('смена не открыта', 'Смена не открыта' in p.inner_text('main'))
    check('кнопка «Открыть смену»', p.locator('button[data-act=open]').count() == 1)
    p.screenshot(path=SHOTS + '02-doctor-noshift.png')
    p.click('button[data-act=open]'); wait_main(p)
    check('смена открыта', 'Смена открыта' in p.inner_text('main'))
    rows = p.locator('input.q'); n = rows.count()
    check('7 активных услуг (8-я отключена и скрыта)', n == 7, f'got {n}')
    check('кнопка «Сохранить» неактивна без правок', p.locator('#save').is_disabled())
    # вносим данные: первая услуга ЭКГ(1.2) ×3, ЭХО КГ(6.6) ×2
    q = {i: p.locator('input.q').nth(i) for i in range(n)}
    names = [p.locator('tbody tr').nth(i).locator('td.n b').inner_text() for i in range(n)]
    print('   услуги:', names)
    # по коду отсортировано: ECG-PROBE, ECHO, ECHO-ICU, ECHO-JOINT, EEG, USD-BCA, VEM
    q[0].fill('3'); q[1].fill('2')
    check('итого шт. пересчитано на лету', p.inner_text('#tq') == '5')
    check('итого У.Е. = 3*1,2 + 2*6,6 = 16,8', p.inner_text('#tu') == '16,8', p.inner_text('#tu'))
    check('индикатор «несохранённые»', 'несохранённые' in p.inner_text('#st'))
    check('кнопка «Сохранить» активна', p.locator('#save').is_enabled())
    p.screenshot(path=SHOTS + '03-doctor-editing.png')
    p.click('#save'); p.wait_for_selector('.toast'); wait_main(p)
    check('тост «сохранён»', 'сохранён' in p.inner_text('.toast'))
    check('индикатор «все сохранены»', 'Все изменения сохранены' in p.inner_text('#st'))
    check('значения остались после перезагрузки данных', p.locator('input.q').nth(0).input_value() == '3' and p.locator('input.q').nth(1).input_value() == '2')

    # перезагрузка страницы — сессия живёт в sessionStorage
    p.reload(); wait_main(p)
    check('после F5 остаёмся в системе', p.locator('input.q').count() == 7 and p.locator('input.q').nth(0).input_value() == '3')

    # изменение количества (PUT) и удаление (qty→0, DELETE)
    p.locator('input.q').nth(0).fill('5'); p.locator('input.q').nth(1).fill('0'); p.click('#save'); wait_main(p)
    check('PUT: 3→5 сохранилось', p.locator('input.q').nth(0).input_value() == '5')
    check('DELETE: 2→0 сохранилось', p.locator('input.q').nth(1).input_value() == '0')
    check('итого = 5*1,2 = 6', p.inner_text('#tu') == '6', p.inner_text('#tu'))

    # навигация с несохранёнными изменениями → подтверждение
    p.locator('input.q').nth(2).fill('4')
    p.click('nav.tabs a[href="#doctor-month"]')
    p.wait_for_selector('.md')
    check('предупреждение о несохранённых', 'Несохранённые изменения' in p.inner_text('.md'))
    p.click('.md button[data-act=close]')
    check('«Отмена» — остаёмся на журнале', p.evaluate('location.hash') == '#doctor' and p.locator('input.q').nth(2).input_value() == '4')
    p.click('nav.tabs a[href="#doctor-month"]'); p.click('.md button[data-act=cok]'); wait_main(p,'doctor-month')
    check('«Продолжить» — уходим на итоги месяца', p.evaluate('location.hash') == '#doctor-month')

    print('\n[ВРАЧ: итоги месяца]')
    txt = p.inner_text('main')
    check('таблицы «По дням» и «По исследованиям»', 'По дням' in txt and 'По исследованиям' in txt)
    check('сегодняшний день попал в итоги', today[8:10] + '.' + today[5:7] + '.' + today[:4] in txt)
    p.screenshot(path=SHOTS + '04-doctor-month.png', full_page=True)
    # предыдущий месяц
    p.select_option('select[data-act=month]', str((int(today[5:7]) - 2) % 12)); wait_main(p)
    check('смена месяца подгружает данные', p.locator('main table').count() >= 1)
    p.select_option('select[data-act=month]', str(int(today[5:7]) - 1)); wait_main(p)
    # клик по дню → журнал этого дня
    p.locator('tr[data-act=goday]').first.click(); wait_main(p,'doctor')
    check('клик по дню открывает журнал', p.evaluate('location.hash') == '#doctor')

    print('\n[ВРАЧ: прошлые дни и закрытие]')
    chips = p.locator('.chip'); total = chips.count()
    check('чипы дней = дней в месяце', total in (28, 29, 30, 31))
    td = int(today[8:10])
    if td < total: check('будущие дни недоступны', chips.nth(td).is_disabled())
    # найти прошлый день с данными (.has)
    past = p.locator('.chip.has:not([aria-pressed=true])').first
    past.click(); wait_main(p)
    check('прошлый день — только просмотр (нет полей ввода)', p.locator('input.q').count() == 0 and 'Только просмотр' in p.inner_text('.foot'))
    check('в прошлом дне есть записи', p.locator('tbody tr').count() >= 2)
    p.screenshot(path=SHOTS + '05-doctor-past.png')
    p.click('button[data-act=today]'); wait_main(p)
    p.click('button[data-act=close-shift]'); p.wait_for_selector('.md'); p.click('.md button[data-act=cok]'); wait_main(p)
    check('смена закрыта', 'Смена закрыта' in p.inner_text('main') and p.locator('input.q').count() == 0)
    check('кнопки сохранения/закрытия исчезли', p.locator('#save').count() == 0 and p.locator('button[data-act=close-shift]').count() == 0)

    print('\n[ВРАЧ: экспорт]')
    p.click('button[data-act=exp]'); p.wait_for_selector('.md')
    with p.expect_download() as d: p.click('.md button[data-act=dl]')
    dl = d.value
    check('скачан PDF с именем из Content-Disposition', dl.suggested_filename == f'daily-{today}.pdf', dl.suggested_filename)
    p.wait_for_selector('.toast')
    p.click('button[data-act=exp]'); p.select_option('#f-fmt', 'XLSX')
    with p.expect_download() as d: p.click('.md button[data-act=dl]')
    check('скачан XLSX', d.value.suggested_filename == f'daily-{today}.xlsx', d.value.suggested_filename)

    print('\n[КОНФЛИКТ ВЕРСИЙ / СЕССИЯ]')
    # тот же врач в другой «вкладке»: открыть смену уже нельзя — 409; проверим 409 на записи через API
    tok = p.evaluate("JSON.parse(sessionStorage.getItem('medcomplex.session')).token")
    # завершаем сессию «с другого устройства»
    api('POST', '/auth/logout', tok)
    p.locator('.chip.has').first.click()
    p.wait_for_selector('#lg-email', timeout=8000)
    check('отозванный токен → возврат на вход с пояснением', 'Сессия истекла' in p.inner_text('.alert'))
    check('sessionStorage очищен', p.evaluate("sessionStorage.getItem('medcomplex.session')") is None)

    open(SHOTS + '_state.json', 'w').write(json.dumps({'ok': True}))
    ctx.close(); br.close()

print(f'\nИТОГО: {passes} ok, {len(fails)} fail'); 
for f in fails: print('  -', f)
if errors: print('\nОшибки консоли/страницы:'); [print('  ', e) for e in errors[:10]]
sys.exit(1 if fails or errors else 0)
