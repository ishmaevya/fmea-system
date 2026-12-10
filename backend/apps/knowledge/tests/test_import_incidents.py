import json
from io import StringIO

import pytest
from django.core.management import call_command

from apps.knowledge.models import FailureIncident


def write_incidents(path):
    payload = {
        "incidents": [
            {
                "source_id": "maude:9611451-2026-03092",
                "device_name": "MR850 Respiratory Humidifier",
                "manufacturer": "Fisher & Paykel Healthcare Ltd",
                "event_type": "No Audible Alarm",
                "device_problem": "No Audible Alarm",
                "description": "The audible alarm was not functioning.",
                "patient_effect": "No Clinical Signs, Symptoms or Conditions",
                "event_date": "2026-10-27",
                "component_keywords": ["alarm", "control unit"],
                "source_url": "https://example.com/maude/9611451-2026-03092",
                "is_demo": False,
            },
            {
                "source_id": "demo:SUPP-001",
                "device_name": "Demo Humidifier",
                "manufacturer": "",
                "event_type": "Leak",
                "device_problem": "Leak",
                "description": "Supplemented demo row.",
                "patient_effect": "",
                "event_date": "2025-01-01",
                "component_keywords": ["chamber"],
                "source_url": "",
                "is_demo": True,
            },
            {
                "source_id": "demo:SUPP-002",
                "device_name": "Inconsistent Row",
                "manufacturer": "",
                "event_type": "Leak",
                "device_problem": "Leak",
                "description": "SUPP row without is_demo flag must be skipped.",
                "patient_effect": "",
                "event_date": "2025-01-01",
                "component_keywords": ["chamber"],
                "source_url": "",
                "is_demo": False,
            },
        ]
    }
    path.write_text(json.dumps(payload), encoding="utf-8")


@pytest.mark.django_db
def test_import_incidents_creates_rows_and_skips_non_demo_supp(tmp_path):
    file_path = tmp_path / "incidents.json"
    write_incidents(file_path)

    call_command("import_incidents", "--file", str(file_path), stdout=StringIO())

    assert FailureIncident.objects.count() == 2
    assert FailureIncident.objects.filter(source_id="demo:SUPP-002").exists() is False
    assert FailureIncident.objects.filter(source_id="demo:SUPP-001", is_demo=True).exists()


@pytest.mark.django_db
def test_import_incidents_is_idempotent(tmp_path):
    file_path = tmp_path / "incidents.json"
    write_incidents(file_path)

    call_command("import_incidents", "--file", str(file_path), stdout=StringIO())
    call_command("import_incidents", "--file", str(file_path), stdout=StringIO())

    assert FailureIncident.objects.count() == 2
    assert FailureIncident.objects.filter(source_id="maude:9611451-2026-03092").count() == 1


@pytest.mark.django_db
def test_import_incidents_dry_run_does_not_write(tmp_path):
    file_path = tmp_path / "incidents.json"
    write_incidents(file_path)

    call_command(
        "import_incidents",
        "--file",
        str(file_path),
        "--dry-run",
        stdout=StringIO(),
    )

    assert FailureIncident.objects.count() == 0


@pytest.mark.django_db
def test_import_incidents_prune_removes_stale_real_rows_only(tmp_path):
    file_path = tmp_path / "incidents.json"
    write_incidents(file_path)
    FailureIncident.objects.create(
        source_id="maude:stale-real",
        device_name="Stale device",
        event_type="Leak",
        device_problem="Leak",
        is_demo=False,
    )
    FailureIncident.objects.create(
        source_id="demo:SUPP-STALE",
        device_name="Stale demo",
        event_type="Leak",
        device_problem="Leak",
        is_demo=True,
    )

    call_command(
        "import_incidents",
        "--file",
        str(file_path),
        "--prune",
        stdout=StringIO(),
    )

    assert FailureIncident.objects.filter(source_id="maude:stale-real").exists() is False
    assert FailureIncident.objects.filter(source_id="demo:SUPP-STALE", is_demo=True).exists()
    assert FailureIncident.objects.filter(source_id="maude:9611451-2026-03092").exists()


@pytest.mark.django_db
def test_import_incidents_prune_dry_run_keeps_rows(tmp_path):
    file_path = tmp_path / "incidents.json"
    write_incidents(file_path)
    FailureIncident.objects.create(
        source_id="maude:stale-real",
        device_name="Stale device",
        event_type="Leak",
        device_problem="Leak",
        is_demo=False,
    )

    call_command(
        "import_incidents",
        "--file",
        str(file_path),
        "--prune",
        "--dry-run",
        stdout=StringIO(),
    )

    assert FailureIncident.objects.filter(source_id="maude:stale-real").exists()
