from collections import Counter
from io import StringIO
from pathlib import Path

import pytest
from django.core.management import call_command

SEARCH_URL = "/api/knowledge-base/search/"
CORPUS_FILE = Path(__file__).resolve().parents[1] / "data" / "maude_incidents.json"


@pytest.fixture
def real_corpus(db):
    call_command("import_incidents", "--file", str(CORPUS_FILE), stdout=StringIO())


def primary_event(result: dict) -> str:
    return (result.get("event_type") or "").split(";")[0].strip().lower()


@pytest.mark.django_db
def test_real_corpus_search_for_bu_returns_alarms(api_client, engineer, real_corpus):
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "BU", "limit": 3})

    assert response.status_code == 200
    results = response.json()["results"]
    assert results
    assert any(
        "alarm" in f"{result['event_type']} {result['device_problem']}".lower()
        for result in results
    )
    assert all(result["is_demo"] is False for result in results)
    assert all("mdrfoi__id=" in result["source_url"] for result in results)
    assert all("pump" not in result["component_keywords"] for result in results)
    assert max(Counter(primary_event(result) for result in results).values()) <= 2


@pytest.mark.django_db
def test_real_corpus_search_for_heater_returns_thermal_failure(api_client, engineer, real_corpus):
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER", "limit": 3})

    assert response.status_code == 200
    results = response.json()["results"]
    assert results
    assert any(
        "overheat"
        in f"{result['event_type']} {result['device_problem']} {result['rag_excerpt']}".lower()
        or "melt"
        in f"{result['event_type']} {result['device_problem']} {result['rag_excerpt']}".lower()
        for result in results
    )
