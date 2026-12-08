import json
from pathlib import Path

from django.core.management.base import BaseCommand

from apps.knowledge.models import FailureIncident


class Command(BaseCommand):
    help = "Import MAUDE/demo incidents from JSON file"

    def add_arguments(self, parser):
        parser.add_argument("--file", type=str, default="")
        parser.add_argument("--dry-run", action="store_true")

    def handle(self, *args, **options):
        file_path = options.get("file") or str(
            Path(__file__).resolve().parents[2] / "data" / "maude_incidents.json"
        )
        dry_run = options.get("dry_run", False)

        with open(file_path, encoding="utf-8") as f:
            payload = json.load(f)

        incidents = payload.get("incidents", [])
        created = 0
        updated = 0
        for row in incidents:
            source_id = row["source_id"]
            if "SUPP-" in source_id and not row.get("is_demo", False):
                self.stdout.write(self.style.WARNING(f"Skip non-demo SUPP id: {source_id}"))
                continue
            defaults = {
                "device_name": row.get("device_name", ""),
                "manufacturer": row.get("manufacturer", ""),
                "event_type": row.get("event_type", ""),
                "device_problem": row.get("device_problem", ""),
                "description": row.get("description", ""),
                "patient_effect": row.get("patient_effect", ""),
                "event_date": row.get("event_date") or None,
                "component_keywords": row.get("component_keywords", []),
                "source_url": row.get("source_url", ""),
                "is_demo": bool(row.get("is_demo", False)),
            }
            if dry_run:
                self.stdout.write(f"Would upsert: {source_id}")
                continue
            _, was_created = FailureIncident.objects.update_or_create(
                source_id=source_id, defaults=defaults
            )
            if was_created:
                created += 1
            else:
                updated += 1
        self.stdout.write(self.style.SUCCESS(f"Imported. created={created}, updated={updated}"))
