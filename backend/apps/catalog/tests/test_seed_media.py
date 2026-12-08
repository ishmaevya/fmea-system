from io import StringIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalog.models import MedicalProduct
from apps.fmea.attachments import save_attachment
from apps.fmea.models import Attachment


@pytest.fixture(autouse=True)
def in_memory_storage(settings):
    settings.STORAGES = {
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
        "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
    }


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
def product(engineer):
    return MedicalProduct.objects.create(
        code="HUM-001",
        name="Увлажнитель дыхательных смесей",
        manufacturer="",
        created_by=engineer,
    )


@pytest.mark.django_db
def test_product_exposes_primary_image_url(api_client, engineer, product):
    save_attachment(
        file=SimpleUploadedFile("photo.jpg", b"jpeg-bytes", content_type="image/jpeg"),
        user=engineer,
        product=product,
    )
    api_client.force_authenticate(engineer)

    response = api_client.get(f"/api/products/{product.pk}/")

    assert response.status_code == 200
    assert response.json()["primary_image_url"]


@pytest.mark.django_db
def test_product_without_image_returns_null(api_client, engineer, product):
    api_client.force_authenticate(engineer)

    response = api_client.get(f"/api/products/{product.pk}/")

    assert response.status_code == 200
    assert response.json()["primary_image_url"] is None


@pytest.mark.django_db
def test_seed_demo_attaches_product_images_idempotently():
    call_command("seed_demo", stdout=StringIO())
    call_command("seed_demo", stdout=StringIO())

    humidifier = MedicalProduct.objects.get(code="HUM-001")
    pump = MedicalProduct.objects.get(code="DEMO-PUMP-001")

    assert (
        Attachment.objects.filter(
            product=humidifier,
            original_name="HUM-001.jpg",
            content_type="image/jpeg",
        ).count()
        == 1
    )
    assert (
        Attachment.objects.filter(
            product=pump,
            original_name="DEMO-PUMP-001.jpg",
            content_type="image/jpeg",
        ).count()
        == 1
    )
