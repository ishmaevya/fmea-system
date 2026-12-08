# FMEA System

Интеллектуальная система анализа видов и последствий отказов медицинских изделий.

Текущий этап: **MVP в доработке**. Backend покрывает каталог, версионные FMEA-ревизии, пункты и связи, граф, вложения, LLM-заглушку, импорт реальных инцидентов FDA MAUDE, отчёты/XLSX и журнал аудита. Frontend покрывает основной сценарий; локальный WebLLM-ассистент (браузерный, без отправки промптов в облако) получает лексический RAG-контекст из базы инцидентов и требует ручной проверки на Windows с WebGPU.

## Стек

| Слой | Технологии |
|---|---|
| Backend | Python 3.13, Django 5.2, DRF, SimpleJWT, django-filter, drf-spectacular |
| База данных | PostgreSQL 16, SQLite для локального запуска без Docker |
| Кэш | Redis 7 |
| Файлы | MinIO (S3-совместимое хранилище), `django-storages` |
| Отчёты | `openpyxl` (XLSX) |
| Frontend | React 19, TypeScript, Vite 6, React-Bootstrap, axios |
| Инфраструктура | Docker Compose |

## Структура

```text
fmea-system/
├── backend/
│   ├── apps/accounts/     # пользователь, роли, JWT
│   ├── apps/core/         # health-check
│   ├── apps/catalog/      # изделия, исполнения, компоненты
│   ├── apps/fmea/         # ревизии, пункты, связи, вложения, LLM, отчёты, аудит
│   ├── config/            # settings, urls, wsgi/asgi
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   ├── src/api/           # axios-клиент
│   ├── src/components/    # общие компоненты
│   ├── src/pages/         # страницы
│   └── package.json
├── docs/                  # живая документация проекта
├── docker-compose.yml
├── .env.example
├── Makefile
└── README.md
```

Документация: [область проекта](docs/01_scope.md), [доменная модель](docs/02_domain_model.md), [API](docs/03_api.md), [архитектура](docs/05_architecture.md).

## Быстрый старт в Docker

```bash
cp .env.example .env
docker compose up --build -d
docker compose exec backend python manage.py seed_demo
```

Миграции backend применяет автоматически при старте контейнера. Если `make` установлен (macOS/Linux), можно использовать `make up`, `make seed` — они вызывают те же команды.

MinIO по умолчанию отключён: вложения складываются в `backend/media`. Чтобы включить S3-хранилище (MinIO), запускайте стек с дополнительным compose-файлом:

```bash
docker compose -f docker-compose.yml -f docker-compose.storage.yml up --build -d
```

После запуска:

| Сервис | Адрес |
|---|---|
| Frontend | http://localhost:5173 |
| API health | http://localhost:8000/api/health/ |
| Swagger | http://localhost:8000/api/docs/ |
| OpenAPI schema | http://localhost:8000/api/schema/ |
| Admin | http://localhost:8000/admin/ |
| MinIO Console | http://localhost:9001 (только в S3-режиме) |

Демо-пользователи после `make seed`:

| Email | Пароль | Роль |
|---|---|---|
| `engineer@example.com` | `Pass12345!` | engineer |
| `quality@example.com` | `Pass12345!` | quality |

Администратор создаётся отдельно:

```bash
docker compose exec backend python manage.py createsuperuser
```

Логин выполняется по email. В Swagger в Authorize вставляйте только значение `access` без префикса `Bearer`.

## Локальный запуск без Docker

### Backend

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python manage.py migrate
python manage.py runserver
```

По умолчанию используется SQLite. Для PostgreSQL задайте `POSTGRES_HOST=localhost` и остальные `POSTGRES_*`; для Redis — `REDIS_URL=redis://localhost:6379/0`; для MinIO — `USE_S3=true` и `MINIO_ENDPOINT=http://localhost:9000`. Presigned URL для браузера формируются через `MINIO_PUBLIC_ENDPOINT`.

### Frontend

```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

Vite проксирует `/api` на `http://localhost:8000`.

## Команды

| Команда | Действие |
|---|---|
| `make up` | Собрать и запустить все сервисы |
| `make down` | Остановить сервисы |
| `make logs` | Логи всех сервисов |
| `make ps` | Статус контейнеров |
| `make migrate` | Применить миграции |
| `make makemigrations` | Создать миграции |
| `make seed` | Создать анонимизированные демо-данные (идемпотентно) |
| `make test` | Тесты backend и lint frontend |
| `make lint` | ruff и eslint |
| `make fmt` | Автоформатирование backend |
| `make shell` | Django shell |
| `make dbshell` | Оболочка PostgreSQL |
| `make frontend-build` | Сборка frontend |

## API

Основные группы эндпоинтов:

| Группа | Примеры |
|---|---|
| Health/auth | `/api/health/`, `/api/auth/token/`, `/api/auth/token/refresh/`, `/api/auth/me/` |
| Каталог | `/api/products/`, `/api/variants/`, `/api/components/` |
| Ревизии | `/api/revisions/`, `/api/revisions/{id}/clone/`, `/submit/`, `/approve/`, `/reject/`, `/archive/` |
| Пункты и связи | `/api/items/`, `/api/revisions/{id}/items/bulk/`, `/api/dependencies/`, `/api/revisions/{id}/graph/` |
| Вложения | `/api/attachments/`, `/api/attachments/{id}/download/` |
| LLM | `/api/suggestions/` (демо-заглушка, только API), `/api/revisions/{id}/apply-local-suggestion/` (WebLLM) |
| База инцидентов | `/api/knowledge-base/search/` (RAG-контекст для WebLLM) |
| Отчёты | `/api/revisions/{id}/report/`, `/api/revisions/{id}/report/xlsx/` |
| Аудит | `/api/audit/` (только admin) |

Пример входа:

```bash
curl -X POST http://localhost:8000/api/auth/token/ \
  -H "Content-Type: application/json" \
  -d '{"email":"engineer@example.com","password":"Pass12345!"}'
```

Полное описание — в [docs/03_api.md](docs/03_api.md).

## Демонстрационный сценарий

1. Войти как `engineer@example.com`, открыть список изделий и карточку `HUM-001` (в демо-карточках `HUM-001` и `DEMO-PUMP-001` показываются изображения из seed).
2. Создать черновую ревизию или клонировать существующую, добавить пункт FMEA, проверить пересчёт RPN.
3. Сгенерировать подсказку в панели «Локальный ИИ (WebLLM)»: проверить найденный RAG-контекст из базы инцидентов и применить предложение.
4. Отправить ревизию на проверку.
5. Войти как `quality@example.com`, утвердить ревизию, построить отчёт и выгрузить XLSX.
6. Войти как администратор, созданный через `createsuperuser`, открыть `/api/audit/` и проверить журнал действий.

## Безопасность

- Секреты не хранятся в репозитории: используется `.env` и `.env.example`.
- Пароли хранятся только в виде хеша Django.
- JWT access-токен живёт 15 минут, refresh — 7 дней.
- Вложения ограничены размером 20 МБ и whitelist MIME-типов; bucket MinIO приватный.
- Аудит и ошибки API не содержат паролей, токенов и содержимого файлов.
- Демо-данные анонимизированы: реальные обозначения, изготовитель и документация не используются.

## Локальный ИИ-помощник (WebLLM)

Во frontend добавлен экспериментальный локальный помощник на WebLLM (`/test-llm` и панель в ревизии FMEA). Генерация выполняется в браузере пользователя; в backend отправляются только явно применённые предложения.

Требования:
- Chrome или Edge 113+ с включённым WebGPU/аппаратным ускорением (рекомендуется проверка на Windows-ноутбуке с дискретным/мощным GPU).
- Первая загрузка модели скачивает веса из CDN (`huggingface.co`, `raw.githubusercontent.com`), далее используется Cache API браузера.
- Модель по умолчанию: `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (~1.6 GB VRAM); fallback: `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` (~0.95 GB).

Ограничения:
- Работает только в secure context (`localhost`/HTTPS). На старых iGPU/в Safari/Firefox может быть недоступен.
- В корпоративных сетях с блокировкой CDN первая загрузка может не пройти (нужен proxy/зеркало или разрешённый доступ).
- Подсказки не применяются автоматически: инженер проверяет текст и нажимает «Применить к FMEA».
- API-ключи не требуются; промпты/ответы модели не отправляются на сервер при генерации.

## Демонстрационные изображения изделий

`seed_demo` добавляет изделие `DEMO-PUMP-001` («Инфузионный насос») и привязывает к `HUM-001`/`DEMO-PUMP-001` изображения из `backend/apps/catalog/seed_assets/` как обычные вложения изделия (`Attachment` с target `product`). Повторный запуск не создаёт дубликаты. Карточки изделий показывают первое image-вложение через поле `primary_image_url`.

## База инцидентов (FDA MAUDE) и RAG

В backend добавлено приложение `apps.knowledge`:

- данные лежат в `backend/apps/knowledge/data/maude_incidents.json`: **41 реальный инцидент** (`is_demo=false`) и **9 демонстрационных** (`demo:SUPP-*`, `is_demo=true`);
- демо-записи не участвуют в RAG-поиске;
- алиасы компонентов — `backend/apps/knowledge/data/component_aliases.json`;
- импорт идемпотентен по `source_id`: `docker compose run --rm backend python manage.py import_incidents` (есть `--dry-run`); `seed_demo` вызывает импорт автоматически;
- поиск для RAG: `GET /api/knowledge-base/search/` с параметрами `component_code`, `component_name`, `component_type`, `component_description`, `hints`, `limit` (по умолчанию 3, максимум 5). Используется лексическое ранжирование по ключевым словам/алиасам без pgvector и embedding-сервиса.

Панель «Локальный ИИ (WebLLM)» в ревизии перед генерацией показывает до 3 найденных реальных инцидентов и добавляет их очищенные фрагменты в промпт как справочный контекст. Если контекст не найден или поиск недоступен, генерация продолжается без RAG.

## Следующий шаг

Ручная проверка WebLLM + RAG на Windows (Chrome/Edge + WebGPU), затем доработка по результатам теста и merge PR `feature/maude-rag`.
