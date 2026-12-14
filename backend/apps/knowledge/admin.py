from django.contrib import admin

from .models import FailureIncident


@admin.register(FailureIncident)
class FailureIncidentAdmin(admin.ModelAdmin):
    list_display = (
        "source_id",
        "device_name",
        "manufacturer",
        "event_type",
        "event_date",
        "is_demo",
    )
    search_fields = ("source_id", "device_name", "manufacturer", "device_problem", "description")
    list_filter = ("is_demo", "event_date")
    readonly_fields = (
        "source_id",
        "device_name",
        "manufacturer",
        "event_type",
        "device_problem",
        "description",
        "patient_effect",
        "event_date",
        "component_keywords",
        "source_url",
        "is_demo",
        "created_at",
        "updated_at",
    )
