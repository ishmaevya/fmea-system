#!/usr/bin/env python3
"""Build the FDA MAUDE incident corpus for the knowledge base.

The generated file is ``backend/apps/knowledge/data/maude_incidents.json``.
Everything needed for a reproducible build lives in this directory:

* ``openfda_humidifier_100.csv`` - curated MAUDE report keys and categories;
* ``maude_details.json`` - official detail-page fields fetched from accessdata.fda.gov;
* ``openfda_new_devices.csv``/``.json`` - openFDA reports for humidifiers and
  the three new products (VENT-001, DEFIB-001, PULSE-001);
* ``legacy_incidents.json`` - the original hand-reviewed real records;
* ``demo_incidents.json`` - demo ``SUPP-*`` records that must never be pruned.

Usage::

    python build_maude_corpus.py
    python build_maude_corpus.py --fetch         # refresh maude_details.json
    python build_maude_corpus.py --fetch-openfda # refresh openFDA reports

Both fetch flags require network access. Without them the checked-in source
files are used and the build is fully offline and reproducible.
"""

from __future__ import annotations

import argparse
import csv
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

SOURCE_DIR = Path(__file__).resolve().parent
DATA_DIR = SOURCE_DIR.parent
CORPUS_FILE = DATA_DIR / "maude_incidents.json"
CSV_FILE = SOURCE_DIR / "openfda_humidifier_100.csv"
DETAILS_FILE = SOURCE_DIR / "maude_details.json"
LEGACY_FILE = SOURCE_DIR / "legacy_incidents.json"
DEMO_FILE = SOURCE_DIR / "demo_incidents.json"
NEW_CSV_FILE = SOURCE_DIR / "openfda_new_devices.csv"
NEW_DETAILS_FILE = SOURCE_DIR / "openfda_new_devices.json"
NEW_DEVICE_LIMITS = {
    "Humidifier": 16,
    "Defibrillator": 12,
    "Ventilator": 12,
    "PulseOximeter": 12,
}

# Round-robin selection favours frequent event types. These reports are kept
# explicitly because they cover components that otherwise appear only in rare
# single-report groups (electrode impedance, alarm, signal processing).
PINNED_NEW_DEVICE_REPORTS = {
    "Defibrillator": ("1418596", "1187940"),
    "PulseOximeter": ("1052104",),
}

# Queries used by --fetch-openfda. A broad query plus targeted problem queries
# keeps the corpus diverse instead of collecting only the most frequent event.
OPENFDA_QUERIES = (
    ("Humidifier", "HUMIDIFIER, RESPIRATORY GAS", "", 30),
    ("Humidifier", "HUMIDIFIER, RESPIRATORY GAS", "Overheating of Device", 8),
    ("Humidifier", "HUMIDIFIER, RESPIRATORY GAS", "Leak/Splash", 8),
    ("Humidifier", "HUMIDIFIER, RESPIRATORY GAS", "Temperature Problem", 8),
    ("Humidifier", "RESPIRATORY HUMIDIFIER", "Melted", 6),
    ("Humidifier", "RESPIRATORY HUMIDIFIER", "No Audible Alarm", 6),
    ("Humidifier", "BREATHING CIRCUIT", "Restricted Flow rate", 6),
    ("Humidifier", "BREATHING CIRCUIT", "Contamination /Decontamination Problem", 6),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "", 40),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Battery Problem", 8),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Failure to Charge", 8),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Defibrillation/Stimulation Problem", 8),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Failure to Convert Rhythm", 6),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Loss of Power", 6),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "Device Displays Incorrect Message", 6),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "False Alarm", 6),
    ("Defibrillator", "DEFIBRILLATOR, EXTERNAL", "High impedance", 4),
    ("Ventilator", "CPAP", "", 30),
    ("Ventilator", "CPAP", "Increase in Pressure", 6),
    ("Ventilator", "CPAP", "Decrease in Pressure", 6),
    ("Ventilator", "CPAP", "No Flow", 6),
    ("Ventilator", "CPAP", "Leak/Splash", 6),
    ("Ventilator", "CPAP", "Disconnection", 6),
    ("Ventilator", "CPAP", "Device Alarm System", 6),
    ("Ventilator", "CPAP", "Circuit Failure", 6),
    ("Ventilator", "CPAP", "Pressure Problem", 6),
    ("PulseOximeter", "PULSE OXIMETER", "", 20),
    ("PulseOximeter", "PULSE OXIMETER", "High Readings", 8),
    ("PulseOximeter", "PULSE OXIMETER", "False Reading From Device Non-Compliance", 6),
    ("PulseOximeter", "PULSE OXIMETER", "Failure to Power Up", 6),
    ("PulseOximeter", "PULSE OXIMETER", "No Display/Image", 6),
    ("PulseOximeter", "PULSE OXIMETER", "Detachment Of Device Component", 6),
    ("PulseOximeter", "PULSE OXIMETER", "Device Alarm System", 6),
    ("PulseOximeter", "PULSE OXIMETER", "Low Readings", 8),
    ("PulseOximeter", "PULSE OXIMETER", "Failure to Read Input Signal", 4),
)

DETAIL_URL = (
    "https://www.accessdata.fda.gov/scripts/cdrh/cfdocs/cfmaude/detail.cfm?mdrfoi__id={key}"
)

# Records selected from the bulk MAUDE archive in addition to the curated CSV.
# The CSV does not contain enough sensor-connector and ventilation reports.
EXTRA_RECORDS = (
    ("24381598", "SENSOR_CONN"),
    ("24576489", "SENSOR_CONN"),
    ("24761167", "SENSOR_CONN"),
    ("50189413", "SENSOR_CONN"),
    ("25402909", "VENTS"),
    ("24231461", "VENTS"),
)

# Only these component words may end up in component_keywords. Keeping the list
# closed prevents branded or narrative-only words from leaking into RAG scoring.
COMPONENT_KEYWORDS = {
    "BU": ["control unit", "alarm", "speaker", "power", "electronics"],
    "PANEL": ["control panel", "display", "user interface", "button"],
    "HEATER": ["heater", "heating element", "overheat", "temperature"],
    "THERMOSTAT": ["thermostat", "thermal cutoff", "overtemperature protection"],
    "SENSOR_TH": ["temperature sensor", "humidity sensor", "sensor"],
    "SENSOR_CONN": ["sensor connector", "loose connection", "misconnection"],
    "CHAMBER": ["humidification chamber", "water chamber", "chamber", "seal", "leak"],
    "CHAMBER_BASE": ["chamber base", "seal"],
    "AUTOFILL": ["autofill", "water supply", "overfill", "clog"],
    "POWER_CABLE": ["power cable", "mains cable", "insulation", "electrical"],
    "HEATER_ADAPTER": ["heater adapter", "heater wire", "cable", "insulation damage"],
    "CIRCUIT": ["breathing circuit", "circuit", "tubing", "connector", "detachment"],
    "VENTS": ["vents", "ventilation", "filter", "airflow", "obstruction"],
    "BRACKET": ["bracket", "mount"],
    "THERMOMETER": ["thermometer", "temperature reading"],
    "HOUSING": ["housing", "enclosure", "liquid ingress", "mount"],
    "LIMIT_BTN": ["limit button", "mechanical"],
    "POWER_BTN": ["power button", "switch"],
    "TEST_CONN": ["test connector", "service port"],
    # Components of the three new products. Codes and tokens are shared with
    # backend/component_aliases.json so lexical RAG search can find them.
    "MIX": ["gas mixture", "mixture", "blend", "oxygen", "gas"],
    "FLOW": ["flow", "airflow", "obstruction", "blockage", "pressure", "cpap", "valve"],
    "HUM": ["humidification", "humidifier", "water", "condensate"],
    "HEAT": ["heat", "heating element", "insufficient heating", "overheat", "temperature"],
    "PAT": ["breathing circuit", "circuit", "tubing", "cannula", "connector", "detachment", "leak", "splash"],
    "GAS": ["gas", "gas line", "airflow", "connection", "disconnection"],
    "O2S": ["oxygen sensor", "oxygen", "o2", "sensor"],
    "PWR": ["power", "battery", "battery depletion", "charge", "charging", "power cable", "mains cable"],
    "CTRL": ["controller", "control panel", "display", "alarm", "audible", "software", "firmware", "operating system", "button"],
    "BODY": ["housing", "enclosure", "mount", "bracket", "crack", "break", "fracture"],
    "HV": ["high voltage", "defibrillation", "shock", "energy", "capacitor", "discharge"],
    "CAP": ["capacitor", "charge", "energy", "discharge"],
    "BATT": ["battery", "battery depletion", "battery failure", "power"],
    "CHARGE": ["charge", "charging", "battery"],
    "PADS": ["electrode", "electrodes", "pad", "pads", "contact", "impedance"],
    "ECG": ["ecg", "ekg", "rhythm", "electrocardiogram", "input signal", "signal artifact"],
    "LEADS": ["lead", "leads", "cable", "wire", "connector", "electrode"],
    "UI": ["display", "screen", "control panel", "user interface", "button"],
    "AUDIO": ["alarm", "audible", "prompt", "beep", "speaker"],
    "PRINT": ["printer", "print", "documentation"],
    "MOD": ["display", "screen", "controller", "software", "firmware"],
    "ALG": ["algorithm", "signal", "reading", "readings", "result", "spo2", "sensor"],
    "SENSOR": ["sensor", "probe", "oximeter", "spo2", "pulse"],
    "CABLE": ["cable", "wire", "connector", "lead", "leads", "detachment"],
    "ALARM": ["alarm", "audible", "prompt", "beep", "speaker"],
    "USB": ["usb", "data", "connection"],
    "DEVICE": ["device", "failure", "malfunction"],
}

# MAUDE problem code -> affected component(s).
CODE_COMPONENTS = {
    "1010": ["BU", "PANEL"],
    "1011": ["BU"],
    "1012": ["BU", "PANEL"],
    "1013": ["BU"],
    "1014": ["BU", "PANEL"],
    "1015": ["BU"],
    "1016": ["BU"],
    "1019": ["BU", "PANEL"],
    "1022": ["PANEL"],
    "2937": ["BU"],
    "2951": ["BU", "PANEL"],
    "1184": ["PANEL"],
    "1437": ["HEATER"],
    "4030": ["HEATER"],
    "3022": ["HEATER", "SENSOR_TH"],
    "1287": ["HEATER"],
    "1385": ["HEATER_ADAPTER", "POWER_CABLE"],
    "1262": ["POWER_CABLE", "HEATER_ADAPTER"],
    "1245": ["POWER_CABLE"],
    "1198": ["POWER_CABLE", "BU"],
    "4019": ["POWER_CABLE", "BU"],
    "1476": ["POWER_CABLE", "BU"],
    "1135": ["CHAMBER", "CIRCUIT"],
    "1250": ["CHAMBER", "CIRCUIT"],
    "1354": ["CHAMBER", "CIRCUIT"],
    "1504": ["CHAMBER", "CIRCUIT"],
    "2978": ["CHAMBER", "CIRCUIT"],
    "1069": ["CHAMBER"],
    "2526": ["CHAMBER"],
    "2976": ["CHAMBER"],
    "2946": ["CIRCUIT"],
    "4008": ["CIRCUIT"],
    "2907": ["CIRCUIT"],
    "1260": ["CIRCUIT"],
    "1171": ["CIRCUIT"],
    "4037": ["CIRCUIT", "SENSOR_CONN"],
    "2900": ["CIRCUIT", "SENSOR_CONN"],
    "1371": ["CIRCUIT", "SENSOR_CONN"],
    "1399": ["CIRCUIT", "SENSOR_CONN"],
    "2404": ["AUTOFILL"],
    "1065": ["AUTOFILL", "VENTS"],
    "1094": ["AUTOFILL", "VENTS"],
    "2182": ["AUTOFILL", "VENTS"],
    "1248": ["VENTS", "CIRCUIT"],
    "2991": ["VENTS", "CIRCUIT"],
    "2423": ["VENTS", "CIRCUIT"],
    "3273": ["VENTS"],
}

# Fallback for records whose detail page has no coded problem list.
TERM_COMPONENTS = (
    (r"overheat|excessive heat|temperature|insufficient heat", ["HEATER", "SENSOR_TH"]),
    (r"melt|fray|fire|electrical", ["POWER_CABLE", "HEATER_ADAPTER"]),
    (r"shutdown|power up|power", ["POWER_CABLE", "BU"]),
    (r"alarm", ["BU", "PANEL"]),
    (r"display|visual", ["PANEL"]),
    (r"crack|split|cut|torn|puncture|deform|dent|break|fracture", ["CHAMBER", "CIRCUIT"]),
    (r"fluid|blood leak|leak|splash", ["CHAMBER", "CIRCUIT"]),
    (r"connection|detach|disconnect|misconnect", ["CIRCUIT", "SENSOR_CONN"]),
    (r"obstruction|blockage|no flow|restricted flow", ["VENTS", "CIRCUIT"]),
    (r"overfill|autofill|water supply", ["AUTOFILL"]),
    (r"noise", ["VENTS"]),
)

# openFDA problem names mean different components on different devices: a
# "Break" is a patient-circuit fault on a ventilator but a lead or enclosure
# fault on a defibrillator. Family-specific mapping keeps new-device keywords
# out of the humidifier vocabulary and vice versa.
FAMILY_TERM_COMPONENTS = {
    "Defibrillator": (
        (r"\bbattery\b|low battery|premature discharge|\bpower\b|charging|\bcharge\b", ["BATT", "CHARGE"]),
        (r"capacitor|high voltage|defibrillat|stimulation|shock|energy|\bdischarge\b|convert rhythm|pacing", ["HV", "CAP"]),
        (r"electrode|pad|adhesive|impedance|contact", ["PADS"]),
        (r"ecg|ekg|electrocardi|rhythm|input signal|signal artifact|captur", ["ECG", "LEADS"]),
        (r"display|screen|message|interface|keying|self-activation", ["UI"]),
        (r"alarm|audible|prompt|beep", ["AUDIO"]),
        (r"printer|print|documentation", ["PRINT"]),
        (r"cable|wire|connector|lead|detachment|break|fracture|component|structural", ["LEADS", "BODY"]),
        (r"usb|data|connection", ["PRINT"]),
    ),
    "PulseOximeter": (
        (r"spo2|reading|readings|result|oximeter|probe|sensor|signal|artifact|non-compliance", ["SENSOR", "ALG"]),
        (r"display|image|screen|visual", ["MOD"]),
        (r"alarm|audible|prompt|beep", ["ALARM"]),
        (r"power|battery|charging|charge", ["PWR"]),
        (r"cable|connector|detachment|connection|lead|wire", ["CABLE"]),
        (r"usb|data|transfer", ["USB"]),
        (r"damage|broken|fracture|housing|drop", ["BODY"]),
    ),
    "Ventilator": (
        (r"pressure|cpap|volume|output|flow|obstruct|blockage|restricted|no flow", ["FLOW"]),
        (r"leak|splash|disconnect|circuit|hole in material|material split|crack|detachment", ["PAT", "GAS"]),
        (r"gas|mixture|blend|oxygen|o2", ["MIX", "O2S"]),
        (r"humid|water|condens|heat|temperature|contamination|foreign material", ["HUM", "HEAT"]),
        (r"alarm|audible|prompt|beep", ["CTRL"]),
        (r"power|shutdown|failure to power", ["PWR"]),
        (r"display|screen|message|interface|software|firmware|operating system|recalibrat|mechanical|design|structure", ["CTRL", "BODY"]),
        (r"fire|smoke|odor|degraded|device|failure", ["BODY"]),
    ),
}

FAMILY_FALLBACK_COMPONENTS = {
    "Defibrillator": "DEVICE",
    "PulseOximeter": "DEVICE",
    "Ventilator": "DEVICE",
}

MOJIBAKE = {
    "Ã¤": "ä",
    "Ã¶": "ö",
    "Ã¼": "ü",
    "ÃŸ": "ß",
    "Ã©": "é",
    "Ã¨": "è",
    "Ã¡": "á",
    "Ã³": "ó",
    "Ã±": "ñ",
    "Ã§": "ç",
    "Ã„": "Ä",
    "Ã–": "Ö",
    "Ãœ": "Ü",
    "Ã\x84": "Ä",
    "Ã\x96": "Ö",
    "Ã\x9c": "Ü",
    "â€™": "'",
    "â€œ": '"',
    "â€\x9d": '"',
    "â€“": "-",
    "â€”": "-",
    "Â¿": " ",
    "Â": " ",
    "\xbf": " ",
    "\ufeff": " ",
}

BRAND_MAP = {
    "HUDSON RCI": "Hudson RCI",
    "MEDLINE": "Medline",
    "HUDSON CONCHA NEPTUNE": "Hudson Concha Neptune",
    "FISHER & PAYKEL HEALTHCARE": "Fisher & Paykel Healthcare",
    "FISHER PAYKEL HEALTHCARE": "Fisher & Paykel Healthcare",
    "Fisher and Paykel Healthcare": "Fisher & Paykel Healthcare",
    "F&P EVAQUA 2": "F&P Evaqua 2",
    "F&P EVAQUA2": "F&P Evaqua 2",
    "VAPOTHERM": "Vapotherm",
    "VENTSTAR HELIX DUAL H N PLUS": "Ventstar Helix Dual H N Plus",
    "ADULT INSPIRATORY HEATED BREATHING CIRCUIT": "Adult inspiratory heated breathing circuit",
    "OPTIFLOW + ADULT NASAL CANNULA": "Optiflow+ adult nasal cannula",
    "NEPTUNE HEATED HUMIDIFIER,CONCHASMART": "Neptune heated humidifier, ConchaSmart",
    "HAMILTON-H900": "Hamilton-H900",
    "VYARIE MEDICAL": "VyAire Medical",
}

MANUFACTURER_MAP = {
    "FISHER & PAYKEL HEALTHCARE LTD": "Fisher & Paykel Healthcare Ltd",
    "FISHER PAYKEL HEALTHCARE LIMITED": "Fisher & Paykel Healthcare Limited",
    "MEDLINE INDUSTRIES LP": "Medline Industries, LP",
    "MEDLINE INDUSTRIES, LP": "Medline Industries, LP",
    "VAPOTHERM, INC.": "Vapotherm, Inc.",
    "VAPOTHERM, INC": "Vapotherm, Inc.",
    "HAMILTON MEDICAL AG": "Hamilton Medical AG",
    "DRÄGERWERK AG & CO. KGAA": "Drägerwerk AG & Co. KGaA",
    "DRÃ„GERWERK AG & CO. KGAA": "Drägerwerk AG & Co. KGaA",
    "VYARIE MEDICAL": "VyAire Medical",
    "TELEFLEX MEDICAL": "Teleflex Medical",
    "Fisher and Paykel Healthcare": "Fisher & Paykel Healthcare",
}

# Detail pages use singular labels for some reports.
DETAIL_LABELS = (
    "Model Number",
    "Catalog Number",
    "Medical Device Problem Code",
    "Medical Device Problem Codes",
    "Health Effect - Clinical Code",
    "Date of Event",
    "Type of Reportable Event",
    "Event or Problem Description",
    "Additional Manufacturer Narrative",
    "Search Alerts/Recalls",
    "Brand Name",
    "Common Device Name",
    "Manufacturer (Section D)",
    "Manufacturer Contact",
    "MDR Report Key",
    "Report Number",
    "Device Sequence Number",
    "Product Code",
    "Report Date (Section B)",
    "Initial Report FDA Received Date",
)


def load_incidents(path: Path) -> list[dict]:
    with path.open(encoding="utf-8") as handle:
        payload = json.load(handle)
    return payload.get("incidents", [])


def dedupe_sentences(text: str) -> str:
    parts = re.split(r"(?<=[.!?])\s+", text)
    seen: set[str] = set()
    unique: list[str] = []
    for part in parts:
        key = re.sub(r"\W+", "", part.lower())
        if key and key not in seen:
            seen.add(key)
            unique.append(part)
    return " ".join(unique)


def tidy(text: str) -> str:
    text = str(text or "")
    for bad, good in MOJIBAKE.items():
        text = text.replace(bad, good)
    text = re.sub(r"\((?:b|B)\)\s*\(6\)", "an undisclosed location", text)
    text = re.sub(r"\((?:b|B)\)\s*\(\d+\)", " ", text)
    text = re.sub(r"\b\d{4,}-\d{4,}-\d{5,}\b", " ", text)
    text = re.sub(r"\b\d{1,2}/\d{1,2}/\d{2,4}\b", " ", text)
    text = re.sub(r"\b\d{4}-\d{2}-\d{2}\b", " ", text)
    text = re.sub(r"\s+", " ", text).strip(" .,;:-")
    if len(text) > 700:
        cut = text[:700]
        end = max(cut.rfind(". "), cut.rfind("; "))
        text = cut[: end + 1] if end >= 320 else cut.rsplit(" ", 1)[0] + "…"
    if len(text) > 40:
        letters = [letter for letter in text if letter.isalpha()]
        if letters and sum(letter.isupper() for letter in letters) / len(letters) > 0.7:
            text = text[:1].upper() + text[1:].lower()
    return dedupe_sentences(text)


def ensure_period(text: str) -> str:
    text = text.strip()
    if not text:
        return text
    if text[-1] in "\"')]}":
        if text[-2:-1] not in ".!?…":
            text = text[:-1] + "." + text[-1]
    elif text[-1] not in ".!?…":
        text += "."
    return text


def normalize_known(value: str | None, mapping: dict[str, str]) -> str:
    value = tidy(value)
    if not value:
        return ""
    if value in mapping:
        return mapping[value]
    lowered = {key.lower(): item for key, item in mapping.items()}
    return lowered.get(value.lower(), value)


def parse_date(raw: str | None) -> str | None:
    raw = str(raw or "").strip()
    for fmt in ("%m/%d/%Y", "%Y-%m-%d", "%Y%m%d"):
        try:
            return datetime.strptime(raw, fmt).date().isoformat()
        except ValueError:
            pass
    return None


def problem_terms(entry: dict, fallback_raw: str = "") -> list[str]:
    raw = entry.get("problem_page") or fallback_raw or ""
    raw = re.sub(r"(?m)^\s*s\s*(?=\n|$)", "", raw)
    raw = re.sub(r"^\s*s\s+", "", raw, flags=re.I)
    terms: list[str] = []
    for part in re.split(r";", raw):
        part = re.sub(r"\s*\(\d+\)\s*$", "", part).strip()
        part = re.sub(r"^\s*s\s+", "", part, flags=re.I)
        part = re.sub(r"\s+", " ", part)
        if part and part not in terms:
            terms.append(part)
    return terms


def problem_codes(entry: dict) -> list[str]:
    codes: list[str] = []
    for part in re.split(r";", entry.get("problem_page") or ""):
        match = re.search(r"\((\d+)\)", part)
        if match and match.group(1) not in codes:
            codes.append(match.group(1))
    return codes


def keywords_for(entry: dict, terms: list[str], override: str | None = None) -> list[str]:
    components = [override] if override else []
    family = (entry.get("family") or "").strip()
    if not components and family in FAMILY_TERM_COMPONENTS:
        haystack = " ".join(terms).lower()
        for pattern, names in FAMILY_TERM_COMPONENTS[family]:
            if re.search(pattern, haystack):
                for name in names:
                    if name not in components:
                        components.append(name)
        if not components:
            fallback = FAMILY_FALLBACK_COMPONENTS.get(family, "DEVICE")
            components = list(COMPONENT_KEYWORDS[fallback])
    if not components:
        for code in problem_codes(entry):
            for name in CODE_COMPONENTS.get(code, []):
                if name not in components:
                    components.append(name)
    if not components:
        haystack = " ".join(terms).lower()
        for pattern, names in TERM_COMPONENTS:
            if re.search(pattern, haystack):
                for name in names:
                    if name not in components:
                        components.append(name)
    keywords: list[str] = []
    for name in components:
        for token in COMPONENT_KEYWORDS.get(name, []):
            if token not in keywords:
                keywords.append(token)
    if not keywords:
        # Real reports with an unrecognised problem still need a controlled
        # keyword so that validation and lexical search keep working.
        keywords = list(COMPONENT_KEYWORDS["DEVICE"])
    return keywords


def family_of(entry: dict, record: dict) -> str:
    model = (entry.get("model_page") or "").strip().upper()
    brand = (entry.get("brand_page") or record.get("device_name") or "").strip().upper()
    if model:
        match = re.match(r"^([A-Z]*\d+)", model)
        return (match.group(1) if match else model).lower()
    haystack = f"{model} {brand}"
    for token in (
        "BREATHING CIRCUIT",
        "EVAQUA",
        "MR850",
        "MR290",
        "MR810",
        "VAPOTHERM",
        "NEPTUNE",
        "HUDSON",
        "F&P 820",
    ):
        if token in haystack:
            return token.lower()
    return brand.lower() or "other"


def device_label(entry: dict) -> str:
    brand = normalize_known(entry.get("brand_page"), BRAND_MAP)
    model = tidy(entry.get("model_page"))
    if brand and model:
        if model.lower().startswith(brand.lower()):
            return model
        return f"{brand} {model}"
    return brand or model or tidy(entry.get("common_device")) or "Respiratory humidifier"


def fallback_description(entry: dict, terms: list[str]) -> str:
    label = device_label(entry)
    event = tidy(entry.get("event_page"))
    event_word = event.lower() if event else "adverse event"
    problem = "; ".join(term.lower() for term in terms) if terms else "device problem not specified"
    health = tidy(entry.get("health_page"))
    if health.lower().startswith("no clinical signs"):
        health_text = " No clinical signs or symptoms were reported."
    elif health:
        health_text = f" Reported health effect: {health}."
    else:
        health_text = ""
    return tidy(f"FDA MAUDE {event_word} report for {label}: {problem}.{health_text}")


def build_record(
    entry: dict,
    existing: dict | None = None,
    csv_text: str | None = None,
    csv_problems: str = "",
    override: str | None = None,
) -> dict | None:
    terms = problem_terms(entry, csv_problems)
    mdr_key = entry.get("mdr_key") or ""
    report_number = entry.get("report_number") or ""
    if not mdr_key or not report_number:
        return None

    if existing:
        candidates = [tidy(entry.get("description")), tidy(entry.get("narrative_extra"))]
        description = next((item for item in candidates if len(item) >= 40), "")
        if not description:
            description = fallback_description(entry, terms)
    else:
        candidates = [
            tidy(csv_text),
            tidy(entry.get("description")),
            tidy(entry.get("narrative_extra")),
        ]
        description = next((item for item in candidates if len(item) >= 40), "")
        if not description:
            description = fallback_description(entry, terms)
    description = ensure_period(description)

    event_type = "; ".join(terms) if terms else (existing or {}).get("event_type", "")
    if len(event_type) > 120:
        event_type = event_type[:117].rsplit(" ", 1)[0] + "..."
    device_problem = "; ".join(terms) if terms else (existing or {}).get("device_problem", "")
    if len(device_problem) > 255:
        device_problem = device_problem[:252].rsplit(" ", 1)[0] + "..."

    event_date = parse_date(entry.get("date_of_event")) or parse_date(entry.get("report_date"))
    if not event_date and existing:
        event_date = existing.get("event_date")

    manufacturer = normalize_known(entry.get("manufacturer_page"), MANUFACTURER_MAP)
    if not manufacturer and existing:
        manufacturer = normalize_known(existing.get("manufacturer"), MANUFACTURER_MAP)
    if not manufacturer:
        manufacturer = "Unknown Manufacturer"

    return {
        "source_id": f"maude:{report_number}",
        "device_name": device_label(entry),
        "manufacturer": manufacturer,
        "event_type": event_type,
        "device_problem": device_problem,
        "description": description,
        "patient_effect": tidy(entry.get("health_page")),
        "event_date": event_date,
        "component_keywords": keywords_for(entry, terms, override),
        "source_url": DETAIL_URL.format(key=mdr_key),
        "is_demo": False,
    }


def select_legacy(details_by_report: dict[str, dict]) -> list[dict]:
    legacy = load_incidents(LEGACY_FILE)
    built: list[tuple[dict, dict]] = []
    for record in legacy:
        report_number = record["source_id"].removeprefix("maude:")
        entry = details_by_report.get(report_number)
        if not entry:
            print(f"  ! no detail record for legacy {report_number}", file=sys.stderr)
            continue
        item = build_record(entry, existing=record)
        if item:
            built.append((item, entry))

    groups: dict[tuple[str, str], list[tuple[dict, dict]]] = defaultdict(list)
    for item, entry in built:
        terms = problem_terms(entry)
        primary = (
            terms[0].lower()
            if terms
            else (item.get("event_type") or "").split(";")[0].strip().lower()
        )
        groups[(family_of(entry, item), primary)].append((item, entry))

    selected: list[dict] = []
    dropped = 0
    for items in groups.values():
        items.sort(key=lambda pair: str(pair[0].get("event_date") or "0000-00-00"), reverse=True)
        selected.extend(item for item, _ in items[:2])
        dropped += max(0, len(items) - 2)
    print(f"  legacy: {len(built)} refreshed, {dropped} near-duplicates collapsed")
    return selected


def select_csv(details: dict[str, dict], existing_report_numbers: set[str]) -> list[dict]:
    with CSV_FILE.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))

    seen_signatures: set[str] = set()
    candidates: list[tuple[dict, dict]] = []
    skipped: Counter[str] = Counter()
    for row in rows:
        key = (row.get("report") or "").strip()
        entry = details.get(key)
        if not entry:
            skipped["no_details"] += 1
            continue
        if entry.get("report_number") in existing_report_numbers:
            skipped["already_in_corpus"] += 1
            continue
        haystack = " ".join(
            [
                entry.get("brand_page") or "",
                entry.get("model_page") or "",
                entry.get("manufacturer_page") or "",
            ]
        ).upper()
        if any(token in haystack for token in ("AQUAPAK", "6 PSI", "DBD-AQUAPAK")):
            skipped["passive_aquapak"] += 1
            continue
        csv_text = tidy(row.get("text"))
        detail_text = tidy(entry.get("description"))
        narrative = tidy(entry.get("narrative_extra"))
        if len(csv_text) < 40 and len(detail_text) < 40 and len(narrative) < 40:
            skipped["no_text"] += 1
            continue
        signature = re.sub(r"[^a-z0-9 ]", " ", (csv_text or detail_text).lower())
        signature = " ".join(signature.split())
        if signature in seen_signatures:
            skipped["near_duplicate"] += 1
            continue
        seen_signatures.add(signature)
        candidates.append((row, entry))

    per_category: Counter[str] = Counter()
    selected: list[dict] = []
    for row, entry in candidates:
        category = row.get("category") or ""
        if per_category[category] >= 7:
            skipped["category_cap"] += 1
            continue
        per_category[category] += 1
        item = build_record(entry, csv_text=row.get("text"), csv_problems=row.get("problems", ""))
        if item:
            selected.append(item)

    print(f"  csv: {len(selected)} selected from {len(candidates)} candidates")
    print(f"  csv categories: {dict(sorted(per_category.items()))}")
    print(f"  csv skipped: {dict(sorted(skipped.items()))}")
    return selected


def select_extra(details: dict[str, dict]) -> list[dict]:
    selected: list[dict] = []
    for key, component in EXTRA_RECORDS:
        entry = details.get(key)
        if not entry:
            print(f"  ! no detail record for extra {key}", file=sys.stderr)
            continue
        item = build_record(entry, override=component)
        if item:
            selected.append(item)
    print(f"  extra bulk: {len(selected)} selected")
    return selected


def refresh_openfda_details() -> tuple[dict[str, dict], list[dict]]:
    """Fetch curated openFDA reports for humidifiers and the new devices."""
    details: dict[str, dict] = {}
    csv_rows: list[dict] = []
    seen_report_numbers: set[str] = set()

    for family, generic_name, problem, limit in OPENFDA_QUERIES:
        search = f'device.generic_name:"{generic_name}"'
        if problem:
            search += f' AND product_problems:"{problem}"'
        url = (
            "https://api.fda.gov/device/event.json?search="
            + urllib.parse.quote(search, safe="")
            + f"&limit={limit}"
        )
        request = urllib.request.Request(url, headers={"User-Agent": "fmea-corpus-builder/1.0"})
        try:
            with urllib.request.urlopen(request, timeout=45) as response:
                payload = json.load(response)
        except urllib.error.HTTPError as exc:
            if exc.code != 404:  # openFDA uses 404 for "no matches found"
                print(f"  ! openFDA {family}/{problem}: {exc}", file=sys.stderr)
            continue
        except Exception as exc:  # noqa: BLE001 - keep going through transient errors
            print(f"  ! openFDA {family}/{problem}: {exc}", file=sys.stderr)
            continue

        for result in payload.get("results", []):
            key = str(result.get("mdr_report_key") or "").strip()
            report_number = str(result.get("report_number") or "").strip()
            if not key or not report_number or key in details or report_number in seen_report_numbers:
                continue
            seen_report_numbers.add(report_number)

            device = (result.get("device") or [{}])[0]
            texts = result.get("mdr_text") or []

            def text_of(code: str) -> str:
                return next(
                    (str(item.get("text") or "") for item in texts if item.get("text_type_code") == code),
                    "",
                )

            brand = tidy(device.get("brand_name") or generic_name)
            model = tidy(device.get("model_number") or "")
            problems = "; ".join(str(item) for item in (result.get("product_problems") or []))
            health = "; ".join(
                str(item) for item in ((result.get("patient") or [{}])[0].get("patient_problems") or [])
            )
            description = text_of("Description of Event or Problem")
            narrative = text_of("Additional Manufacturer Narrative")
            manufacturer = tidy(
                result.get("manufacturer_name") or device.get("manufacturer_d_name") or ""
            )

            entry = {
                "mdr_key": key,
                "report_number": report_number,
                "brand_page": brand,
                "common_device": tidy(device.get("generic_name") or generic_name),
                "model_page": model,
                "manufacturer_page": manufacturer,
                "problem_page": problems,
                "health_page": health,
                "event_page": tidy(result.get("event_type") or ""),
                "description": description,
                "narrative_extra": narrative,
                "date_of_event": str(result.get("date_of_event") or ""),
                "report_date": str(result.get("date_report") or ""),
                "family": family,
            }
            details[key] = entry
            csv_rows.append(
                {
                    "category": family,
                    "report": key,
                    "date": entry["date_of_event"],
                    "event": entry["event_page"],
                    "product_code": str(device.get("device_report_product_code") or ""),
                    "generic_name": entry["common_device"],
                    "device_name": f"{brand} {model}".strip(),
                    "brand": brand,
                    "problems": problems,
                    "manufacturer": manufacturer,
                    "text": description or narrative,
                }
            )

    print(f"  openFDA: {len(details)} candidate reports fetched")
    with NEW_DETAILS_FILE.open("w", encoding="utf-8") as handle:
        json.dump(details, handle, ensure_ascii=False, indent=1)
    with NEW_CSV_FILE.open("w", encoding="utf-8-sig", newline="") as handle:
        fieldnames = [
            "category", "report", "date", "event", "product_code", "generic_name",
            "device_name", "brand", "problems", "manufacturer", "text",
        ]
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(csv_rows)
    print(f"  saved {NEW_DETAILS_FILE} and {NEW_CSV_FILE}")
    return details, csv_rows


def select_new_devices(details: dict[str, dict], existing_report_numbers: set[str]) -> list[dict]:
    """Pick diverse openFDA reports per device family using per-family caps."""
    with NEW_CSV_FILE.open(encoding="utf-8-sig", newline="") as handle:
        rows = list(csv.DictReader(handle))

    grouped: dict[str, dict[str, list[tuple[dict, dict]]]] = defaultdict(
        lambda: defaultdict(list)
    )
    pinned_candidates: dict[str, dict[str, tuple[dict, dict]]] = defaultdict(dict)
    seen_signatures: set[str] = set()
    skipped: Counter[str] = Counter()

    for row in rows:
        family = (row.get("category") or "").strip()
        key = (row.get("report") or "").strip()
        entry = details.get(key)
        if not entry:
            skipped["no_details"] += 1
            continue
        if entry.get("report_number") in existing_report_numbers:
            skipped["already_in_corpus"] += 1
            continue
        device_haystack = " ".join(
            str(entry.get(field) or "")
            for field in ("brand_page", "common_device", "model_page", "manufacturer_page")
        ).upper()
        if any(
            token in device_haystack
            for token in ("AQUAPAK", "AQUAKPAK", "6 PSI", "LIVANOVA", "HEATER-COOLER", "HEATER COOLER")
        ):
            skipped["excluded_device"] += 1
            continue

        text = tidy(row.get("text")) or tidy(entry.get("description"))
        if len(text) < 40:
            skipped["no_text"] += 1
            continue
        signature = " ".join(re.sub(r"[^a-z0-9 ]", " ", text.lower()).split())
        if signature in seen_signatures:
            skipped["near_duplicate"] += 1
            continue
        seen_signatures.add(signature)

        terms = problem_terms(entry)
        primary = terms[0] if terms else (entry.get("event_page") or "Other")
        grouped[family][primary].append((row, entry))
        if entry.get("report_number"):
            pinned_candidates[family][entry["report_number"]] = (row, entry)

    selected: list[dict] = []
    for family, groups in sorted(grouped.items()):
        order = sorted(groups, key=lambda name: (-len(groups[name]), name))
        ordered: list[tuple[dict, dict]] = []
        for index in range(max((len(items) for items in groups.values()), default=0)):
            for primary in order:
                if index < len(groups[primary]):
                    ordered.append(groups[primary][index])
        priority: list[tuple[dict, dict]] = []
        priority_numbers: set[str] = set()
        for report_number in PINNED_NEW_DEVICE_REPORTS.get(family, ()):
            candidate = pinned_candidates[family].get(report_number)
            if candidate and report_number not in priority_numbers:
                priority.append(candidate)
                priority_numbers.add(report_number)
        ordered = priority + [
            item
            for item in ordered
            if item[1].get("report_number") not in priority_numbers
        ]

        limit = NEW_DEVICE_LIMITS.get(family, NEW_DEVICE_LIMITS["Defibrillator"])
        for row, entry in ordered[:limit]:
            item = build_record(
                entry,
                csv_text=row.get("text"),
                csv_problems=row.get("problems", ""),
            )
            if item:
                selected.append(item)
        print(f"  {family}: {min(len(ordered), limit)} selected from {sum(len(v) for v in groups.values())}")

    print(f"  new-device skipped: {dict(sorted(skipped.items()))}")
    return selected


def validate(records: list[dict]) -> None:
    real = [record for record in records if not record.get("is_demo")]
    source_ids = [record["source_id"] for record in records]
    duplicates = [source_id for source_id, count in Counter(source_ids).items() if count > 1]
    if duplicates:
        raise SystemExit(f"duplicate source_id values: {duplicates}")

    problems: list[str] = []
    for record in real:
        if not record.get("description"):
            problems.append(f"{record['source_id']}: empty description")
        if "mdrfoi__id=" not in (record.get("source_url") or ""):
            problems.append(f"{record['source_id']}: source_url is not an MDR detail URL")
        if not record.get("component_keywords"):
            problems.append(f"{record['source_id']}: no component keywords")
        if record.get("is_demo"):
            problems.append(f"{record['source_id']}: real record marked as demo")
        if "SUPP-" in record["source_id"]:
            problems.append(f"{record['source_id']}: SUPP id in real corpus")
        if "livanova" in (record.get("manufacturer") or "").lower():
            problems.append(f"{record['source_id']}: LivaNova record must be excluded")
    if problems:
        raise SystemExit("validation failed:\n  " + "\n  ".join(problems))

    print(
        f"  validation: {len(real)} real, "
        f"{len(records) - len(real)} demo, "
        f"{sum(1 for record in real if not record.get('event_date'))} without event date"
    )


def fetch_detail(key: str) -> dict:
    request = urllib.request.Request(
        DETAIL_URL.format(key=key),
        headers={"User-Agent": "Mozilla/5.0"},
    )
    page = urllib.request.urlopen(request, timeout=45).read().decode("latin-1", errors="replace")
    stripped = re.sub(r"(?is)<(script|style).*?</\1>", " ", page)
    for tag in ("td", "tr", "div", "p", "h1", "h2", "h3", "li", "th"):
        stripped = re.sub(rf"(?i)</{tag}>", "\n", stripped)
    stripped = re.sub(r"(?i)<br\s*/?>", "\n", stripped)
    stripped = re.sub(r"<[^>]+>", " ", stripped)
    stripped = html.unescape(stripped).replace("\\", " ")

    parsed: dict[str, list[str]] = {}
    current: str | None = None
    for line in (re.sub(r"\s+", " ", item).strip() for item in stripped.splitlines()):
        if not line:
            continue
        label = next(
            (
                candidate
                for candidate in DETAIL_LABELS
                if line == candidate
                or (line.startswith(candidate) and len(line) <= len(candidate) + 2)
            ),
            None,
        )
        if label:
            current = label
            parsed.setdefault(current, [])
            remainder = line[len(label) :].strip(" :")
            if remainder:
                parsed[current].append(remainder)
        elif current:
            parsed[current].append(line)

    def text(label: str) -> str:
        return "\n".join(parsed.get(label, [])).strip()

    return {
        "mdr_key": text("MDR Report Key") or key,
        "report_number": text("Report Number"),
        "brand_page": text("Brand Name") or text("Common Device Name"),
        "common_device": text("Common Device Name"),
        "model_page": text("Model Number") or text("Catalog Number"),
        "manufacturer_page": (text("Manufacturer (Section D)") or "").split("\n")[0].strip(),
        "problem_page": text("Medical Device Problem Codes") or text("Medical Device Problem Code"),
        "health_page": text("Health Effect - Clinical Code"),
        "event_page": text("Type of Reportable Event"),
        "description": text("Event or Problem Description"),
        "narrative_extra": text("Additional Manufacturer Narrative"),
        "date_of_event": text("Date of Event"),
        "report_date": text("Report Date (Section B)"),
    }


def refresh_details() -> dict[str, dict]:
    details = {}
    if DETAILS_FILE.exists():
        with DETAILS_FILE.open(encoding="utf-8") as handle:
            details = json.load(handle)

    with CSV_FILE.open(encoding="utf-8-sig", newline="") as handle:
        csv_keys = [(row.get("report") or "").strip() for row in csv.DictReader(handle)]
    extra_keys = [key for key, _ in EXTRA_RECORDS]
    by_report = {entry.get("report_number"): key for key, entry in details.items()}
    legacy_keys = [
        by_report[record["source_id"].removeprefix("maude:")]
        for record in load_incidents(LEGACY_FILE)
        if record["source_id"].removeprefix("maude:") in by_report
    ]
    keys = list(dict.fromkeys(csv_keys + extra_keys + legacy_keys))

    print(f"Fetching {len(keys)} detail pages from accessdata.fda.gov ...")
    for index, key in enumerate(keys, start=1):
        if not key:
            continue
        for attempt in range(2):
            try:
                details[key] = fetch_detail(key)
                break
            except Exception as exc:  # noqa: BLE001 - keep going through transient errors
                if attempt == 1:
                    print(f"  ! {key}: {exc}", file=sys.stderr)
        if index % 25 == 0:
            print(f"  {index}/{len(keys)}", flush=True)
        time.sleep(0.25)

    with DETAILS_FILE.open("w", encoding="utf-8") as handle:
        json.dump(details, handle, ensure_ascii=False, indent=1)
    print(f"  saved {DETAILS_FILE}")
    return details


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--fetch",
        action="store_true",
        help="refresh maude_details.json from accessdata.fda.gov before building",
    )
    parser.add_argument(
        "--fetch-openfda",
        action="store_true",
        help="refresh openFDA details/CSV for humidifiers and the new devices before building",
    )
    args = parser.parse_args()

    if args.fetch:
        details = refresh_details()
    else:
        with DETAILS_FILE.open(encoding="utf-8") as handle:
            details = json.load(handle)

    if args.fetch_openfda:
        new_details, _ = refresh_openfda_details()
    else:
        with NEW_DETAILS_FILE.open(encoding="utf-8") as handle:
            new_details = json.load(handle)
    details.update(new_details)

    details_by_report = {
        entry["report_number"]: entry for entry in details.values() if entry.get("report_number")
    }

    print("Building corpus ...")
    demo = load_incidents(DEMO_FILE)
    legacy = select_legacy(details_by_report)
    # Exclude every record that belongs to the legacy set, including the ones
    # collapsed as near-duplicates above. Otherwise they would be re-added from
    # the CSV on the next build.
    legacy_report_numbers = {
        record["source_id"].removeprefix("maude:") for record in load_incidents(LEGACY_FILE)
    }
    with CSV_FILE.open(encoding="utf-8-sig", newline="") as handle:
        humidifier_keys = [row["report"].strip() for row in csv.DictReader(handle)]
    static_report_numbers = legacy_report_numbers | {
        details[key]["report_number"]
        for key in humidifier_keys + [key for key, _ in EXTRA_RECORDS]
        if key in details and details[key].get("report_number")
    }
    csv_records = select_csv(details, legacy_report_numbers)
    extra = select_extra(details)
    new_devices = select_new_devices(details, static_report_numbers)
    records = demo + legacy + csv_records + extra + new_devices

    validate(records)
    CORPUS_FILE.write_text(
        json.dumps({"incidents": records}, ensure_ascii=False, indent=1) + "\n",
        encoding="utf-8",
    )
    print(f"Wrote {CORPUS_FILE} ({len(records)} records)")


if __name__ == "__main__":
    main()
