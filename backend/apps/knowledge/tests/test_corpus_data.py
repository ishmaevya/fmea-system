import importlib.util
import json
import re
from collections import Counter
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
CORPUS_FILE = DATA_DIR / "maude_incidents.json"
SOURCE_DIR = DATA_DIR / "source"
CSV_FILE = SOURCE_DIR / "openfda_humidifier_100.csv"
GENERATOR_FILE = SOURCE_DIR / "build_maude_corpus.py"
NEW_CSV_FILE = SOURCE_DIR / "openfda_new_devices.csv"
NEW_DETAILS_FILE = SOURCE_DIR / "openfda_new_devices.json"
NEW_DEVICE_COUNTS = {
    "Humidifier": 16,
    "Defibrillator": 12,
    "Ventilator": 12,
    "PulseOximeter": 12,
}

DETAIL_URL = re.compile(
    r"^https://www\.accessdata\.fda\.gov/scripts/cdrh/cfdocs/cfmaude/detail\.cfm\?mdrfoi__id=\d+$"
)


def load_corpus() -> list[dict]:
    with CORPUS_FILE.open(encoding="utf-8") as handle:
        return json.load(handle)["incidents"]


def load_generator():
    spec = importlib.util.spec_from_file_location("build_maude_corpus", GENERATOR_FILE)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_corpus_has_expected_composition():
    records = load_corpus()
    real = [record for record in records if not record.get("is_demo")]
    demo = [record for record in records if record.get("is_demo")]

    assert len(real) == 159
    assert len(demo) == 9
    assert len(records) == 168

    counts = Counter(record["source_id"] for record in records)
    assert [source_id for source_id, count in counts.items() if count > 1] == []


def test_corpus_excludes_livanova_and_demo_ids_from_real_records():
    real = [record for record in load_corpus() if not record.get("is_demo")]

    for record in real:
        haystack = f"{record.get('manufacturer', '')} {record.get('device_name', '')}".lower()
        assert "livanova" not in haystack
        assert "heater-cooler" not in haystack
        assert not record["source_id"].startswith("demo:")
        assert "SUPP-" not in record["source_id"]


def test_corpus_source_urls_point_to_mdr_detail_pages():
    real = [record for record in load_corpus() if not record.get("is_demo")]

    for record in real:
        assert DETAIL_URL.match(record["source_url"]), record["source_id"]
        assert record["source_id"].startswith("maude:"), record["source_id"]


def test_corpus_keywords_use_controlled_vocabulary():
    allowed = {token for tokens in load_generator().COMPONENT_KEYWORDS.values() for token in tokens}
    real = [record for record in load_corpus() if not record.get("is_demo")]

    for record in real:
        keywords = record.get("component_keywords") or []
        assert keywords, record["source_id"]
        assert set(keywords) <= allowed, record["source_id"]
        assert all(keyword == keyword.lower() for keyword in keywords)


def test_corpus_descriptions_are_clean():
    real = [record for record in load_corpus() if not record.get("is_demo")]

    for record in real:
        description = record.get("description") or ""
        assert len(description) >= 40, record["source_id"]
        assert not re.search(r"\d{6,}-\d{4,}-\d{5,}", description), record["source_id"]
        assert "(b)(" not in description, record["source_id"]
        assert not any(marker in description for marker in ("Ã", "Â", "â€")), record["source_id"]


def test_corpus_event_dates_are_iso_or_missing():
    real = [record for record in load_corpus() if not record.get("is_demo")]
    missing = [record["source_id"] for record in real if not record.get("event_date")]

    assert len(missing) <= 14
    for record in real:
        if record.get("event_date"):
            assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", record["event_date"]), record["source_id"]


def test_corpus_covers_sensor_connector_vent_and_alarm_components():
    real = [record for record in load_corpus() if not record.get("is_demo")]

    keyword_sets = [set(record.get("component_keywords") or []) for record in real]
    assert any("sensor connector" in keywords for keywords in keyword_sets)
    assert any("vents" in keywords for keywords in keyword_sets)
    assert any("alarm" in keywords for keywords in keyword_sets)
    assert any(
        "heater" in keywords
        and "melt" in f"{record.get('description', '')} {record.get('event_type', '')}".lower()
        for record, keywords in zip(real, keyword_sets, strict=True)
    )


def test_curated_csv_source_is_kept_in_repository():
    assert CSV_FILE.exists()
    lines = CSV_FILE.read_text(encoding="utf-8-sig").splitlines()
    assert lines[0].startswith("category,report,date,event")
    assert len(lines) == 101


def test_corpus_covers_new_openfda_device_families():
    assert NEW_CSV_FILE.exists()
    assert NEW_DETAILS_FILE.exists()

    with NEW_DETAILS_FILE.open(encoding="utf-8") as handle:
        details = json.load(handle)
    report_numbers = {family: set() for family in NEW_DEVICE_COUNTS}
    for entry in details.values():
        family = entry.get("family")
        if family in report_numbers and entry.get("report_number"):
            report_numbers[family].add(f"maude:{entry['report_number']}")
    real = [record for record in load_corpus() if not record.get("is_demo")]

    for family, expected in NEW_DEVICE_COUNTS.items():
        selected = [record for record in real if record["source_id"] in report_numbers[family]]
        assert len(selected) == expected, family
        assert all(len(record["description"]) >= 40 for record in selected)
        assert all(record["component_keywords"] for record in selected)

    def has_keyword(family: str, keyword: str) -> bool:
        ids = report_numbers[family]
        return any(
            keyword in record["component_keywords"]
            for record in real
            if record["source_id"] in ids
        )

    assert has_keyword("Defibrillator", "battery")
    assert has_keyword("Defibrillator", "high voltage")
    assert has_keyword("PulseOximeter", "spo2")
    assert has_keyword("Ventilator", "pressure")
