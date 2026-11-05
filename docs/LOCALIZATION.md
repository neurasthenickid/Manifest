# Manifest localization

Work in progress for the isolated 1.0.13 candidate. This is not a publication or a completed translation-coverage claim.

## Contract

The UI languages are Russian, English, German, French, Dutch, Polish, Spanish and Portuguese. Portuguese consistently uses European Portuguese (`pt-PT`); English formatting uses `en-GB`. These are reversible technical defaults. A regional Obsidian language resolves to its base language, with English for unsupported languages. Automatic mode uses the public `getLanguage()` API, already exported by the SDK predating the declared Obsidian 1.11.4 minimum; it never reads the OS language.

New settings use `language: auto`; existing settings without a valid language migrate to Russian. New default life-area titles are created in the initial language and immediately saved as ordinary vault-local settings. Their stable IDs and subsequent names are data, not translation keys. Changing language does not rename saved areas, notes, folders or links. Built-in area-note paths keep the immutable legacy ID-to-filename mapping.

## Implementation

`src/i18n` contains all eight offline catalogs, semantic keys, inferred interpolation parameter types, plural selection through `Intl.PluralRules` and locale-aware presentation formatters. Calendar dates are formatted at UTC noon. The original date parsers, period keys, file naming, arithmetic, time zones, record values and synchronization protocols remain independent of presentation formatting.

Explicit localized-text descriptors bind only plugin-owned UI rendering expressions to text nodes and accessible attributes. A language change updates these nodes in place. It does not search the DOM for Russian words or translate arbitrary stored text, recreate form controls, clear entered values, remove icons, change selection or create new event handlers. Weak node references avoid retaining destroyed widgets. Removed nodes are not evaluated during updates.

New stock notes use localized headings. Existing Markdown is not rewritten for a language change. When creating a new note, only byte-exact recognized stock-template content is rendered in the selected language, without changing the template file; custom content remains verbatim. The native free-notes editor recognizes the reserved section heading in every supported language, including older Russian notes.

## Glossary

| Meaning | ru | en | de | fr | nl | pl | es | pt-PT |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Task | Задача | Task | Aufgabe | Tâche | Taak | Zadanie | Tarea | Tarefa |
| Event | Событие | Event | Termin | Événement | Afspraak | Wydarzenie | Evento | Evento |
| Habit | Привычка | Habit | Gewohnheit | Habitude | Gewoonte | Nawyk | Hábito | Hábito |
| Routine | Рутина | Routine | Routine | Routine | Routine | Rutyna | Rutina | Rotina |
| Workout | Тренировка | Workout | Training | Entraînement | Training | Trening | Entrenamiento | Treino |
| Program | Программа | Program | Programm | Programme | Programma | Program | Programa | Programa |
| Life area | Сфера жизни | Life area | Lebensbereich | Domaine de vie | Levensgebied | Sfera życia | Área de vida | Área da vida |

## Verification still required

Complete the string inventory and remaining translations, generated-note coverage, live form/connection/command checks, all-language production browser matrix, long-text layouts, source/data preservation, final package and ready-vault ZIP. Native Obsidian, Samsung/iPhone and native-speaker review are separate checks and must not be inferred from a browser run.
