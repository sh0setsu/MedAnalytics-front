"""E2E чата (групповая рассылка). Запуск: CHAT_BOTS=0 node dev/mock-server.js  и  python3 -m http.server 5173
   затем  python3 dev/tests/e2e_chat.py  (нужны playwright + chromium). Скриншоты — в каталог SHOTS."""
import re, sys, os, tempfile
from playwright.sync_api import sync_playwright

FRONT = 'http://localhost:5173/'
SHOTS = (os.environ.get('SHOTS') or tempfile.mkdtemp()).rstrip('/') + '/'
os.makedirs(SHOTS, exist_ok=True)
fails, passes, errors = [], 0, []

def check(name, cond, extra=''):
    global passes
    if cond: passes += 1; print(f'  ok   {name}')
    else: fails.append(name); print(f'  FAIL {name} {extra}')

def page(ctx):
    p = ctx.new_page()
    p.route(re.compile(r'fonts\.(googleapis|gstatic)\.com'), lambda r: r.abort())
    p.on('pageerror', lambda e: errors.append(str(e)))
    return p

def login(p, email, pw):
    p.goto(FRONT + '#login'); p.fill('#lg-email', email); p.fill('#lg-pass', pw); p.click('button[type=submit]')

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={'width': 1280, 'height': 800}, locale='ru-RU', timezone_id='Europe/Minsk')
    p = page(ctx)
    login(p, 'doctor@example.org', 'DoctorPassw0rd!!')
    p.wait_for_selector('.tabs'); p.click('a[href="#doctor-chat"]'); p.wait_for_selector('#chat-log .msg')
    print('\n[ИСТОРИЯ И УЧАСТНИКИ]')
    check('история загружена', p.locator('#chat-log .msg').count() >= 6)
    check('есть разделитель дня', p.locator('.day-sep').count() >= 1)
    check('участники: онлайн и офлайн', p.locator('.chat-user').count() >= 5 and p.locator('.chat-user.off').count() >= 1)
    check('статус «Подключено»', 'Подключено' in p.inner_text('#chat-conn'))
    p.screenshot(path=SHOTS + 'chat-desktop.png')

    print('\n[ОТПРАВКА]')
    p.fill('#chat-text', 'Тестовое сообщение для всех\nвторая строка'); p.keyboard.press('Enter')
    p.wait_for_selector('.msg.mine .txt')
    check('своё сообщение справа', 'Тестовое сообщение' in p.inner_text('.msg.mine .txt'))
    check('многострочность сохранена', 'вторая строка' in p.inner_text('.msg.mine .txt'))
    check('поле очищено', p.input_value('#chat-text') == '')
    p.fill('#chat-text', 'a'); p.keyboard.press('Shift+Enter'); p.keyboard.type('b')
    check('Shift+Enter — перенос строки', p.input_value('#chat-text') == 'a\nb')
    p.fill('#chat-text', '')

    print('\n[ОШИБКИ ПОЛЬЗОВАТЕЛЯ]')
    p.click('.send')
    check('пустое сообщение → ошибка у поля', 'Введите сообщение' in p.inner_text('#chat-err') and p.get_attribute('#chat-text', 'aria-invalid') == 'true')
    p.fill('#chat-text', 'x' * 2001)
    check('счётчик показывает превышение', p.locator('#chat-count.over').count() == 1)
    p.click('.send')
    check('слишком длинное → ошибка с числами', '2001 из 2000' in p.inner_text('#chat-err'))
    p.screenshot(path=SHOTS + 'chat-error-validation.png')
    p.fill('#chat-text', '/fail'); p.click('.send')
    p.wait_for_selector('.msg.failed')
    check('сбой сервера → «Не отправлено» + повтор', 'Не отправлено' in p.inner_text('.msg.failed') and p.locator('.msg.failed [data-act=chat-retry]').count() == 1)
    p.screenshot(path=SHOTS + 'chat-error-send.png')
    p.click('.msg.failed [data-act=chat-drop]')
    check('неудачное сообщение можно удалить', p.locator('.msg.failed').count() == 0)

    print('\n[ПОИСК И БЫСТРЫЕ ОТВЕТЫ]')
    p.click('[data-act=chat-search]'); p.fill('#chat-q', 'аппарат')
    check('поиск подсвечивает совпадения', p.locator('#chat-log mark').count() >= 1)
    p.fill('#chat-q', 'zzzzzz')
    check('пустой результат поиска', 'ничего не найдено' in p.inner_text('#chat-log'))
    p.click('[data-act=chat-clear]')
    p.click('.chip[data-t="Здравствуйте!"]')
    check('быстрый ответ вставлен в поле', p.input_value('#chat-text') == 'Здравствуйте!')
    p.fill('#chat-text', '')

    print('\n[НЕТ СВЯЗИ]')
    ctx.set_offline(True)
    p.fill('#chat-text', 'Сообщение без сети'); p.keyboard.press('Enter')
    p.wait_for_selector('.msg.failed', timeout=8000)
    check('офлайн → сообщение помечено как не отправленное', 'нет связи' in p.inner_text('.msg.failed'))
    p.wait_for_selector('.alert.warn', timeout=15000)
    check('баннер «Нет связи»', 'Нет связи' in p.inner_text('#chat-banner'))
    p.screenshot(path=SHOTS + 'chat-error-offline.png')
    ctx.set_offline(False)
    p.click('.msg.failed [data-act=chat-retry]')
    p.wait_for_function("!document.querySelector('.msg.failed')", timeout=8000)
    check('после восстановления «Повторить» доставляет', 'Сообщение без сети' in p.inner_text('#chat-log'))

    print('\n[ПОЛУЧЕНИЕ ОТ ДРУГИХ]')
    ctx2 = b.new_context(viewport={'width': 390, 'height': 800}, locale='ru-RU', timezone_id='Europe/Minsk'); p2 = page(ctx2)
    login(p2, 'stat@example.org', 'StatPassw0rd!!!'); p2.wait_for_selector('.tabs'); p2.click('a[href="#nurse-chat"]'); p2.wait_for_selector('#chat-log .msg')
    p2.fill('#chat-text', 'Привет от медсестры'); p2.keyboard.press('Enter'); p2.wait_for_selector('.msg.mine')
    p.wait_for_function("document.querySelector('#chat-log').innerText.includes('Привет от медсестры')", timeout=9000)
    check('сообщение другого пользователя дошло до врача (опрос)', True)
    check('у чужого сообщения видны имя и роль', 'Медсестра' in p.inner_text('.msg:not(.mine):last-of-type .who-n'))
    p2.screenshot(path=SHOTS + 'chat-phone.png')
    p2.click('.chat-head [data-act=chat-users]')
    check('телефон: панель участников открывается', p2.locator('#chat-side.open').count() == 1)
    p2.screenshot(path=SHOTS + 'chat-phone-users.png')

    print('\n[ПРАВА И ВЫХОД]')
    p.click('[data-act=logout]') if p.locator('[data-act=logout]').count() else None
    check('JS-ошибок нет', not errors, str(errors))
    b.close()
print(f'\n{passes} ok, {len(fails)} fail'); print('screens:', SHOTS)
sys.exit(1 if fails else 0)
