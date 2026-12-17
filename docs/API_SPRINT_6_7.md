# Контракт для функций спринтов 6–7 (то, чего нет в API.md)

В `API.md` описаны вход, пользователи, справочники, лабораторный API и чат. Для заданий 6/3 (email, аватар) и 7/2–7/3
(язык, поиск) нужны ещё методы. Фронтенд написан под контракт ниже; **мок-сервер `dev/mock-extra.js` реализует его целиком**,
поэтому всё проверяется без бэкенда. Если реализация бэкенда отличается — поправьте методы в `api.js` (раздел «аккаунт» / «поиск»).
Формат ошибок общий: `{ status, code, message, path, fields: { поле: "сообщение" } }`; страницы — `{ items, page, size, totalElements, totalPages }`.

## Регистрация и подтверждение email (6/3)
| Метод | Доступ | Запрос | Ответ |
|---|---|---|---|
| `POST /auth/register` | все | `{ email, fullName, password }` | `201 { email, message }`; создаётся учётная запись с `emailVerified=false`; уходит письмо; `409` — email занят |
| `POST /auth/verify-email` | все | `{ token }` | `200 { email, verified: true }`; `400` — токен неверный/использован/просрочен (`fields.token`) |
| `POST /auth/resend-verification` | все | `{ email }` | `204` всегда (чтобы нельзя было узнать, есть ли такой адрес) |
| `POST /auth/login` | все | как в API.md | пока email не подтверждён — `403` «Email не подтверждён…» |

Письмо содержит ссылку `https://<фронтенд>/#verify-email?token=<UUID/случайная строка>`; токен одноразовый, живёт 24 часа.
Фронтенд (`account.js`): страница `#verify-email` читает токен из адреса, вызывает `POST /auth/verify-email`, показывает результат;
при ошибке предлагает запросить новое письмо. Хэш (`#…`) используется, чтобы ссылка работала на статическом хостинге без серверных маршрутов.

### Схема БД (что добавить)
- `users`: `email_verified boolean not null default false`, `pending_email varchar(254) null` (новый адрес до подтверждения), `avatar_content_type`, `avatar_data bytea`/путь к файлу, `avatar_updated_at`, `language varchar(2) not null default 'ru'`.
- Новая таблица `email_verification_tokens(id, token_hash unique, user_id → users, new_email null, kind REGISTER|CHANGE, expires_at, used_at)` — хранить **хэш** токена.

## Личный кабинет и аватар (6/3)
| Метод | Доступ | Запрос | Ответ |
|---|---|---|---|
| `GET /users/me` | авторизованные | — | `{ id, email, fullName, role, active, emailVerified, pendingEmail, hasAvatar, avatarUrl, language, version }` |
| `PUT /users/me` | авторизованные | `{ fullName, email }` | профиль; если `email` изменён — сохраняется в `pendingEmail`, уходит письмо на **новый** адрес; вход продолжает работать по старому |
| `POST /users/me/avatar` | авторизованные | `multipart/form-data`, поле `file` (PNG/JPEG/WebP, ≤ 2 МБ) | `{ hasAvatar: true, avatarUrl }`; `400` — формат/размер/пустой файл |
| `GET /users/{id}/avatar` | авторизованные | — | `image/*` либо `404`, если аватара нет |
| `DELETE /users/me/avatar` | авторизованные | — | `204` |

Фронтенд (`account.js`, модуль `Avatar`): аватар запрашивается с заголовком `Authorization` (поэтому через `fetch` → `blob:` URL, а не `<img src>`),
кэшируется по `id`; если аватара нет (404) или это ошибка — показываются инициалы. Проверка типа и размера выполняется и на клиенте, и на сервере.

## Язык интерфейса (7/2)
| Метод | Доступ | Запрос | Ответ |
|---|---|---|---|
| `PUT /users/me/language` | авторизованные | `{ language: "ru" \| "be" \| "en" }` | `204` + `Set-Cookie: lang=<код>; Path=/; Max-Age=31536000; SameSite=Lax` |
Подробнее о хранении языка — `docs/I18N_DESIGN.md`.

## Поиск (7/3)
`GET /search` — полнотекстовый поиск по всем текстовым данным, доступным роли (врач/медсестра: шаблоны, исследования, пациенты;
администратор дополнительно: сотрудники, справочники, отделения).

| Параметр | Описание |
|---|---|
| `q` (обязателен, 2–200 символов) | слова запроса; запись подходит, если нашлись **все** слова (без учёта регистра) |
| `type` | список через запятую: `TEMPLATE,STUDY,PATIENT,ITEM,DEPARTMENT,USER` — категория |
| `author` | id автора (создателя записи) |
| `from`, `to` | период по дате создания, `YYYY-MM-DD` (включительно) |
| `sort` | `relevance` (по умолчанию) · `date_desc` · `date_asc` · `title` |
| `page`, `size` | страница (с 0) и размер (по умолчанию 10) |

Ответ: `{ items: [{ type, id, title, text, author: { id, fullName }, createdAt }], page, size, totalElements, totalPages, facets: { TYPE: количество } }`.
`facets` — число найденных записей по каждой категории **без учёта** фильтра `type` (для счётчиков). `400` — слишком короткий запрос / неверные даты (`fields`).
Подсветку найденных слов делает фронтенд (HTML с сервера не принимается). `GET /search/authors` → `[ { id, fullName } ]` — для фильтра «автор».
Рекомендация для PostgreSQL: `tsvector` + GIN-индекс, словарь `russian`/`simple`, ранжирование `ts_rank`; для остальных СУБД — Elasticsearch/OpenSearch или `LIKE` по нормализованным полям.

## Чат
Как в `API.md` (`GET /chat/users`, `WS /ws/chat`). Особенности, учтённые во фронтенде, описаны в шапке `chat.js`.
