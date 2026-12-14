import json
import re
from collections import Counter
from datetime import date
from pathlib import Path

from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import FailureIncident
from .serializers import FailureIncidentSearchSerializer

DATA_DIR = Path(__file__).resolve().parent / "data"
ALIASES_FILE = DATA_DIR / "component_aliases.json"
EVENT_WEIGHTS_FILE = DATA_DIR / "component_event_weights.json"
TERM_TRANSLATIONS_FILE = DATA_DIR / "term_translations.json"

# At most two incidents of the same event type may enter one RAG context.
MAX_PER_EVENT_TYPE = 2

# Corporate words that are too generic to be treated as a device brand.
GENERIC_NAME_WORDS = {
    "adult",
    "and",
    "breathing",
    "cannula",
    "circuit",
    "company",
    "corp",
    "corporation",
    "device",
    "direct",
    "dual",
    "for",
    "gmbh",
    "healthcare",
    "heated",
    "humidifier",
    "inc",
    "industries",
    "infant",
    "interface",
    "kg",
    "kgaa",
    "kit",
    "ltd",
    "medical",
    "nasal",
    "of",
    "patient",
    "respiratory",
    "set",
    "single",
    "system",
    "the",
    "use",
    "with",
}


def _load_json(path: Path, default):
    try:
        with path.open("r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def _load_aliases() -> dict[str, list[str]]:
    return _load_json(ALIASES_FILE, {})


def _load_event_weights() -> dict[str, list[str]]:
    return _load_json(EVENT_WEIGHTS_FILE, {})


def _load_term_translations() -> dict[str, str]:
    return _load_json(TERM_TRANSLATIONS_FILE, {})


def _normalize(text: str) -> str:
    return (text or "").strip().lower().replace("ё", "е")


def _normalize_text(text: str) -> str:
    text = re.sub(r"[^a-zа-я0-9]+", " ", _normalize(text))
    return " ".join(text.split())


def _phrase_pattern(term: str) -> re.Pattern[str]:
    return re.compile(rf"(?<![a-zа-я0-9]){re.escape(term)}(?![a-zа-я0-9])")


def _build_patterns(terms: set[str]) -> dict[str, re.Pattern[str]]:
    return {term: _phrase_pattern(term) for term in terms if term}


def _match_terms(text: str, patterns: dict[str, re.Pattern[str]]) -> set[str]:
    return {term for term, pattern in patterns.items() if pattern.search(text)}


def _strip_device_name(text: str, device_name: str) -> str:
    normalized_device = _normalize_text(device_name)
    if normalized_device:
        text = text.replace(normalized_device, " ")
    return " ".join(text.split())


def _split_terms(raw: str) -> set[str]:
    terms = set()
    for part in re.split(r"[\s,;:/\\|]+", _normalize(raw)):
        normalized = _normalize_text(part)
        if len(normalized) >= 3:
            terms.add(normalized)
    return terms


def _apply_translations(
    terms: set[str],
    translations: dict[str, str],
) -> set[str]:
    expanded = set(terms)
    for term in list(terms):
        for ru_stem, en_term in translations.items():
            if ru_stem and term.startswith(ru_stem):
                normalized = _normalize_text(en_term)
                if normalized:
                    expanded.add(normalized)
    return expanded


def _collect_query_terms(
    component_code: str,
    component_name: str,
    component_type: str,
    component_description: str,
    aliases: dict[str, list[str]],
    translations: dict[str, str],
) -> set[str]:
    terms: set[str] = set()

    if component_code and component_code.upper() in aliases:
        for alias in aliases[component_code.upper()]:
            normalized = _normalize_text(alias)
            if normalized:
                terms.add(normalized)

    for raw in (component_name, component_type, component_description):
        terms.update(_split_terms(raw))

    terms = _apply_translations(terms, translations)
    return terms


def _event_type_key(incident: FailureIncident) -> str:
    primary = (incident.event_type or "").split(";")[0]
    return _normalize_text(primary)


def _score_incident(
    incident: FailureIncident,
    term_patterns: dict[str, re.Pattern[str]],
    hint_patterns: dict[str, re.Pattern[str]],
    preferred_event_patterns: dict[str, re.Pattern[str]],
) -> tuple[int, list[str]] | None:
    matched: set[str] = set()
    score = 0
    has_text_match = False

    keyword_text = " ".join(
        _normalize_text(keyword) for keyword in (incident.component_keywords or [])
    )
    keyword_hits = _match_terms(keyword_text, term_patterns)
    if keyword_hits:
        has_text_match = True
        score += min(len(keyword_hits) * 8, 24)
        matched.update(keyword_hits)

    narrative = _normalize_text(
        " ".join(
            [
                incident.description or "",
                incident.device_problem or "",
                incident.event_type or "",
                incident.patient_effect or "",
            ]
        )
    )
    narrative = _strip_device_name(narrative, incident.device_name or "")
    narrative_hits = _match_terms(narrative, term_patterns)
    if narrative_hits:
        has_text_match = True
        score += min(len(narrative_hits) * 4, 12)
        matched.update(narrative_hits)

    hint_hits = _match_terms(narrative, hint_patterns) | _match_terms(keyword_text, hint_patterns)
    if hint_hits:
        has_text_match = True
        score += min(len(hint_hits) * 6, 12)
        matched.update(hint_hits)

    event_text = _normalize_text(incident.event_type or "")
    if preferred_event_patterns and _match_terms(event_text, preferred_event_patterns):
        score += 6

    # A preferred event type alone is not enough: the incident must also share
    # at least one actual word with the component or the engineer's hints.
    if score <= 0 or not has_text_match:
        return None

    return score, sorted(matched)


def _cluster_signature(incident: FailureIncident) -> tuple[str, str, str]:
    return (
        _normalize_text(incident.device_name or ""),
        _normalize_text(incident.event_type or ""),
        _normalize_text(incident.device_problem or ""),
    )


def _text_signature(incident: FailureIncident) -> str:
    base = f"{incident.device_problem or ''} {incident.description or ''}"
    return _normalize_text(base)[:120]


def _select_diverse(
    scored: list[tuple[int, FailureIncident, list[str]]],
    limit: int,
) -> list[tuple[int, FailureIncident, list[str]]]:
    scored.sort(
        key=lambda item: (item[0], item[1].event_date or date.min),
        reverse=True,
    )

    selected: list[tuple[int, FailureIncident, list[str]]] = []
    event_type_counts: Counter[str] = Counter()
    used_cluster_signatures: set[tuple[str, str, str]] = set()
    used_text_signatures: set[str] = set()

    for item in scored:
        if len(selected) >= limit:
            break
        incident = item[1]
        event_type = _event_type_key(incident)
        cluster_sig = _cluster_signature(incident)
        text_sig = _text_signature(incident)
        if event_type_counts[event_type] >= MAX_PER_EVENT_TYPE:
            continue
        if cluster_sig in used_cluster_signatures:
            continue
        if text_sig and text_sig in used_text_signatures:
            continue
        selected.append(item)
        event_type_counts[event_type] += 1
        used_cluster_signatures.add(cluster_sig)
        if text_sig:
            used_text_signatures.add(text_sig)

    return selected


MENTION_EDGE = r"[A-Za-zÀ-ÿА-Яа-яЁё0-9]"


def _strip_mention(text: str, value: str) -> str:
    value = (value or "").strip()
    if not value:
        return text
    pattern = rf"(?<!{MENTION_EDGE}){re.escape(value)}(?!{MENTION_EDGE})"
    return re.sub(pattern, " ", text, flags=re.IGNORECASE)


def _make_excerpt(incident: FailureIncident) -> str:
    text = f"{incident.device_problem}. {incident.description or ''}"
    text = re.sub(r"\d{6,}-\d{4,}-\d{5,}", "", text)
    text = re.sub(r"\(b\)\([^)]*\)", "", text)
    text = re.sub(r"\d{4}-\d{2}-\d{2}", "", text)

    # The excerpt is shown to the model and the engineer, so brand, model,
    # manufacturer and device names must not leak into it.
    text = _strip_mention(text, incident.device_name or "")
    text = _strip_mention(text, incident.manufacturer or "")

    names = f"{incident.device_name or ''} {incident.manufacturer or ''}"
    for token in re.findall(r"[A-Za-zÀ-ÿА-Яа-яЁё0-9&]+", names):
        lean = token.strip("&")
        if len(lean) < 3:
            continue
        if any(character.isdigit() for character in lean):
            text = _strip_mention(text, lean)
            continue
        if lean.lower() in GENERIC_NAME_WORDS:
            continue
        if lean.isupper() or lean.istitle():
            text = _strip_mention(text, lean)

    text = re.sub(r"\s+([,.;:!?])", r"\1", text)
    text = " ".join(text.split())
    excerpt = text[:240].strip(" .,;:-")
    if excerpt:
        return excerpt
    return _normalize_text(incident.event_type or incident.device_problem or "")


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
        event_weights = _load_event_weights()
        translations = _load_term_translations()

        terms = _collect_query_terms(
            component_code,
            component_name,
            component_type,
            component_description,
            aliases,
            translations,
        )
        hint_terms = _split_terms(hints)
        hint_terms = _apply_translations(hint_terms, translations)
        preferred_events = {
            _normalize_text(event)
            for event in event_weights.get(component_code.upper(), [])
            if _normalize_text(event)
        }

        term_patterns = _build_patterns(terms)
        hint_patterns = _build_patterns(hint_terms)
        preferred_event_patterns = _build_patterns(preferred_events)

        qs = FailureIncident.objects.filter(is_demo=False)
        scored = []
        for incident in qs:
            result = _score_incident(
                incident,
                term_patterns,
                hint_patterns,
                preferred_event_patterns,
            )
            if result is not None:
                score, matched = result
                scored.append((score, incident, matched))

        top = _select_diverse(scored, limit) if (terms or hint_terms) else []

        results = []
        for score, incident, matched in top:
            data = FailureIncidentSearchSerializer(incident).data
            data["score"] = score
            data["matched_terms"] = matched
            data["rag_excerpt"] = _make_excerpt(incident)
            results.append(data)

        return Response(
            {
                "count": len(results),
                "total_incidents": qs.count(),
                "results": results,
            }
        )
