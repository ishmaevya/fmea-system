from datetime import date

import pytest

from apps.knowledge.models import FailureIncident

SEARCH_URL = "/api/knowledge-base/search/"


@pytest.mark.django_db
def test_search_requires_authentication(api_client):
    assert api_client.get(SEARCH_URL).status_code == 401


@pytest.mark.django_db
def test_search_returns_real_incident_with_sanitized_excerpt(api_client, engineer, make_incident):
    incident = make_incident(
        description=(
            "Report 1234567-2025-12345 (b)(4) dated 2025-01-02: the heater overheated "
            "during use and the device was returned for evaluation."
        ),
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(
        SEARCH_URL,
        {"component_code": "HEATER", "limit": 3},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 1
    assert data["total_incidents"] == 1

    result = data["results"][0]
    assert result["source_id"] == incident.source_id
    assert result["is_demo"] is False
    assert result["score"] > 0
    assert "heater" in result["matched_terms"]

    excerpt = result["rag_excerpt"]
    assert "heater" in excerpt.lower()
    assert "1234567-2025-12345" not in excerpt
    assert "(b)(4)" not in excerpt
    assert "2025-01-02" not in excerpt


@pytest.mark.django_db
def test_search_excludes_demo_incidents(api_client, engineer, make_incident):
    make_incident(
        source_id="demo:SUPP-999",
        is_demo=True,
        source_url="",
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER"})

    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 0
    assert data["total_incidents"] == 0


@pytest.mark.django_db
def test_search_clamps_limit_to_five(api_client, engineer, make_incident):
    for index in range(6):
        make_incident(
            source_id=f"maude:test-{index:04d}",
            device_name=f"Test Humidifier {index}",
            event_type=f"Event Type {index}",
            device_problem=f"Problem {index}",
            description=f"Unique heater issue description number {index}.",
            component_keywords=["heater"],
        )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER", "limit": 50})

    assert response.status_code == 200
    assert len(response.json()["results"]) == 5


@pytest.mark.django_db
def test_search_uses_hints_as_lexical_terms(api_client, engineer, make_incident):
    make_incident(
        description="The device stopped heating and the alarm did not sound.",
        component_keywords=[],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"hints": "alarm"})

    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 1
    assert "alarm" in data["results"][0]["matched_terms"]


@pytest.mark.django_db
def test_search_without_terms_returns_empty_result(api_client, engineer, make_incident):
    make_incident()
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL)

    assert response.status_code == 200
    data = response.json()
    assert data["count"] == 0
    assert data["total_incidents"] == FailureIncident.objects.filter(is_demo=False).count()


@pytest.mark.django_db
def test_search_prefers_diverse_component_relevant_event_types(api_client, engineer, make_incident):
    common = {
        "device_name": "Heater Cooler 3T System",
    }
    make_incident(
        source_id="maude:temp-1",
        event_type="Temperature Problem",
        device_problem="Temperature Problem",
        description="Temperature problem during operation.",
        component_keywords=["heater", "temperature control"],
        event_date=date(2025, 1, 5),
        **common,
    )
    make_incident(
        source_id="maude:temp-2",
        event_type="Temperature Problem",
        device_problem="Temperature Problem",
        description="Another temperature problem record.",
        component_keywords=["heater", "temperature control"],
        event_date=date(2025, 1, 4),
        **common,
    )
    make_incident(
        source_id="maude:leak-1",
        event_type="Leak/Splash",
        device_problem="Leak/Splash",
        description="Water leak from the housing.",
        component_keywords=["heater", "water"],
        event_date=date(2025, 1, 3),
        **common,
    )
    make_incident(
        source_id="maude:overheat-1",
        event_type="Excessive Heating",
        device_problem="Excessive Heating",
        description="The heater stayed on and the unit overheated.",
        component_keywords=["heater", "overheat"],
        event_date=date(2025, 1, 2),
        **common,
    )
    make_incident(
        source_id="maude:micro-1",
        event_type="Microbial Contamination of Device",
        device_problem="Microbial Contamination of Device",
        description="Microbial contamination issue.",
        component_keywords=["water", "contamination", "heater"],
        event_date=date(2025, 1, 6),
        **common,
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER", "limit": 3})

    assert response.status_code == 200
    results = response.json()["results"]
    event_types = [result["event_type"] for result in results]

    assert event_types.count("Temperature Problem") == 1
    assert "Leak/Splash" in event_types
    assert "Excessive Heating" in event_types
    assert "Microbial Contamination of Device" not in event_types


@pytest.mark.django_db
def test_search_deduplicates_clustered_incidents(api_client, engineer, make_incident):
    make_incident(
        source_id="maude:mr850-1",
        device_name="MR850 Respiratory Humidifier",
        event_type="No Audible Alarm",
        device_problem="No Audible Alarm",
        description="A distributor in Texas reported the audible alarm was not functioning.",
        component_keywords=["alarm"],
    )
    make_incident(
        source_id="maude:mr850-2",
        device_name="MR850 Respiratory Humidifier",
        event_type="No Audible Alarm",
        device_problem="No Audible Alarm",
        description="A distributor in Ohio reported the audible alarm was not functioning.",
        component_keywords=["alarm"],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "PANEL", "limit": 5})

    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 1


@pytest.mark.django_db
def test_search_translates_russian_hints(api_client, engineer, make_incident):
    make_incident(
        source_id="maude:heater-ru",
        description="The heater overheated during operation.",
        component_keywords=["heater"],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"hints": "перегрев нагревателя"})

    assert response.status_code == 200
    assert response.json()["count"] >= 1


@pytest.mark.django_db
def test_search_allows_at_most_two_incidents_per_event_type(api_client, engineer, make_incident):
    for index in range(3):
        make_incident(
            source_id=f"maude:alarm-{index}",
            device_name=f"Alarm Humidifier {index}",
            event_type="No Audible Alarm",
            device_problem="No Audible Alarm",
            description=f"Distinct report {index} about a missing audible alarm.",
            component_keywords=["alarm"],
            event_date=date(2026, 1, index + 1),
        )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "PANEL", "limit": 5})

    assert response.status_code == 200
    results = response.json()["results"]
    assert len(results) == 2
    assert all(result["event_type"] == "No Audible Alarm" for result in results)


@pytest.mark.django_db
def test_search_rejects_preferred_event_without_text_match(api_client, engineer, make_incident):
    make_incident(
        source_id="maude:preferred-only",
        event_type="Insufficient Heating",
        device_problem="Insufficient Heating",
        description="The device was returned for evaluation.",
        component_keywords=["bracket"],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER"})

    assert response.status_code == 200
    assert response.json()["count"] == 0


@pytest.mark.django_db
def test_search_excerpt_hides_device_and_manufacturer_names(api_client, engineer, make_incident):
    make_incident(
        source_id="maude:brand-leak",
        device_name="Hudson RCI HUD42500",
        manufacturer="Medline Industries, LP",
        event_type="Overheating",
        device_problem="Overheating",
        description=("The HUD42500 heater melted and Hudson RCI reported the failure to Medline."),
        component_keywords=["heater"],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER"})

    assert response.status_code == 200
    excerpt = response.json()["results"][0]["rag_excerpt"].lower()
    assert "hud42500" not in excerpt
    assert "hudson" not in excerpt
    assert "medline" not in excerpt
    assert "heater" in excerpt


@pytest.mark.django_db
def test_search_ignores_device_name_only_matches(api_client, engineer, make_incident):
    make_incident(
        source_id="maude:device-only",
        device_name="Heater Cooler 3T System",
        event_type="Crack",
        device_problem="Crack",
        description="The device was returned for evaluation.",
        component_keywords=[],
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(SEARCH_URL, {"component_code": "HEATER"})

    assert response.status_code == 200
    assert response.json()["count"] == 0
