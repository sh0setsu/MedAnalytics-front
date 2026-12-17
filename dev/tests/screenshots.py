"""Скриншоты для отчётов. Запуск: CHAT_BOTS=0 node dev/mock-server.js; python3 -m http.server 5173; SHOTS=docs/screenshots python3 dev/tests/screenshots.py"""
import sys, os, base64, time
sys.path.insert(0, os.path.dirname(__file__))
from common import *
U = int(time.time()) % 100000
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==')
def avatar_png():   # 96×96 градиент, чтобы аватар был заметен на снимках
    from PIL import Image; import io
    im = Image.new('RGB', (96, 96)); px = im.load()
    for x in range(96):
        for y in range(96): px[x, y] = (37 + x, 99 + y // 2, 235 - x // 2)
    buf = io.BytesIO(); im.save(buf, 'PNG'); return buf.getvalue()
def shot(p, name, full=False): p.screenshot(path=SHOTS + name + '.png', full_page=full)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    for dev, (w, h) in [('desktop', (1280, 800)), ('phone', (390, 844))]:
        c = ctx(b, w, h); p = page(c)
        # ---------- 3/2 экраны и 3/3 ошибки
        p.goto(FRONT + '#login'); p.wait_for_selector('#lg-email'); shot(p, f'3-2_01-login_{dev}')
        p.click('button[type=submit]'); p.wait_for_selector('.err'); shot(p, f'3-3_01-login-field-errors_{dev}')
        p.fill('#lg-email', ACC['doctor'][0]); p.fill('#lg-pass', 'wrong-password'); p.click('button[type=submit]'); p.wait_for_selector('.alert'); shot(p, f'3-3_02-login-wrong-password_{dev}')
        # ---------- врач
        login(p, 'doctor', 'ru'); shot(p, f'3-2_02-doctor-templates_{dev}')
        p.fill('[data-live=tsrch]', 'анализ'); p.wait_for_timeout(300); shot(p, f'6-2_03-filter-templates_{dev}')
        p.fill('[data-live=tsrch]', ''); p.click('[data-act=tadd]'); p.wait_for_selector('.md'); p.click('.md button[type=submit]'); p.wait_for_selector('.md .err'); shot(p, f'3-3_03-form-validation_{dev}')
        p.keyboard.press('Escape'); p.wait_for_timeout(200)
        if p.locator('.ov').count(): p.locator('.ov .btn.sec').first.click()
        goto(p, 'doctor-stats'); p.wait_for_timeout(600); shot(p, f'6-2_04-statistics_{dev}')
        ctx_off = c; c.set_offline(True); goto(p, 'doctor-stats', None); p.evaluate("document.querySelector('[data-act=stmode]') && 0"); 
        c.set_offline(False)
        # ---------- 7/3 поиск
        p.fill('#hs-q', 'анализ'); p.click('.hsearch button'); p.wait_for_selector('.hits'); shot(p, f'7-3_01-search-results_{dev}')
        p.locator('.res-h .chip').first.click(); p.wait_for_timeout(700); shot(p, f'7-3_02-search-filter-category_{dev}')
        p.fill('#s-q', 'zzzzqqq'); p.click('.sform button[type=submit]'); p.wait_for_selector('#s-res .empty-card'); shot(p, f'7-3_03-search-empty_{dev}')
        # ---------- 7/2 языки
        goto(p, 'doctor'); p.select_option('.lang select', 'en'); p.wait_for_timeout(500); shot(p, f'7-2_01-templates-en_{dev}')
        p.select_option('.lang select', 'be'); p.wait_for_timeout(500); shot(p, f'7-2_02-templates-be_{dev}')
        p.select_option('.lang select', 'ru'); p.wait_for_timeout(300)
        # ---------- 6/3 профиль и аватар
        goto(p, 'profile', '.prof'); shot(p, f'6-3_03-profile-before_{dev}')
        p.set_input_files('#av-file', {'name': 'me.png', 'mimeType': 'image/png', 'buffer': avatar_png()}); p.wait_for_timeout(1300); shot(p, f'6-3_04-avatar-uploaded_{dev}')
        p.set_input_files('#av-file', {'name': 'bad.txt', 'mimeType': 'text/plain', 'buffer': b'x'}); p.wait_for_timeout(400); shot(p, f'6-3_05-avatar-error_{dev}')
        p.fill('#pf-email', f'new{U}{dev}@example.org'); p.click('.prof button[type=submit]'); p.wait_for_timeout(900); shot(p, f'6-3_06-email-change-pending_{dev}')
        # ---------- чат
        goto(p, 'doctor-chat', '.chat'); p.wait_for_selector('#chat-conn.ok')
        p.fill('#chat-text', 'Коллеги, добрый день! Аппарат №2 свободен.'); p.keyboard.press('Enter'); p.wait_for_selector('.msg.mine'); p.wait_for_timeout(300); shot(p, f'5-4_01-group-chat_{dev}')
        p.click('[data-act=logout]'); p.wait_for_selector('#lg-email')
        # ---------- 6/3 регистрация + email
        em = f'reg{U}{dev}@example.org'; p.goto(FRONT + '#register'); p.wait_for_selector('#rg-email'); p.click('button[type=submit]'); p.wait_for_selector('.err'); shot(p, f'6-3_01-register-errors_{dev}')
        p.fill('#rg-fullName', 'Сидорова Мария Петровна'); p.fill('#rg-email', em); p.fill('#rg-pass', 'RegPassword12345!'); p.fill('#rg-pass2', 'RegPassword12345!'); p.click('button[type=submit]'); p.wait_for_selector('.login[role=status]'); shot(p, f'6-3_02-check-email_{dev}')
        link = p.locator('.alert.info a').get_attribute('href'); p.goto(link); p.wait_for_timeout(300); p.reload(); p.wait_for_timeout(1000); shot(p, f'6-3_07-email-verified_{dev}')
        # ---------- 6/2 медсестра и администратор
        p.goto(FRONT + '#login'); login(p, 'nurse'); goto(p, 'nurse', '#sb'); p.wait_for_timeout(500); shot(p, f'6-2_01-studies-all_{dev}')
        p.select_option('[data-act=sfstatus]', 'done'); p.wait_for_timeout(400); shot(p, f'6-2_02-filter-studies_{dev}')
        goto(p, 'nurse-patients'); p.fill('#pq', 'Иван'); p.click('form[data-form=psearch] button[type=submit]'); p.wait_for_timeout(800); shot(p, f'6-2_05-patient-search_{dev}')
        p.click('[data-act=logout]'); p.wait_for_selector('#lg-email')
        login(p, 'admin'); p.wait_for_selector('#ub'); shot(p, f'3-2_03-admin-users_{dev}')
        p.select_option('[data-act=ufrole]', 'DOCTOR'); p.wait_for_timeout(500); shot(p, f'6-2_06-filter-users_{dev}')
        goto(p, 'admin-lab'); p.wait_for_timeout(400); shot(p, f'6-2_07-admin-departments_{dev}')
        p.click('[data-act=logout]'); p.wait_for_selector('#lg-email')
        # ---------- 7/2 вход на английском и белорусском
        p.goto(FRONT + '#login'); p.wait_for_selector('.lang select'); p.select_option('.lang select', 'en'); p.wait_for_timeout(300); shot(p, f'7-2_03-login-en_{dev}')
        p.select_option('.lang select', 'be'); p.wait_for_timeout(300); shot(p, f'7-2_04-login-be_{dev}')
        p.select_option('.lang select', 'ru')
        c.close()
    # ---------- чат: два пользователя (6/3-чат, 6/4)
    cd, cn = ctx(b), ctx(b, 390, 844); d, n = page(cd), page(cn)
    login(d, 'doctor', 'ru'); login(n, 'nurse', 'ru'); goto(d, 'doctor-chat', '.chat'); goto(n, 'nurse-stats', 'main'); d.wait_for_selector('#chat-conn.ok'); n.wait_for_timeout(800)
    d.locator('.conv[data-k="u3"]').click(); d.fill('#chat-text', 'Добрый день! Результаты по пациенту Иванову готовы.'); d.keyboard.press('Enter'); d.wait_for_selector('.msg.mine'); n.wait_for_timeout(900)
    shot(n, '6-4_01-unread-badge_phone')
    goto(n, 'nurse-chat', '.chat'); n.click('.chat-head [data-act=chat-users]'); n.wait_for_timeout(400); shot(n, '6-4_02-conversations-phone')
    n.locator('.conv[data-k="u2"]').click(); n.wait_for_selector('.msg'); n.fill('#chat-text', 'Спасибо, вижу. Сейчас оформлю.'); n.keyboard.press('Enter'); n.wait_for_timeout(500); shot(n, '6-4_03-private-chat-phone')
    d.wait_for_selector('.msg:not(.mine)'); d.wait_for_timeout(400); shot(d, '6-4_04-private-chat-desktop')
    d.locator('.conv[data-k="u1"]').click(); d.fill('#chat-text', 'Вы на связи?'); d.keyboard.press('Enter'); d.wait_for_selector('#chat-err:not([hidden])'); shot(d, '6-4_05-recipient-unavailable')
    b.close()
print('saved:', len(os.listdir(SHOTS)), 'files in', SHOTS)
