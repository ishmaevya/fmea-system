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


def search(api_client, engineer, component_code: str, component_name: str) -> list[dict]:
    api_client.force_authenticate(engineer)
    response = api_client.get(
        SEARCH_URL,
        {
            "component_code": component_code,
            "component_name": component_name,
            "limit": 3,
        },
    )
    assert response.status_code == 200
    return response.json()["results"]


@pytest.mark.django_db
def test_real_corpus_search_for_defib_battery_returns_power_failures(
    api_client, engineer, real_corpus
):
    results = search(api_client, engineer, "BATT", "Аккумуляторная батарея")

    assert results
    assert all(result["is_demo"] is False for result in results)
    assert any(
        "battery" in " ".join(result["component_keywords"]).lower()
        for result in results
    )


@pytest.mark.django_db
def test_real_corpus_search_for_defib_pads_returns_electrode_contacts(
    api_client, engineer, real_corpus
):
    results = search(api_client, engineer, "PADS", "Электроды дефибрилляции")

    assert results
    assert any(
        "electrode" in " ".join(result["component_keywords"]).lower()
        for result in results
    )


@pytest.mark.django_db
def test_real_corpus_search_for_pulse_sensor_returns_spo2_readings(
    api_client, engineer, real_corpus
):
    results = search(api_client, engineer, "SENSOR", "Датчик SpO2")

    assert results
    assert any(
        "spo2" in " ".join(result["component_keywords"]).lower()
        for result in results
    )


@pytest.mark.django_db
def test_real_corpus_search_for_vent_flow_returns_pressure_failures(
    api_client, engineer, real_corpus
):
    results = search(api_client, engineer, "FLOW", "Генератор потока и клапан давления")

    assert results
    assert any(
        "pressure" in " ".join(result["component_keywords"]).lower()
        or "flow" in " ".join(result["component_keywords"]).lower()
        for result in results
    )


@pytest.mark.django_db
def test_real_corpus_search_for_vent_hum_returns_humidification_failures(
    api_client, engineer, real_corpus
):
    results = search(api_client, engineer, "HUM", "Модуль подогрева и увлажнения")

    assert results
    assert any(
        "humidification" in " ".join(result["component_keywords"]).lower()
        or "water" in " ".join(result["component_keywords"]).lower()
        for result in results
    )
