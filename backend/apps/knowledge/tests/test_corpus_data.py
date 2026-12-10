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

    assert len(real) == 107
    assert len(demo) == 9
    assert len(records) == 116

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
