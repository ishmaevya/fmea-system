import type { LlmSuggestion } from "./parser";
import type { LlmSuggestionInput } from "./prompt";

interface ComponentFamily {
  code: string;
  pattern: RegExp;
}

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
  },
  {
    code: "PAT",
    pattern:
      /(контур(?:а|е|у|ом)?\s+пациент|пациентск\w*\s+контур|канюл|маск|cannula|patient circuit|patient interface|mask)/i,
  },
  {
    code: "BATT",
    pattern: /(аккумулятор|батаре|battery)/i,
  },
  {
    code: "ALARM",
    pattern: /(сигнализац|звуков|alarm|audible|beep|buzzer)/i,
  },
  {
    code: "SENSOR",
    pattern: /(датчик|сенсор|spo2|пульсоксим|oximeter|probe)/i,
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
    const foreign = COMPONENT_FAMILIES.find(
      (family) =>
        family.code !== selected.code &&
        family.pattern.test(suggestion.failure_mode),
    );

    if (foreign) {
      const isPatientCircuitOverlap =
        selected.code === "PAT" &&
        foreign.code === "CIRCUIT" &&
        selected.pattern.test(text);

      if (!isPatientCircuitOverlap) {
        console.warn(
          "[WebLLM] dropped sibling-component suggestion",
          suggestion.failure_mode,
          { selected: selected.code, foreign: foreign.code },
        );
        return false;
      }
    }

    return true;
  });

  const nonGeneric = componentFiltered.filter((suggestion) => {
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
  return nonGeneric.length > 0 ? nonGeneric : componentFiltered;
}
