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
