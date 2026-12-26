# FMEA System

Система для анализа видов и последствий отказов медицинских изделий (FMEA).

Проект в статусе **MVP в доработке**. Backend реализует каталог изделий, версионные FMEA-ревизии, пункты и связи, граф, вложения, локальные LLM-подсказки с подтверждением инженером, RAG по реальным инцидентам FDA MAUDE, отчёты и аудит. Frontend покрывает основные сценарии работы (каталог, карточка изделия, FMEA-таблица, граф, ассистент WebLLM/RAG, отчёты, аудит).

## Стек

| Слой | Технологии |
|---|---|
| Backend | Python 3.13, Django 5.2, DRF, SimpleJWT, django-filter, drf-spectacular |
| БД | PostgreSQL 16 (основная), SQLite возможен для локальной отладки без Docker |
| Очереди/кэш | Redis 7 |
| Хранилище файлов | MinIO (S3-совместимое), `django-storages` |
| Отчёты | `openpyxl` (XLSX) |
| Frontend | React 19, TypeScript, Vite 6, React-Bootstrap, axios |
| Оркестрация | Docker Compose |

## Структура репозитория

```text
fmea-system/
├── backend/
│   ├── apps/accounts/     # пользователи, роли, JWT
│   ├── apps/core/         # health-check
│   ├── apps/catalog/      # изделия, исполнения, компоненты, демо-ассеты
│   ├── apps/fmea/         # ревизии, пункты, связи, граф, вложения, LLM, отчёты, аудит
│   ├── config/            # settings, urls, wsgi/asgi
│   ├── manage.py
│   └── requirements.txt
├── frontend/
│   ├── src/api/
│   ├── src/components/
│   └── src/pages/
├── docs/                  # документация проекта
├── docker-compose.yml
├── .env.example
├── Makefile
└── README.md
```

См. также: [Область проекта](docs/01_scope.md), [Модель данных](docs/02_domain_model.md), [API](docs/03_api.md), [Архитектура](docs/05_architecture.md).

## Быстрый старт (Docker)

```bash
cp .env.example .env
docker compose up --build -d
docker compose exec backend python manage.py seed_demo
```

После старта backend применяет миграции при запуске через `docker compose` (см. `docker-compose.yml`). `make` удобен на macOS/Linux; на Windows можно выполнять команды Docker вручную (например `docker compose up`, `docker compose exec backend python manage.py seed_demo`).

По умолчанию вложения при локальной разработке могут храниться в `backend/media` (зависит от настроек). Для работы через MinIO (S3) используйте профиль/файл из репозитория, если он есть в вашей конфигурации, например:

```bash
docker compose -f docker-compose.yml -f docker-compose.storage.yml up --build -d
```

Обычно доступны адреса:

| Сервис | URL |
|---|---|
| Frontend | http://localhost:5173 |
| API health | http://localhost:8000/api/health/ |
| Swagger | http://localhost:8000/api/docs/ |
| OpenAPI schema | http://localhost:8000/api/schema/ |
| Admin | http://localhost:8000/admin/ |
| MinIO Console | http://localhost:9001 (если используется S3/MinIO) |

Учётные записи, создаваемые `make seed` / `seed_demo` (проверьте вывод команды в вашем окружении):

| Email | Пароль | Роль |
|---|---|---|
| `engineer@bmstu.ru` | `Pass12345!` | engineer |
| `quality@bmstu.ru` | `Pass12345!` | quality |
| `admin@bmstu.ru` | `Pass12345!` | admin |

При необходимости дополнительного администратора создайте вручную через `createsuperuser` и назначьте ему роль `admin`.

Для входа по API используйте `POST /api/auth/token/`, затем Bearer-токен в Swagger («Authorize»).

## Локальный запуск без Docker

### Backend

```bash
python3 -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python manage.py migrate
python manage.py runserver
```

Для PostgreSQL задайте переменные `POSTGRES_*` и при необходимости `REDIS_URL`, `USE_S3` и параметры MinIO (см. `backend/config/settings.py`, `.env.example`).

### Frontend

```bash
npm --prefix frontend install
npm --prefix frontend run dev
```

Vite проксирует запросы к API на backend (см. `vite.config.ts` и переменные окружения).

## Основные возможности UI (кратко)

- **Главная страница:** упрощённый экран (заголовок и переход в каталог). Информационные блоки «реализовано в backend/frontend» с главной убраны.
- **Каталог изделий** и карточка изделия (вложения, изображения).
- **Ревизии FMEA:** создание, клонирование («Создать копию»), workflow (черновик → на проверку → одобрено/отклонено → архив), отчёт и экспорт XLSX.
- **Таблица FMEA** и массовое редактирование.
- **Граф зависимостей рисков** (`/revisions/:id/graph`): узлы — пункты FMEA (компонент, вид отказа, RPN, приоритет по цвету), ориентированные связи (`causes` / `affects` / `mitigates`). Раскладка **иерархическая (dagre)**, панорамирование/масштабирование (React Flow), есть **легенда** (приоритеты и типы связей). Редактирование связей — в интерфейсе графа в редактируемой ревизии (для ролей с правом изменения).
- **Ассистент анализа отказов (WebLLM):** локальная модель в браузере, подсказки привязываются к компоненту ревизии с подтверждением инженера; при наличии данных показывается **RAG-контекст из реальных инцидентов FDA MAUDE** (поиск по компоненту).

## Граф зависимостей и демо-данные

- Связи хранятся в ревизии как направленные зависимости между пунктами FMEA; граф строится по API `GET /api/revisions/{id}/graph/`.
- В демо-ревизии после `seed_demo` в типичном наборе данных задаётся несколько каскадных связей (в том числе цепочки через нагреватель, датчики, блок управления и т.д.). В последних правках проекта демо-связи расширены до **14** записей в `seed_demo`, а спорная связь «THERMOSTAT → POWER_CABLE» приведена к типу **causes** с описанием теплового пробоя при перегреве из-за отказа термозащиты (также актуализировано в демонстрационной БД при применённых миграциях/скриптах).
- Для **новой ревизии**, созданной вручную без импорта/копирования пунктов и без добавления связей, узлов и рёбер в графе изначально нет (связи добавляются явно в UI или через API).

## Команды (Makefile)

| Команда | Описание |
|---|---|
| `make up` | Запуск контейнеров |
| `make down` | Остановка контейнеров |
| `make logs` | Логи |
| `make migrate` | Миграции |
| `make seed` | Загрузка демо-данных (включая импорт инцидентов в knowledge-базу по логике команды) |
| `make test` | Тесты backend и проверки frontend по проектным скриптам |
| `make lint` | Линтеры |
| `make frontend-build` | Сборка frontend |

Полный список смотрите в `Makefile`.

## API (кратко)

Основные группы маршрутов (подробно в `docs/03_api.md` и Swagger):

- Авторизация: `/api/auth/token/`, `/api/auth/token/refresh/`, `/api/auth/me/`
- Каталог: `/api/products/`, `/api/variants/`, `/api/components/`
- Ревизии: `/api/revisions/`, действия `clone`, `submit`, `approve`, `reject`, `archive`
- Пункты и связи: `/api/items/`, `/api/revisions/{id}/items/bulk/`, `/api/dependencies/`, `/api/revisions/{id}/graph/`
- Вложения: `/api/attachments/`, скачивание через endpoint выдачи ссылки
- LLM/RAG: эндпоинты подсказок и поиска по knowledge-базе (см. Swagger и `docs`)
- Отчёты: `/api/revisions/{id}/report/`, `/api/revisions/{id}/report/xlsx/`
- Аудит: `/api/audit/` (для admin)

## WebLLM и RAG (важные ограничения)

- В браузере используется WebGPU; поддержка зависит от браузера и драйверов (рекомендуется актуальный Chrome/Edge на Windows с корректным GPU). При отсутствии WebGPU часть функций ассистента недоступна.
- Модель по умолчанию: `Qwen2.5-3B-Instruct-q4f16_1-MLC` (скачивание с CDN при первом использовании, кэш в браузере).
- Предложения LLM всегда требуют проверки инженером; применение в FMEA происходит через явные действия в интерфейсе/API по согласованной логике проекта.
- RAG использует импортированные инциденты FDA MAUDE из `apps.knowledge`; демо-записи (`demo:*`) в продуктовых сценариях фильтруются по правилам проекта (см. код и документацию).

## Примечания по данным и безопасности

- Не храните реальные секреты в репозитории; используйте `.env` и `.env.example` как шаблон.
- JWT и права доступа настраиваются в backend (роли engineer/quality/admin).
- Вложения валидируются по типам и размеру (см. реализацию в `apps/fmea`).

## Лицензия

Если лицензия не указана в репозитории отдельно, уточните условия использования внутри команды/организации.
