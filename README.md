# MedAnalytics Frontend

Клиентская часть приложения «МедАналитика»: интерфейс авторизации, журнала врача, справочника услуг, отчётов, статистики отделений, аудита и чата. Реализован на HTML, CSS, JavaScript и SCSS; сборка JavaScript не требуется.

## Требования

- Python 3 (для локального HTTP-сервера).
- Node.js и npm (для сборки SCSS).
- Backend MedAnalytics, доступный по адресу, заданному в `config.js`.

## Запуск

```bash
npm install
npm run build:css
npm run serve
```

Откройте `http://localhost:5173`.

Для автоматической пересборки стилей при изменениях:

```bash
npm run watch:css
```

Для локального mock backend:

```bash
npm run mock
```

Настройки API и чата находятся в `config.js`. По умолчанию API-клиент обращается к текущему hostname на порту `8080` и использует префикс `/api/v1`. Часовой пояс по умолчанию — `Europe/Minsk`.

## Тесты

```bash
npm test
```

Сценарии e2e находятся в `dev/tests/`. Скриншоты интерфейса и описания отчётов — в `docs/`.

## Документация

- [Контракт чата](docs/CHAT_API.md) — проверить и согласовать с backend; текущий документ содержит исторические предположения.
- [Соответствие учебным заданиям и скриншоты](docs/REPORTS.md)
- [Плагины Figma](figma-plugins/README.md)
- [API backend](../MedAnalytics-back/api/openapi.yaml) — ссылка работает при совместном checkout каталогов; в GitHub использовать ссылку на backend-репозиторий.
