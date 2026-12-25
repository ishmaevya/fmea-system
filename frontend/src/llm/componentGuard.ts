import type { LlmSuggestion } from "./parser";
import type { LlmSuggestionInput } from "./prompt";

interface ComponentFamily {
  code: string;
  pattern: RegExp;
  // Optional positive domain requirement for components whose valid failures
  // are narrow (a battery card must actually discuss the battery, not noise).
  requiredContext?: RegExp;
  // For narrow families, the failure_mode itself must name the domain so a
  // foreign symptom with a coincidental cause word cannot slip through.
  modeOnlyContext?: boolean;
}

// A patient-side circuit card can legitimately mention pressure drop without
// naming the generator/valve that normally owns that wording. Reject it only
// when the mode/cause clearly belongs to the flow generator instead.
const PATIENT_CIRCUIT_CONTEXT =
  /(контур|трубк|шланг|канюл|маск|пациент|разъедин|разгерметич|перегиб|обструкц|утечк|конденсат|соединен)/i;
const FLOW_GENERATOR_TERMS =
  /(генератор потока|клапан|привод|турбин|нагнетат|смесител|подач[аиуе]\s+(?:газа|объёма)|давлен(?:ие|ия)?\s+cpap)/i;

// The prompt already forbids sibling-component failures, but a small model
// still occasionally returns a card for a neighbouring part (e.g. a filter
// clog for a heater). Drop such cards when the selected component is clearly
// identifiable and the card never mentions it.
const COMPONENT_FAMILIES: ComponentFamily[] = [
  {
    code: "HEATER",
    pattern: /(нагрев|нагреватель|heater|heating element|heater plate)/i,
  },
  {
    code: "THERMOSTAT",
    pattern: /(термостат|thermostat|термопредохранит|thermal cutoff)/i,
  },
  {
    code: "SENSOR_TH",
    pattern: /(датчик|сенсор|sensor|термометр|thermometer)/i,
  },
  {
    code: "SENSOR_CONN",
    pattern: /(разъем|разъём|коннектор|connector)/i,
  },
  {
    code: "BU",
    pattern:
      /(блок управления|контроллер|плат[аы]|pcb|control board|control unit|электрон|динамик|speaker|источник питания|блок питания|power supply|psu)/i,
  },
  {
    code: "PANEL",
    pattern: /(панел|дисплей|экран|кнопк|panel|display|button)/i,
  },
  {
    code: "CHAMBER",
    pattern: /(камер|увлажнительн|chamber)/i,
  },
  {
    code: "AUTOFILL",
    pattern: /(автозаполн|подач[аи] воды|autofill|water supply|перелив)/i,
  },
  {
    code: "POWER_CABLE",
    pattern: /(кабел|провод|изоляц|вилк|cable|wire|insulation|plug)/i,
  },
  {
    code: "HEATER_ADAPTER",
    pattern: /(адаптер|adapter|нагревательн(ый|ого) провод)/i,
  },
  {
    code: "CIRCUIT",
    pattern:
      /(контур|трубк|шланг|дыхательн|circuit|tubing|hose|коннектор|разъем|разъём|соединен)/i,
  },
  {
    code: "VENTS",
    pattern: /(вентиляц|воздуховод|фильтр|vents|filter|airflow|засор)/i,
  },
  {
    code: "BRACKET",
    pattern: /(кронштейн|креплен|bracket|mount)/i,
  },
  {
    code: "HOUSING",
    pattern: /(корпус|housing|enclosure)/i,
  },
  {
    code: "POWER_BTN",
    pattern: /(кнопк[аи] питания|power button)/i,
  },
  {
    code: "LIMIT_BTN",
    pattern: /(концевой|limit button)/i,
  },
  {
    code: "TEST_CONN",
    pattern: /(тестовый разъем|test connector|service port)/i,
  },
  {
    code: "FLOW",
    pattern:
      /(генератор потока|поток|давлен|клапан|flow|pressure|valve|blower|турбин)/i,
  },
  {
    code: "HUM",
    pattern:
      /(увлажн|нагрев|подогрев|влагоотдел|конденсат|humidif|heater|humidity|condensat)/i,
    requiredContext:
      /(увлажн|влажност|нагрев|подогрев|камер|вод[аыуе]|конденсат|перелив|температур|термостат|накипь|испар)/i,
    modeOnlyContext: true,
  },
  {
    code: "PAT",
    pattern:
      /(контур(?:а|е|у|ом)?\s+пациент|пациентск\w*\s+контур|канюл|маск|cannula|patient circuit|patient interface|mask)/i,
  },
  {
    code: "BATT",
    pattern: /(аккумулятор|батаре|battery)/i,
    requiredContext:
      /(аккумулятор|батаре|ячеек|ячейк|заряд|разряд|ёмкост|емкост|контакт|питани)/i,
    modeOnlyContext: true,
  },
  {
    code: "ALARM",
    pattern: /(сигнализац|звуков|alarm|audible|beep|buzzer)/i,
    requiredContext:
      /(сигнализац|звуков|звук|динамик|зуммер|излучател|усилител|тревог|оповещен|порог|индикац|панел|кнопк)/i,
    modeOnlyContext: true,
  },
  {
    code: "SENSOR",
    pattern: /(датчик|сенсор|spo2|пульсоксим|oximeter|probe)/i,
    requiredContext:
      /(датчик|сенсор|spo2|пульсоксим|оксиметр|оптич|излучени|приемник|фотодиод|пальц|перфуз|калибров)/i,
  },
];

function findComponentFamily(input: LlmSuggestionInput): ComponentFamily | null {
  const code = input.component_code?.trim().toUpperCase();

  if (code) {
    const byCode = COMPONENT_FAMILIES.find((family) => family.code === code);

    if (byCode) {
      return byCode;
    }
  }

  const haystack = [
    input.component_code,
    input.component_name,
    input.component_type,
    input.component_description ?? "",
  ].join(" ");

  return (
    COMPONENT_FAMILIES.find((family) => family.pattern.test(haystack)) ?? null
  );
}

function isGenericEffect(effect: string): boolean {
  return /(не указано моделью|не указано|последствие не указано)/i.test(effect.trim());
}

export function filterSuggestionsForComponent(
  suggestions: LlmSuggestion[],
  input: LlmSuggestionInput,
): LlmSuggestion[] {
  const selected = findComponentFamily(input);

  const componentFiltered = suggestions.filter((suggestion) => {
    if (!selected) {
      return true;
    }

    const text = `${suggestion.failure_mode} ${suggestion.failure_cause}`;

    if (selected.pattern.test(text)) {
      return true;
    }

    // A cause may legitimately mention a neighbouring part as the mechanism
    // (a firmware bug that misregulates ventilation is still a control-unit
    // card). The foreign component must be the subject of the card, so check
    // the failure mode only.
    const foreign = COMPONENT_FAMILIES.filter(
      (family) =>
        family.code !== selected.code &&
        family.pattern.test(suggestion.failure_mode),
    );

    if (foreign.length > 0) {
      const isPatientCircuitOverlap =
        selected.code === "PAT" &&
        foreign.some(
          (family) => family.code === "CIRCUIT" || family.code === "FLOW",
        ) &&
        PATIENT_CIRCUIT_CONTEXT.test(text) &&
        !FLOW_GENERATOR_TERMS.test(text);

      if (!isPatientCircuitOverlap) {
        console.warn(
          "[WebLLM] dropped sibling-component suggestion",
          suggestion.failure_mode,
          {
            selected: selected.code,
            foreign: foreign.map((family) => family.code).join(","),
          },
        );
        return false;
      }
    }

    return true;
  });

  const domainFiltered = componentFiltered.filter((suggestion) => {
    if (!selected?.requiredContext) {
      return true;
    }

    const text = selected.modeOnlyContext
      ? suggestion.failure_mode
      : `${suggestion.failure_mode} ${suggestion.failure_cause}`;

    if (selected.requiredContext.test(text)) {
      return true;
    }

    console.warn("[WebLLM] dropped card outside selected component domain", suggestion.failure_mode, {
      selected: selected.code,
    });
    return false;
  });

  const nonGeneric = domainFiltered.filter((suggestion) => {
    if (isGenericEffect(suggestion.failure_effect)) {
      console.warn(
        "[WebLLM] dropped suggestion with generic effect",
        suggestion.failure_mode,
      );
      return false;
    }
    return true;
  });

  // Prefer complete cards, but don't leave the user with an empty result when
  // the model produced otherwise-valid suggestions with missing effects.
  return nonGeneric.length > 0 ? nonGeneric : domainFiltered;
}
