from datetime import date

import pytest
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.knowledge.models import FailureIncident


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def engineer(db):
    return User.objects.create_user(
        email="engineer@example.com",
        password="Pass12345!",
        role=User.Role.ENGINEER,
        full_name="Инженер",
        position="Инженер",
    )


@pytest.fixture
def make_incident(db):
    def factory(**overrides):
        data = {
            "source_id": "maude:test-0001",
            "device_name": "Test Respiratory Humidifier",
            "manufacturer": "Test Manufacturer",
            "event_type": "Overheat",
            "device_problem": "Overheat",
            "description": "The heater overheated during use.",
            "patient_effect": "No injury",
            "event_date": date(2025, 1, 1),
            "component_keywords": ["heater"],
            "source_url": "https://example.com/maude/test-0001",
            "is_demo": False,
        }
        data.update(overrides)
        return FailureIncident.objects.create(**data)

    return factory
