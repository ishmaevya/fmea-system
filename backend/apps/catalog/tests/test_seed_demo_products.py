from io import StringIO

import pytest
from django.core.management import call_command

from apps.catalog.models import Component, MedicalProduct
from apps.fmea.models import FMEAItem, FMEARevision, RevisionStatus, RiskDependency

EXPECTED = {
    "VENT-001": ("Аппарат респираторной поддержки", 10, 18, 14),
    "DEFIB-001": ("Дефибриллятор-монитор", 11, 16, 14),
    "PULSE-001": ("Пульсоксиметр", 8, 14, 13),
}


@pytest.mark.django_db
def test_seed_demo_adds_anonymized_products_with_fmea_data():
    call_command("seed_demo", stdout=StringIO())

    for code, (name, components_count, items_count, deps_count) in EXPECTED.items():
        product = MedicalProduct.objects.get(code=code)
        assert product.name == name
        assert "демо" not in product.name.lower()
        assert not product.variants.exists()

        revision = FMEARevision.objects.get(product=product, version="1.0")
        assert revision.status == RevisionStatus.DRAFT
        assert revision.variant is None

        assert Component.objects.filter(product=product).count() == components_count
        items = FMEAItem.objects.filter(revision=revision)
        assert items.count() == items_count
        assert all(item.component.product_id == product.pk for item in items)
        assert RiskDependency.objects.filter(revision=revision).count() == deps_count


@pytest.mark.django_db
def test_seed_demo_products_are_idempotent():
    call_command("seed_demo", stdout=StringIO())
    call_command("seed_demo", stdout=StringIO())

    assert MedicalProduct.objects.filter(code__in=EXPECTED).count() == len(EXPECTED)
    for code, (_, components_count, items_count, deps_count) in EXPECTED.items():
        product = MedicalProduct.objects.get(code=code)
        revision = FMEARevision.objects.get(product=product, version="1.0")
        assert Component.objects.filter(product=product).count() == components_count
        assert FMEAItem.objects.filter(revision=revision).count() == items_count
        assert RiskDependency.objects.filter(revision=revision).count() == deps_count
