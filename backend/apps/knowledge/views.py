import json
import re
from datetime import date
from pathlib import Path

from django.db.models import Q
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import FailureIncident
from .serializers import FailureIncidentSearchSerializer

ALIASES_FILE = Path(__file__).resolve().parent / "data" / "component_aliases.json"


def _load_aliases() -> dict[str, list[str]]:
    try:
        with ALIASES_FILE.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def _normalize(text: str) -> str:
    return (text or "").strip().lower()


def _make_excerpt(incident: FailureIncident) -> str:
    text = f"{incident.device_problem}. {incident.description or ''}"
    text = re.sub(r"\d{6,}-\d{4,}-\d{5,}", "", text)
    text = re.sub(r"\(b\)\([^)]*\)", "", text)
    text = re.sub(r"\d{4}-\d{2}-\d{2}", "", text)
    text = " ".join(text.split())
    return text[:240].strip()


class IncidentSearchView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        component_code = _normalize(request.query_params.get("component_code", ""))
        component_name = _normalize(request.query_params.get("component_name", ""))
        component_type = _normalize(request.query_params.get("component_type", ""))
        component_description = _normalize(request.query_params.get("component_description", ""))
        hints = _normalize(request.query_params.get("hints", ""))
        try:
            limit = int(request.query_params.get("limit", 3))
        except ValueError:
            limit = 3
        limit = max(1, min(limit, 5))

        aliases = _load_aliases()
        terms = set()
        if component_code and component_code.upper() in aliases:
            terms.update([t.lower() for t in aliases[component_code.upper()]])
        for raw in [component_name, component_type, component_description, hints]:
            if raw:
                for part in re.split(r"[\s,;:/\\|]+", raw):
                    p = part.strip().lower()
                    if len(p) >= 3:
                        terms.add(p)

        qs = FailureIncident.objects.filter(is_demo=False)
        incidents = list(qs)

        scored = []
        for inc in incidents:
            score = 0
            matched = set()
            inc_keywords = [_normalize(x) for x in (inc.component_keywords or [])]
            inc_text = " ".join(
                [
                    _normalize(inc.description),
                    _normalize(inc.device_problem),
                    _normalize(inc.event_type),
                    _normalize(inc.device_name),
                ]
            )

            keyword_overlap = False
            for t in terms:
                if any(t in kw or kw in t for kw in inc_keywords):
                    keyword_overlap = True
                    matched.add(t)
            if keyword_overlap:
                score += 10
                extra = 0
                for t in terms:
                    if any(t in kw or kw in t for kw in inc_keywords):
                        extra += 1
                if extra > 1:
                    score += min((extra - 1) * 2, 10)

            hint_hits = 0
            for t in terms:
                if t in inc_text:
                    matched.add(t)
                    hint_hits += 1
            if hint_hits:
                score += min(hint_hits * 5, 15)

            if component_type and component_type in _normalize(inc.event_type) + " " + _normalize(
                inc.device_problem
            ) + " " + _normalize(inc.description):
                score += 3

            if score > 0:
                scored.append((score, inc, sorted(matched)))

        if scored:
            scored.sort(
                key=lambda x: (x[0], x[1].event_date or date.min),
                reverse=True,
            )
            top = scored[:limit]
        elif terms:
            fallback_q = Q()
            for term in terms:
                fallback_q |= (
                    Q(device_problem__icontains=term)
                    | Q(description__icontains=term)
                    | Q(device_name__icontains=term)
                )
            top = [(1, inc, []) for inc in qs.filter(fallback_q).distinct()[:limit]]
        else:
            top = []

        results = []
        for score, inc, matched in top:
            data = FailureIncidentSearchSerializer(inc).data
            data["score"] = score
            data["matched_terms"] = matched
            data["rag_excerpt"] = _make_excerpt(inc)
            results.append(data)

        return Response(
            {
                "count": len(results),
                "total_incidents": qs.count(),
                "results": results,
            }
        )
