from rest_framework import serializers

from .models import FailureIncident


class FailureIncidentSearchSerializer(serializers.ModelSerializer):
    score = serializers.IntegerField(read_only=True)
    matched_terms = serializers.ListField(child=serializers.CharField(), read_only=True)
    rag_excerpt = serializers.CharField(read_only=True)

    class Meta:
        model = FailureIncident
        fields = [
            "id",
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
            "score",
            "matched_terms",
            "rag_excerpt",
        ]
