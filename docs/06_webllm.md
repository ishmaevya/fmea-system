# 06. Локальный WebLLM-ассистент

## Назначение

Экспериментальный помощник для генерации FMEA-предложений локально в браузере (WebGPU) без отправки промптов в облако. В MVP используется как opt-in инструмент: инженер вручную проверяет результат и явно применяет предложение к ревизии. В панели ревизии генерация дополняется лексическим RAG-контекстом из импортированной базы реальных инцидентов FDA MAUDE.

## Компоненты

- `frontend/src/utils/webgpu.ts` — проверка `navigator.gpu`, secure context, adapter/limits.
- `frontend/src/llm/model.ts` — список поддерживаемых моделей и ID.
- `frontend/src/workers/llmWorker.ts` — Web Worker с `WebWorkerMLCEngineHandler`.
- `frontend/src/services/llmService.ts` — singleton engine, init/progress/cancel/generate/parse.
- `frontend/src/llm/prompt.ts` — system+user промпт (без few-shot примера, чтобы 3B-модель не копировала шаблон), вставка RAG-контекста и подсказки типовых категорий отказов по типу компонента.
- `frontend/src/llm/parser.ts` — извлечение JSON, валидация и нормализация полей (удаление иноязычных символов и служебных префиксов, исправление наблюдаемых артефактов вроде «отировка» → «отказ»), дедупликация похожих предложений, отбрасывание карточек-заглушек («пример», `<...>`, `example`) и карточек, где последствие повторяет причину или вид отказа, а причина повторяет вид отказа; `source_reference` всегда принудительно равен «Локальная модель WebLLM (проверить инженером)».
- `frontend/src/llm/componentGuard.ts` — отбрасывает карточки о соседнем компоненте, если выбранный компонент однозначно определён и в карточке он не упоминается.
- `frontend/src/api/incidents.ts` — клиент поиска инцидентов.
- `frontend/src/pages/TestLLMPage.tsx` — изолированная тестовая страница `/test-llm` (без RAG).
- `frontend/src/components/LocalAiAssistant.tsx` — панель в `RevisionPage`: поиск инцидентов, показ контекста, генерация и применение.
- `backend/apps/fmea/views.py` + `serializers.py` + `llm.py` — endpoint явного применения.
- `backend/apps/knowledge/` — модель `FailureIncident`, импорт `import_incidents`, поиск `/api/knowledge-base/search/`.

Панель-заглушка (`SuggestionsPanel`, `/api/suggestions/`) удалена из UI: `stub`-провайдер доступен только через API и используется в тестах/демо.

## Модели

Версия `@mlc-ai/web-llm` закреплена на `0.2.82` из-за регрессии `shapeCache` в `0.2.83+` (ошибка `Object has already been disposed` при длинных промптах). Проверено по `prebuiltAppConfig`:

| Модель | ID | VRAM (оценка) | Роль |
|---|---|---:|---|
| Qwen2.5 3B q4f16 | `Qwen2.5-3B-Instruct-q4f16_1-MLC` | 2504.76 MB | единственная поддерживаемая модель |

При инициализации сервис логирует выбранный model ID, GPU vendor и max storage buffer binding size. `getMLCEngineInfo()` в web-llm 0.2.82 отсутствует.

## Корпус FDA MAUDE

- `backend/apps/knowledge/data/maude_incidents.json` содержит 107 реальных записей (`is_demo=false`) и 9 демонстрационных (`demo:SUPP-*`).
- Реальные записи собраны из курированного CSV `backend/apps/knowledge/data/source/openfda_humidifier_100.csv` (с сохранением как первоисточника), шести дополнительных отчётов из bulk-архива и вручную проверенного legacy-набора. Записи LivaNova Heater-Cooler 3T и пассивные Aquapak/6 PSI исключены.
- `source_url` всегда указывает на официальную detail-страницу `detail.cfm?mdrfoi__id=<MDR_REPORT_KEY>`.
- Пересборка корпуса: `python backend/apps/knowledge/data/source/build_maude_corpus.py` (офлайн, по сохранённому `maude_details.json`). Флаг `--fetch` обновляет detail-страницы с accessdata.fda.gov.
- Импорт: `python manage.py import_incidents`; флаг `--prune` удаляет реальные записи, которых нет в JSON, и никогда не трогает demo-записи.

## Поток данных

1. Пользователь открывает `/test-llm` или панель в ревизии.
2. Frontend проверяет WebGPU (`navigator.gpu`, secure context, adapter).
3. При первой загрузке WebLLM скачивает веса модели с CDN (`huggingface.co`, `raw.githubusercontent.com`) и кэширует в Cache API браузера.
4. В панели ревизии frontend вызывает `GET /api/knowledge-base/search/` с кодом/типом/описанием компонента и hints. Backend возвращает до 3 реальных инцидентов (`is_demo=false`) с очищенным `rag_excerpt`; допускается не более 2 записей одного `event_type`, и у записи должно быть хотя бы одно текстовое совпадение с компонентом или hints.
5. Контекст инцидентов показывается инженеру и добавляется в промпт как справочный блок с запретом копировать устройства, производителей, номера отчётов, даты и формулировки. Бренд, модель, производитель и название устройства вырезаются из `rag_excerpt` на бэкенде.
6. Генерация выполняется локально в Web Worker (`WebWorkerMLCEngine`).
7. Ответ парсится в frontend (без зависимости от `response_format`): ищется первый валидный JSON array/object; предложения с `<...>` отбрасываются.
8. Пользователь нажимает «Применить к FMEA».
9. Frontend вызывает `POST /api/revisions/{id}/apply-local-suggestion/` и отправляет сохранённый промпт, использованный для генерации.
10. Backend валидирует права/статус ревизии/компонент/SOD, создаёт `LLMSuggestion(provider="webllm")` и `FMEAItem(source="llm")`, пишет audit.

## Prompt / JSON контракт

- Prompt bilingual: инструкции/формат на English, требование русских значений для FMEA-полей.
- Ожидаемый JSON: массив объектов или `{ "suggestions": [...] }`.
- Поля: `failure_mode`, `failure_cause`, `failure_effect`, `severity`, `occurrence`, `detection`, `recommended_action`, `source_reference`.
- S/O/D нормализуются в целые 1..10; отсутствующие текстовые поля получают безопасные дефолты.
- RAG-блок содержит только проблему, тип события, ключевые слова и очищенный фрагмент описания инцидента. Модель обязана использовать его как фон, а не переносить конкретные устройства, производителей, идентификаторы и даты.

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
  "model_name": "Qwen2.5-3B-Instruct-q4f16_1-MLC",
  "prompt": "optional"
}
```

Сервер фиксирует `provider=webllm`, не доверяет provider от клиента. Поле `prompt` необязательное: frontend передаёт фактический промпт, использованный для генерации (включая RAG-контекст), для трассируемости в `LLMSuggestion.prompt`.

## Ограничения и UX

- Требуется secure context: `localhost` или HTTPS.
- Нужен Chrome/Edge 113+ с WebGPU. Firefox/Safari могут не поддерживать WebGPU.
- Первая загрузка зависит от CDN и сети; в корпоративных сетях возможна блокировка.
- Отмена загрузки реализована через reset worker/engine; частичный кэш может сохраниться.
- Отмена генерации использует interrupt + token guard.
- При применении из ревизии таблица перезагружается; при несохранённых изменениях показывается подтверждение.
- RAG-поиск лексический: без pgvector и embedding-сервиса; качество зависит от заполненных `component_keywords`, алиасов и приоритетов типов событий (`component_event_weights.json`). Результаты дедуплицируются по кластеру и текстовой подписи, а на один `event_type` допускается не более двух записей.
- `component_keywords` заполняются только из контролируемого словаря генератора, а не из свободного текста нарратива.
- Если поиск инцидентов недоступен или ничего не найдено, генерация продолжается без RAG-контекста; это отображается в панели.

## Проверка на Windows

1. Запустить backend/frontend на Windows: `docker compose up --build -d` (для S3-режима — `docker compose -f docker-compose.yml -f docker-compose.storage.yml up --build -d`). Frontend будет доступен на `http://localhost:5173`.
2. Открыть Chrome/Edge: `http://localhost:5173/test-llm`.
3. Нажать «Проверить WebGPU».
4. Загрузить `3B`, дождаться прогресса.
5. Сгенерировать предложения, проверить JSON/карточки.
6. Открыть draft ревизию, нажать «Сгенерировать локально» и проверить блок «Похожие инциденты FDA MAUDE» (до 3 записей или сообщение об отсутствии контекста).
7. Нажать «Применить к FMEA» и убедиться, что создан пункт с `source=llm`, а в audit есть request/apply для `LLMSuggestion`.
8. Проверить, что в `LLMSuggestion.prompt` сохранён промпт с RAG-блоком.
