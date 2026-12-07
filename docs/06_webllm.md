# 06. Локальный WebLLM-ассистент

## Назначение

Экспериментальный помощник для генерации FMEA-предложений локально в браузере (WebGPU) без отправки промптов в облако. В MVP используется как opt-in инструмент: инженер вручную проверяет результат и явно применяет предложение к ревизии.

## Компоненты

- `frontend/src/utils/webgpu.ts` — проверка `navigator.gpu`, secure context, adapter/limits.
- `frontend/src/llm/model.ts` — список поддерживаемых моделей и ID.
- `frontend/src/workers/llmWorker.ts` — Web Worker с `WebWorkerMLCEngineHandler`.
- `frontend/src/services/llmService.ts` — singleton engine, init/progress/cancel/generate/parse.
- `frontend/src/llm/prompt.ts` — bilingual few-shot prompt.
- `frontend/src/llm/parser.ts` — извлечение JSON, валидация и нормализация полей.
- `frontend/src/pages/TestLLMPage.tsx` — изолированная тестовая страница `/test-llm`.
- `frontend/src/components/LocalAiAssistant.tsx` — панель в `RevisionPage`.
- `backend/apps/fmea/views.py` + `serializers.py` + `llm.py` — endpoint явного применения.

Панель-заглушка (`SuggestionsPanel`, `/api/suggestions/`) удалена из UI: `stub`-провайдер доступен только через API и используется в тестах/демо.

## Модели

Проверено по `@mlc-ai/web-llm@0.2.89` (`prebuiltAppConfig`):

| Модель | ID | VRAM (оценка) | Роль |
|---|---|---:|---|
| Qwen2.5 1.5B q4f16 | `Qwen2.5-1.5B-Instruct-q4f16_1-MLC` | 1629.75 MB | default для мощного ноутбука |
| Qwen2.5 0.5B q4f16 | `Qwen2.5-0.5B-Instruct-q4f16_1-MLC` | 944.62 MB | fallback для слабого GPU |

При инициализации сервис логирует выбранный model ID, GPU vendor и max storage buffer binding size. `getMLCEngineInfo()` в web-llm 0.2.89 отсутствует.

## Поток данных

1. Пользователь открывает `/test-llm` или панель в ревизии.
2. Frontend проверяет WebGPU (`navigator.gpu`, secure context, adapter).
3. При первой загрузке WebLLM скачивает веса модели с CDN (`huggingface.co`, `raw.githubusercontent.com`) и кэширует в Cache API браузера.
4. Генерация выполняется локально в Web Worker (`WebWorkerMLCEngine`).
5. Ответ парсится в frontend (без зависимости от `response_format`): ищется первый валидный JSON array/object.
6. Пользователь нажимает «Применить к FMEA».
7. Frontend вызывает `POST /api/revisions/{id}/apply-local-suggestion/`.
8. Backend валидирует права/статус ревизии/компонент/SOD, создаёт `LLMSuggestion(provider="webllm")` и `FMEAItem(source="llm")`, пишет audit.

## Prompt / JSON контракт

- Prompt bilingual: инструкции/формат на English, требование русских значений для FMEA-полей.
- Ожидаемый JSON: массив объектов или `{ "suggestions": [...] }`.
- Поля: `failure_mode`, `failure_cause`, `failure_effect`, `severity`, `occurrence`, `detection`, `recommended_action`, `source_reference`.
- S/O/D нормализуются в целые 1..10; отсутствующие текстовые поля получают безопасные дефолты.

## API применения

`POST /api/revisions/{id}/apply-local-suggestion/` (engineer+, редактируемая ревизия)

Payload:

```json
{
  "component": 1,
  "failure_mode": "...",
  "failure_cause": "...",
  "failure_effect": "...",
  "severity": 8,
  "occurrence": 4,
  "detection": 5,
  "recommended_action": "...",
  "source_reference": "...",
  "model_name": "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
  "prompt": "optional"
}
```

Сервер фиксирует `provider=webllm`, не доверяет provider от клиента.

## Ограничения и UX

- Требуется secure context: `localhost` или HTTPS.
- Нужен Chrome/Edge 113+ с WebGPU. Firefox/Safari могут не поддерживать WebGPU.
- Первая загрузка зависит от CDN и сети; в корпоративных сетях возможна блокировка.
- Отмена загрузки реализована через reset worker/engine; частичный кэш может сохраниться.
- Отмена генерации использует interrupt + token guard.
- При применении из ревизии таблица перезагружается; при несохранённых изменениях показывается подтверждение.

## Проверка на Windows

1. Запустить backend/frontend на Windows: `docker compose up --build -d` (для S3-режима — `docker compose -f docker-compose.yml -f docker-compose.storage.yml up --build -d`). Frontend будет доступен на `http://localhost:5173`.
2. Открыть Chrome/Edge: `http://localhost:5173/test-llm`.
3. Нажать «Проверить WebGPU».
4. Загрузить `1.5B` (или `0.5B` при слабом GPU), дождаться прогресса.
5. Сгенерировать предложения, проверить JSON/карточки.
6. Открыть draft ревизию, сгенерировать и нажать «Применить к FMEA».
7. Убедиться, что создан пункт с `source=llm`, а в audit есть request/apply для `LLMSuggestion`.
