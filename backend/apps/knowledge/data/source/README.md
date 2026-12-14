# Источники корпуса FDA MAUDE

Эта директория хранит первоисточники и воспроизводимый генератор для
`../maude_incidents.json`.

## Файлы

| Файл | Назначение |
|---|---|
| `openfda_humidifier_100.csv` | Курированная выгрузка 100 отчётов MAUDE по категории `Humidifier, Respiratory Gas` с разметкой категорий проблем. Хранится как первоисточник выбора записей. |
| `maude_details.json` | Поля официальных detail-страниц accessdata.fda.gov для всех отобранных отчётов (`brand_page`, `model_page`, `manufacturer_page`, `problem_page`, `description`, `date_of_event` и т. д.). Позволяет собирать корпус офлайн. |
| `legacy_incidents.json` | Ранее вручную проверенные реальные записи, которые остаются в корпусе и обогащаются из detail-страниц. |
| `demo_incidents.json` | Демонстрационные записи `demo:SUPP-*`. Никогда не удаляются при `--prune`. |
| `build_maude_corpus.py` | Генератор `../maude_incidents.json`. |

## Сборка

```bash
python backend/apps/knowledge/data/source/build_maude_corpus.py
```

Сборка по умолчанию офлайн и использует `maude_details.json`. Обновить
detail-страницы с accessdata.fda.gov перед сборкой:

```bash
python backend/apps/knowledge/data/source/build_maude_corpus.py --fetch
```

## Правила корпуса

- Только реальные инциденты MAUDE попадают в `is_demo=false`; `SUPP-*` всегда
  демонстрационные.
- LivaNova Heater-Cooler 3T и пассивные Aquapak/6 PSI исключены.
- URL записи — `https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfmaude/detail.cfm?mdrfoi__id=<MDR_REPORT_KEY>`.
- `component_keywords` берутся только из контролируемого словаря
  `COMPONENT_KEYWORDS` в генераторе.
- Для записей без текста на detail-странице и в bulk-архиве генерируется
  фактическое описание из официальных полей (устройство, проблема, эффект).
- Повторная сборка идемпотентна; импорт с `--prune` удаляет устаревшие реальные
  записи и не трогает demo.
