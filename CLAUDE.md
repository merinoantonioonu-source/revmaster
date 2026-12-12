# UMBRA — Project context for Claude Code

UMBRA (*Unified Masking & Bilingual Review Assistant*) is a static web app published with GitHub
Pages (`app/` only). It helps United Nations translators (EN/FR -> ES):
1. **Mask** figures, organizations, organs, countries, places, persons, titles, dates, document
   symbols and URLs in DOCX/PPTX/XLSX files exported from eLUNa, with tags (`{CARGO1}`, the same
   tag in the source and in the Spanish target), and export the masked files.
2. **Review** the masked translation with AI, as a human reviser would. Since 2026-11-09 (the owner's
   choice, to keep it simple): **Sentido** (`meaning`), the master review of meaning - what the
   translation says differently, leaves out or adds - with the strongest model on every paragraph;
   **Redaccion** (`writing`), the Spanish alone (grammar and institutional style); **Nombres oficiales**
   (`names`); and the **Verificador**, which discards false positives. Each has its own model and
   strictness.

**Purpose (the owner's words, 2026-11-05):** a substantive, content-level review by AI. NO rule-based or
AI-free checks (figures, spelling, glossaries, fixed rules): COMeT's QA Checker and Final Check do that,
and here they only add noise. Fidelity is about MEANING, never style or structure. Saving tokens is a
priority: short prompts, nothing repeated, no rule lists or vocabularies in prompts.

The owner is both developer and end user and **does not code**. Explain things in plain terms.

## How to work in this repo (READ FIRST)

- **Always respond to the user in Spanish.**
- **UMBRA is NOT part of COMeT.** Never modify the COMeT repository, never add anything about UMBRA to
  it. Code copied from COMeT is copied (with the header `Origin: COMeT <path> @ <commit> (adapted)`),
  never imported.
- **Work on a branch and deliver each change as a pull request.** Read a file before editing it.
- **No build step.** Native ES modules; third-party libraries are global scripts in `app/libs/`.
- **ASCII only** in `app/**` and `tests/**` (`.js .html .css .json`): run
  `python3 -I tools/asciify.py` then `python3 -I tools/asciify.py --check` before committing.
- **UI text in Spanish, starting with a capital letter.** Code comments in English.
- **No `chrome.*` APIs**: storage goes through `app/js/store/`. Every AI call goes through
  `app/js/ai/gateway.js`, which refuses unmasked text for external providers. The ONE exception,
  chosen by the owner: `callAINames` (module "Nombres oficiales") sends the table of institutional
  names (ORG, ORGANO, CARGO, PAIS, LUGAR; never persons, figures, dates, symbols or the text), built
  and checked row by row inside the gateway. Do not widen it. The second exception, also the owner's
  (2026-11-09): a project marked **"Sin enmascarar"** in Archivos (`project.unmasked`, a text already
  published) sends its real text (`session.unmasked`: the "masked" texts are the real ones; callers pass
  `unmaskedProject: true` instead of `masked: true`). It is per project, asked when switched on, off for
  every new project, and shown on every screen (side bar badge, Enmascarar, Revisar, the plan, the
  report). `tests/unmasked.e2e.mjs` covers it. The third exception, also the owner's (2026-12-04): in
  **Pretraducir**, the translator's own Legacy (translation memory) and references (style models among them)
  travel as they are, so that the AI imitates them; the document being translated and the revisions stay
  masked. Only through `callAIPretrad` / `submitDeferredPretrad` in the gateway, with the prompt in parts:
  kinds `legacy`, `refs`, `style` (`OPEN_KINDS`) go as they are, every other part is masked text. A
  Pretraducir document "Sin enmascarar" is the second exception (asked when switched off, masked by default).
  Its names translation goes through `callAINames` (institutional categories only). `tests/pretrad.e2e.mjs`
  covers it. No other way out for unmasked text.
  The names table also carries names of the original that their paragraph's translation does not show
  (a name translated wrong is not recognised, so it is "Sin pareja"): paired with a Spanish name of that
  paragraph that has no counterpart in the original, or with "—" and the AI gives the official name;
  a finding only where that name is absent (`review/names.js`). Still only names travel.
- **Tests**: `node tests/run-all.mjs` (Playwright + Chromium are preinstalled; it starts a static
  server and a mock OpenAI-compatible provider). Run them before opening a PR.
- **VERSION.md** is append-only: one line per change.
- After any change, tell the user how to check it in the browser (the published URL is
  `https://merinoantonioonu-source.github.io/revmaster/`; after merging, wait 1-2 minutes and press
  `Ctrl+Shift+R`).

## Architecture

See `docs/ARQUITECTURA.md` (contracts between modules) and `docs/PROPUESTA.md` (functional design).

- `app/js/formats/`: DOCX/PPTX/XLSX models (DOCX/PPTX copied from COMeT Final Check), alignment,
  writers (masked copy, corrected copy with tracked changes and Word comments).
- `app/js/redact/`: detectors, entities, tags, masking, rehydration.
- `app/js/review/`: module list, prompts (tasks, strictness), planner (batches, merge, cascade, cache,
  budget), runner (cut answers re-asked in halves), parser (`unit | CAT | SEV | quote | suggestion |
  reason` + `FIN n`), findings.
- `app/js/ai/`: providers, registry (profiles, models per module), gateway, usage/cost.
- `app/js/sync/`: sync file (`umbra-sync.json`, `meta.kind = 'umbra-sync'`), copied from COMeT.

## Recurring lessons
- **Pretraducir** (2026-12-04, the owner's app "Pretraducciones con tu estilo" integrated): `app/pretrad.html`
  shown by `main.js` in a frame (`#view-pretrad`, mounted the first time, kept alive), styles in
  `css/pretrad.css` (light only: UMBRA's dark mode inverts the whole window), code in `js/pretrad/`:
  `app.js` (ported from the artifact's index.html; edit it here from now on; its comments are mostly Spanish,
  as in the original), `ai.js` (every call through the gateway; modules `pretrad`, `pretradLearn`, `pretradNames` of
  `modules.js`, each with its model in Ajustes > Modulos), `db.js` (its documents, references, rules and Legacy
  in the IndexedDB store `misc` under keys `pretrad/...` (a new store would need a database upgrade that an
  older UMBRA tab blocks), never in the sync file; its own copy in Pretraducir > Datos), `masker.js`
  (its masker on `redact/detect.js`). The frame asks the page by `postMessage` (same origin only) for what
  needs UMBRA's screens: usage for the meter, "Lo enviado a la IA", help ("?" = `hb('topic')`, counted by
  `help.e2e`), the model menu, Ajustes, "Revisar en UMBRA" (a bitext opened as a review project). Its safety
  net is its own check before sending (`fugasEnvio`: it stops and asks), so the frame sets no gateway net.
  UMBRA carries no manual (the owner's manual is private): the translator loads it once (.md, DeepL
  Assistant's copy or package, or a copy of the app).
- **Pretraducir, terms "Por decidir"** (2026-12-10, `js/pretrad/borrador-sync.js`): a batch keeps, beside `borrador`,
  the AI's answer with its tags (`borradorMk`), who each tag was per segment (`borradorEnt`: original form and forms, since
  tag numbers change when the masker is rebuilt), the text that came out (`borradorSync`) and where pending terms landed
  (`borradorPend`). `mkCambiar` (every change of the tag table, also what `etqDeRevision` learns) calls `resyncBorradores`:
  each segment of a batch not yet revised whose draft still equals `borradorSync` is rebuilt from `borradorMk` (no AI);
  a segment edited by hand is left alone. Batches without `borradorMk` (older ones) keep `mkFix`, which now also works
  for a term that was pending (its table value was empty). Pending terms are amber in the draft (`mark.pend`), one notice
  per batch links to their rows, and copy / download / DeepL Assistant ask first (`pendPreguntar`). `tests/pretrad-pend.e2e.mjs`.
- **Pretraducir, simpler flow** (2026-12-10, the owner's choice): four tabs (`TABS` in `app.js`: Documento, Normas + Manual,
  Referencias + Legacy, Ajustes = Gasto + Calidad + Datos) with sub-tabs; `S.view` is still the view's own name, so links to
  a view keep working. Normas is an inbox (Por decidir | Aceptadas with a type; Descartadas and Consolidar under Mas). The tag
  table: a pending row has Aceptar, Despues (`mask.luego`: the draft keeps the original) and No enmascarar, a suggestion
  written in it with its origin; the rest under a button and Mas. A tag clicked in the batch's text offers No enmascarar.
  Each batch shows what went to the AI (`envio`, `selloEnvio`). `etqDeTraduccion` reads the tags' Spanish from a saved
  translation without AI (por confirmar). Claude direct has no deferred sending (no CORS on /v1/messages/batches).
  "Adaptar al estilo" (`vAdaptar`, `t.existente`): an existing translation pasted into a batch goes, masked, beside each
  segment (`ACTUAL:`) with everything a pretranslation sends; the AI makes the fewest changes; the answer is the draft.
  A batch (proposal A, 2026-12-10): `barraTanda` (the next action, the other ways out under v, the rest under ..., menus
  are `details.dd`), `estadoEnvio` (one grey line: masked, model, time, tokens, context, references) and the three steps as
  tabs (`S.tabT`, act `tabT`); tests open a menu or a tab before clicking inside it.
- **Pretraducir, what the AI receives** (2026-12-10, `buildPrompt` in `js/pretrad/app.js`): the model translation of the
  document (`t.modelo` batches) goes WHOLE (up to `MOD_MAX`, 150 KB) as the second part of the prompt, right after the fixed
  block, and both are marked for the provider's cache for an hour (`cacheParts: 2`, `cacheTtl: '1h'`, passed by the gateway
  to the Anthropic `cache_control`). The economic context cuts only Legacy, the references and the batches revised later
  (`revMax`, then the rest in order while there is room). `daTerminos`: the entries of the DeepL Assistant glossaries
  (`config/nombresDA`) found in the batch, not already behind a tag, go masked as "Terminologia". Each batch stores what it
  carried (`envio.rx`) and shows it under the status line ("La IA recibio: ..."). `tests/pretrad-ctx.e2e.mjs`.
  DeepL Assistant 7.28.0: `names` with `all` (feature `names_all`) also brings the glossary terms in lower case (`c:1` in
  `config/nombresDA`): they go to the AI as terminology and never feed the masker (`S.nombresDA` = names only). `quotes`
  (feature `quotes`, `daCitas` before each batch): what DA's Citas section finds for each original (its bitexts, COMeT's
  Speech reuse search) with the official translation, kept in the batch (`t.citas`), sent as kind `refs` (open, like the
  references: the owner's third exception), pink in the original (`celdaCita`), counted in `rx.cit`, and the AI-free
  warning `CIT` when the draft shares too little of an official translation (`citaAvisos`). Not in Revisar.
  `lookup` (DA 7.29.0, same box as quotes, `daConsulta` before the quotes): the capitalised phrases, acronyms and quoted
  phrases of the batch's MASKED text (`consultaQs`; a name behind a tag is never asked) are looked up in DA's bitexts, kept
  in `t.consulta` (`{q, n, hits}`), and sent in the same open block as the quotations ("### Consulta", hits already given as
  a quotation left out, `rx.con`); a quoted phrase found nowhere goes masked under "Frases entre comillas sin fuente"
  (`sinFuente`). The tool `buscar_referencias` also asks DA (`lado` en). The `cit` row of `vUsa` names why DA refuses
  (`daPorque`) and has "Comprobar" (`ping`).
  Legacy as a style model (`pasajesLegacy`, 2026-12-12): where a Legacy segment is very like one of the batch (5+ words, 70%
  of the rarer ones, searched with the masked text), the lines around it (2 before, 2 after: Legacy keeps document order)
  go as kind `legacy` under "Pasajes de mi Legacy" (centre marked with a chevron), at most 4 (2 in eco) within 15 KB (6 KB);
  their lines are not repeated among the Legacy matches (`op.ya`); counted in `rx.pas`.
  "Abrir en el manual" (a contradiction found when learning, 2026-12-12): the AI gives `entrada` (a few literal words),
  `titulo` (the entry's heading or a table row's term) and `id` (a learnt rule); `abrirEntrada` opens a learnt rule in
  Normas, ready to edit (`S.avisoRegla`, `.card.hot`), else the base manual's editor with the WHOLE entry selected
  (`lugarEnManual`: literal quote, then heading / row, then most words in common; a section runs to the next heading
  of its level) and scrolled to it by measuring (`marcarEntrada`), with what the revision did above it.
  `vUsa` ("Lo que usa la IA", in the document's header, folded by default, `S.usaOpen`): one row per source with its figure.
  "Anadir mas" (`addModelo`) inserts new model parts (ids `m...`) after the last one and moves every later batch down
  (`n` and `ini`). Proposals not accepted do not reach the AI: the header says so, "Aceptar todas" = `bulk('tal')`
  (each as what it is). The model view pages through its parts (`.mpag`); there is no "ver..." select any more.
  The header's AI line (`resumenIA`) is short: "Pretraduce X v · aprende Y v · enmascarado" (`btnModelo`, act `pickModel`);
  effort, context and sending live in "Ajustes de IA"; `btnModelo('pretradLearn')` also sits beside every Aprender button.
  A batch: `.ddm` opens to the left and flips (`.r`) when it would leave the window (the `toggle` listener); the AI-free
  checks show only with warnings ("N avisos"; silenced ones listed in `vAjustes`); `guardarRev` writes its errors to
  `S.flash['rev:'+id]` (inside the tab), names where plain lines go out of step (compared with the draft) and aligns a
  bitext by its original (missing segments keep the draft after a second press, `S.confirm='revf:'+id`).
- All offsets (`start`, `end`) are measured on `para.text` of the document model.
- Tags carry NO article any more (removed at the owner's request: it confused more than it helped):
  the same tag on both sides. `TAG_RE` still reads `{la ORGANO2}` in old texts and external answers.
- A shared string in XLSX can be used by several cells: the writer clones it when the edits differ.
- Contextual help: every feature has a "?" (`helpBtn(topic)` from `app/js/ui/help.js`; in a dialog,
  `modal({ help: helpBtn(topic) })`; in a menu, `helpItem(topic, anchor)`). A NEW feature or setting
  gets its topic in `help.js` and its button; update the text when behaviour changes.
  `tests/help.e2e.mjs` fails on a missing or unused topic.
- The UI (2026-11-06, the owner's choice among six designs): a side bar of five steps (`main.js`:
  Archivos, Enmascarar, Revisar, Corregir, Exportar; Ajustes at its foot), each with its state.
  Revisar = large cards (`review-view.js`), Corregir = aligned rows + inspector (`correct-view.js`,
  "Documento" = the two sheets), Exportar = large options (`export-view.js`). Icons from
  `ui/icons.js` (stroke SVG, no emoji). Palette tokens on `:root` in `umbra.css`.
- Navigation between the sheets is by SENTENCE (`app/js/ui/nav.js`, emulating COMeT Final Check):
  offsets are those of `para.text`, stored on rendered nodes by `preview.js` (`__o`, `__e`); marks are
  CSS highlights (`um-seg`, `um-focus`). Do not re-render the sheets to show a selection; after a
  re-render call `nav.refresh()`. `tests/nav.e2e.mjs` covers it.
- Removed on purpose (do not bring back): the spell checker (Word does spelling), the AI-free
  "Capa 0" checks, the rules system (editor, built-in rules, profiles) and the semantic similarity.
  And (2026-11-09) the nine specialist reviewers: Fidelidad + Integridad are now Sentido, Gramatica +
  Estilo are Redaccion; Lectura en frio, Coherencia and Convenciones ONU are gone (with the "skeleton"
  they sent: `skeleton.js`, `parallel.js`, `conventions.json`), and so is the fusion of modules. Old ids
  in projects, sync files and usage records map to the new modules (`LEGACY_MODULES` and
  `currentModuleId` in `module-list.js`; `LEGACY_SLOTS` and `migrateModuleModels` in `ai/registry.js`
  carry the models chosen before). The cascade (an economical model, then a strong one on what it
  flagged) is still in the planner and runner but no module uses it: Sentido reads everything with one
  model. Decide with the test bench before adding a reviewer back.
- **Type of document** (`project.docType`, `review/doc-types.js`, 2026-11-09): guessed from the eLUNa symbol
  in the file names (SR, PV, RES/DEC), chosen in Archivos or Revisar (same selector, `ui/doc-type.js`); ONE
  short line in the instructions (after their first line) and in the Verifier's, so the conventions of
  that kind of text (the present tense of summary records, the country's name for "his delegation") are
  not reported. A bench may bring it (banco.json `docType`). Keep each line short: no rule lists.
- "Exigencia" (module config `strictness`: grave | normal | estricta) is in the prompt AND enforced by
  the runner (`STRICT_ALLOWED`): findings of a severity not asked for are dropped. Severity is about
  the effect on what is understood, not the size of the change (one word can be MAY).
- **Tuning loop** (2026-11-09): Corregir > Mas > "Comparar con la version final" (`review/compare.js`,
  `ui/compare-view.js`) sets the findings against the final, reviewed translation (no AI): probably right /
  spurious / missed, with "Copiar el resumen" for the chat, an Excel and a bench of one's own built from the
  real work. Tune prompts on those summaries and benches, never by putting examples or rule lists in the
  prompts. The app does not change its own instructions.
- **Masking safety (2026-11-20, ideas from Wordscope's anonymizer):** (1) a person recognised once by a
  courtesy title is masked wherever the full name or the surname appears alone, both languages, same key
  (`spreadPersons` in `redact/entities.js`; a one-word form that also appears in lowercase in the texts
  is an ordinary word and is not spread; PER is exempt from the "Formas distintas" status); (2) the
  gateway's safety net (`ai/leak-guard.js`): before a masked prompt leaves (`callAI`, deferred requests,
  the external-AI copy), real forms of the project's entities are replaced by their tags and the user is
  warned; not the names table (private symbol in `gateway.js`), not "Sin enmascarar", not plain numbers,
  not entities with an occurrence the translator left visible (`ent.skipped`); `state.js` rebuilds the
  net on every remask; (3) the record of every call as sent (`sentLog`, memory only, cleared on project
  change) shown by `ui/sent-view.js` (Corregir inspector "Ver lo enviado", Mas > "Lo enviado a la IA").
  `anchorItem` finds a quote with an extra tag on the real text. `tests/safety.e2e.mjs` covers it.
- **Fixing masks by hand** (2026-11-20): "Senalar su pareja" on a card without a pair (or with a count
  difference) waits for a mouse selection in the other sheet and adds it as a term merged into that entity
  (`startPick`/`onPickSelection` in `mask-view.js`); right click on a tag > "Ampliar con <word>" opens the
  "Enmascarar seleccion" dialog with the wider text (terms win over list matches: PRIORITY in
  `detect.js`). List names of several words also match when one word changes case (`_caseVariant`).
- **Enmascarar list** (2026-11-20, the owner's choice among three mockups): no entity cards. "Por resolver"
  (`pendingItems` in `mask-view.js`) shows one short line per problem with at most two buttons and a "..."
  menu (`entityMenu`); an entity only in the original whose best candidate is only in the translation comes as
  ONE item "parecen la misma" (Unir / No son la misma). "Todas las etiquetas" is a folded table. Decisions
  persist in `project.mask.okKeys` ("Esta bien asi", per status) and `notPairs`. Emparejar is a table
  (`pairPicker`: Etiqueta | Original | Traduccion | Por que, search, filters). The entity being looked at
  (`.hot`) must stay impossible to miss: thick red ring, halo, bigger chip, pulse. Keep texts short.
- **Name and acronym** (2026-11-20): an entity written both in full and as an acronym in the document keeps
  one number, one card and one count; acronym occurrences get `{CATns}` (`tagShort`, `occTag`, `isAcronymForm`
  in `entities.js`; `TAG_RE` reads the "s"; `rehydrate` gives the acronym of that language for the "s" tag).
  Name + acronym is not "Formas distintas". One short clause in COMMON and in the external-AI text explains it.
- The prompts are calibrated on the owner's review report (2026-11-05): its cases are the test bench
  (`tools/make_bench.py` -> `app/data/calibration/`; Archivos > Banco de pruebas, result in Mas). When tuning a
  module, ask the owner for the bench result ("Copiar el resumen") before and after; add new report
  cases to `make_bench.py` and rebuild. `tests/bench.e2e.mjs` checks the scoring and the names call.
