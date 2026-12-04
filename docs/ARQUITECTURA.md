# UMBRA — Arquitectura y contratos internos

Documento técnico para quien programe UMBRA (personas o sesiones de Claude). La propuesta
funcional está en `docs/PROPUESTA.md`.

> **Estado actual (2026-11-09).** Partes de este documento describen el diseño inicial y ya no
> están en la app: la Capa 0 sin IA, las reglas y la similitud semántica (quitadas el 2026-11-05) y
> los nueve módulos de revisión. Hoy la revisión tiene tres revisores y el Verificador: **Sentido**
> (`meaning`: Fidelidad + Integridad en una tarea), **Redacción** (`writing`: Gramática + Estilo) y
> **Nombres oficiales** (`names`); Lectura en frío, Coherencia y Convenciones ONU ya no existen (ni
> `parallel.js`, `skeleton.js` ni `conventions.json`). Lo vigente está en `CLAUDE.md` y en el código
> (`app/js/review/module-list.js`, `prompts.js`).

## Reglas de código (obligatorias)

- **Sin compilación.** Módulos ES nativos (`<script type="module">`), importaciones relativas con
  extensión `.js`. Bibliotecas de terceros como scripts globales en `app/libs/` (JSZip → `window.JSZip`,
  SheetJS → `window.XLSX`).
- **Solo ASCII** en `.js`, `.html`, `.css` y `.json` publicados: los caracteres no ASCII se escriben como
  `\uXXXX` (JS/JSON) o `&#xXXXX;` (HTML). La herramienta `tools/asciify.py` los convierte y
  `tools/asciify.py --check` falla si queda alguno. Escribe con acentos si quieres y pasa la
  herramienta antes de hacer commit.
- **Textos de interfaz con mayúscula inicial** (salvo unidades y valores literales).
- **Comentarios del código en inglés**; textos de la interfaz en español.
- Nada de `chrome.*`: es una web. El almacenamiento va SIEMPRE por `app/js/store/`.
- Toda llamada a una IA pasa por `app/js/ai/gateway.js` (nunca `fetch` directo a un proveedor desde otro
  módulo).
- Cada archivo copiado de COMeT lleva en la cabecera: `Origin: COMeT <ruta> @ 04540f5 (adapted)`.

## Mapa de carpetas (`app/` es lo único publicado)

```
app/index.html            Shell: barra lateral de pasos, barra de la vista (título y herramientas), vistas
app/pretrad.html          Pretraducir (se muestra en un marco dentro de index.html, vista «pretrad»)
app/css/umbra.css         Estilos (gris claro y añil #3949AB; hojas y marcas como Final Check)
app/css/pretrad.css       Estilos de Pretraducir (los de la app original, con la paleta de UMBRA)
app/libs/                 jszip.min.js, xlsx.mini.min.js (copiados de COMeT)
app/data/                 gazetteer.json, conventions.json, rules-default.json
app/js/main.js            Orquestador (estado del proyecto, vistas, eventos)
app/js/store/             storage.js (tipo chrome.storage), idb.js (IndexedDB)
app/js/util/              dom.js, crypto.js, hash.js, text.js
app/js/formats/           docx-model, pptx-model, xlsx-model, doc-writer, align-docs, ...
app/js/core/              copias de COMeT: srx-segmenter, number-words, url-spans...
app/js/redact/            detect.js, entities.js, masker.js
app/js/review/            modules.js, prompts.js, local-checks.js, parallel.js, planner.js,
                          runner.js, parse.js, findings.js, external.js
app/js/rules/             rules.js, powersearch.js, xbckl.js
app/js/ai/                providers.js, registry.js, gateway.js, usage.js
app/js/sync/              sync-fs.js, sync-autosave.js, sync-device.js, sync-spec.js
app/js/export/            exports.js (enmascarado, tablas, informes, proyecto .umbra)
app/js/ui/                vistas y paneles (help.js: ayuda contextual "?" y F1)
app/js/pretrad/           Pretraducir: app.js (pantalla), ai.js, db.js, masker.js, modules.js
tests/                    pruebas (Node + Playwright), fixtures y simulador de IA
tools/                    asciify.py, servidor local de pruebas
.github/workflows/pages.yml  publica app/ en GitHub Pages
```

## 1. Almacenamiento (`app/js/store/`)

`storage.js` imita `chrome.storage.local` sobre `localStorage` (prefijo `umbra:`), con aviso de cambios
también entre pestañas:

```js
import { storage, getValue, setValue } from './store/storage.js';
await storage.get('k' | ['k1','k2'] | null)   // -> { k: value }  (null = todas las claves de UMBRA)
await storage.set({ k: value })
await storage.remove('k' | ['k1'])
const off = storage.onChanged((changes) => {}) // changes = { k: { oldValue, newValue } }
await getValue('k', defaultValue); await setValue('k', value)
```

`idb.js` (base `umbra-db`, almacenes `projects`, `cache`, `handles` y `misc`; en `misc`, con el prefijo
`pretrad/`, las rutas de Pretraducir: `docs/<id>`, `docs/<id>/tandas/<id>`, `refs/<id>`, `reglas/<id>`,
`config/<nombre>` y `__legacy__`. Un almacén nuevo exigiría otra versión de la base, que una pestaña con un
UMBRA anterior bloquearía):

```js
import { idbGet, idbPut, idbDel, idbAll, idbKeys, idbEntries } from './store/idb.js';
```

## 2. Modelo de documento (`app/js/formats/`)

Contrato de `docx-model.js` de COMeT (Final Check), compartido por los tres formatos:

```js
{
  kind: 'docx' | 'pptx' | 'xlsx', fileName,
  paras: [{ id, text, runs:[{ t, b, i, u, sup, sub, strike, fnRef, enRef, brk, img, link, ... }],
            loc:{ area:'body'|'footnote'|'endnote', table, row, col, fnId, slide?, sheet?, cellRef? },
            fmt, isHeading, listPrefix, listLabel, isSlideSep?, numeric?, ... }],
  blocks: [{ type:'p', paraId } | { type:'table', tIdx }],
  tables: [{ idx, rows:[[ { paraIds:[], gridSpan, vMerge } ]] , sheet? }],
  footnotes:[{ id, num, paraIds, text }], endnotes:[...],
  stats: {...}, _bytes: ArrayBuffer  // bytes ORIGINALES, para escribir sobre una copia nueva
}
```

- `para.text` es la proyección del texto que se ve: tabulador `\t`, salto de línea ` `, guion de no
  separación `-`, llamada de nota vacía. **Todas las posiciones (`start`, `end`) se miden sobre
  `para.text`.**
- XLSX: una hoja = una tabla; cada celda con texto (o número) = un párrafo; `numeric:true` para celdas
  numéricas; `loc.sheet`, `loc.cellRef` ('B3').
- PPTX: cada diapositiva aporta un párrafo separador `isSlideSep:true` ("Slide N").

API:

```js
import { parseDocument } from './formats/parse.js';        // File -> model (según extensión)
import { alignDocs } from './formats/align-docs.js';       // (src, tgt) -> { pairs:[{ src:[ids], tgt:[ids], score }] }
import { writeReplacements, writeCorrected } from './formats/doc-writer.js';
await writeReplacements(model, repl /* Map<paraId, [{start,end,text}]> */) // -> Blob, sin control de cambios
await writeCorrected(model, newTexts /* Map<paraId, string> */, {
  tracked: true, author: 'UMBRA', date,           // DOCX: control de cambios
  comments: [{ paraId, quote, text, author }]      // DOCX: comentarios de Word
}) // -> Blob. PPTX/XLSX: cambios directos (sin control de cambios), comentarios ignorados
```

`alignDocs`: DOCX/PPTX → `alignModels` de COMeT (1:1 por párrafo); XLSX → por hoja y celda.
`pairs` va en orden de documento e incluye los no emparejados (`src:[]` o `tgt:[]`).

## 3. Datos (`app/data/`)

`gazetteer.json`:

```json
{ "version": 1, "entries": [
  { "id": "organo:asamblea-general", "cat": "ORGANO", "art": "la",
    "en": ["General Assembly"], "fr": ["Assemblée générale"], "es": ["Asamblea General"],
    "artByForm": { } }
]}
```

- `cat`: `ORG` (organismos, fondos, programas, agencias, ONG), `ORGANO` (órganos y comités), `PAIS`,
  `LUGAR`, `CARGO`.
- `art`: género y número de la forma española principal: `el`, `la`, `los`, `las`. `artByForm` lo
  sobrescribe por forma ("Secretaria General": "la").
- Formas: completas, cortas y siglas de cada lengua.

`conventions.json`: aperturas de párrafos del preámbulo y verbos dispositivos (EN/FR/ES), tratamientos
(Mr., M., Sr....), meses y fórmulas fijas. `rules-default.json`: reglas de serie (esquema del §7).

## 4. Enmascarado (`app/js/redact/`)

- `detect.js`: `detectSpans(text, lang, opts) -> [{ start, end, cat, key, surface, art }]`.
  `key` identifica la entidad en las tres lenguas: `num:1250`, `date:2024-03-12`, `g:<id gazetteer>`,
  `sym:A/RES/78/1`, `url:...`, `per:smith john`, `acr:UNDP`, `x:<texto>`.
- `entities.js`: entidades del proyecto `{ id, cat, n, key, art, srcForms, tgtForms, occ:[{ side, paraId,
  start, end }] }` + ajustes manuales (añadidas, quitadas, fusiones, categoría, artículo).
- Etiquetas: original `{CARGO1}`; traducción `{el CARGO1}` (sin artículo si no se conoce). El artículo o
  contracción del propio texto se queda fuera.
- `masker.js`: texto enmascarado por párrafo y mapa etiqueta → formas. Prueba de enmascarado: cada
  texto enmascarado lleva una marca `MASKED` que comprueba `gateway.js`.

## 5. IA (`app/js/ai/`)

```js
// providers.js
createClient(profile, modelId, apiKey) -> { name, model, complete(prompt, system, opts) }
//   opts: { temperature, maxTokens, thinking:'minimal'|'low'|'medium'|'high'|null, onUsage(u), signal,
//           onText({ text, delta })   la respuesta según llega (Anthropic, Gemini, compatibles con OpenAI),
//           cachePrefix               el principio que se repite en la llamada siguiente (caché de Anthropic),
//           tools:[{ name, description, inputSchema, execute(input) }]   búsquedas de la página (Anthropic) }
//   u = { input, cached, output, thoughts }
testConnection(profile, modelId, apiKey) -> { ok, message }   // detecta CORS ('No acepta llamadas desde la web')
// registry.js (claves de almacenamiento: 'providers', 'module_models', 'key:<providerId>')
listProviders(), saveProvider(p), removeProvider(id), getApiKey(id), setApiKey(id, key),
addModel(providerId, {id,label}), removeModel(providerId, modelId),
getModuleModels(), setModuleModel(moduleId, role /* 'triage'|'deep' */, { provider, model } | null),
resolveClient(moduleId, role) -> { client, providerId, modelId, trust, fallback }
// usage.js (de COMeT ai-usage.js): 'usage:<deviceId>', 'ai_prices', 'usage_notes'
recordUsage({ module, provider, model, usage, project, file, words }), readUsageRows(),
loadPrices(), savePrices(p), lookupPrices(keys), costOf(u, price), priceKey(provider, model)
// gateway.js
callAI({ module, role, prompt, system, masked, project, file, words, thinking, maxTokens, signal })
  -> { text, usage, providerId, modelId }
callAINames({ rows:[{ n, cat, src, tgt }], ... })       // la tabla de nombres (primera excepción)
callAIPretrad({ module, role, parts:[{ kind, text }], unmaskedDoc, cacheParts, tools, onText, ... })
submitDeferredPretrad({ module, role, requests:[{ key, parts, system, maxTokens, thinking }], unmaskedDoc })
OPEN_KINDS = ['legacy', 'refs', 'style']               // las partes que van tal cual (tercera excepción)
```

Perfil de proveedor: `{ id, name, adapter:'gemini'|'mistral'|'azure-openai'|'openai-compatible'|'anthropic',
baseUrl, deployment, apiVersion, models:[{ id, label, price? }], trust:'external'|'local', builtIn }`.

## 6. Sincronización (`app/js/sync/`)

Copia adaptada de COMeT (`sync-fs.js`, `sync-autosave.js`, `sync-device.js`). Archivo por defecto
`umbra-sync.json`, `meta.kind = 'umbra-sync'`; un archivo `comet-sync` se RECHAZA. Las claves que viajan
y su forma de fusión están en `sync-spec.js`:

| Clave | Fusión |
|---|---|
| `providers`, `module_models`, `module_cfg`, `lists`, `prefs`, `prompts` | `newest` (`updatedAt`) |
| `rules` | `rules` (unión por id con `updatedAt` y lápidas) |
| `entity_dict` | `byId` (unión por id, gana el `updatedAt` más reciente) |
| `usage:<device>` | `usage` (por equipo, como COMeT) |
| `ai_prices`, `usage_notes` | `prices` / `notes` (como COMeT) |
| `secrets` | `newest` (solo si el usuario activa "Incluir claves cifradas") |

## 7. Reglas (`app/js/rules/`)

```js
{ id, origin:'serie'|'usuario', on, modules:['grammar'|'fidelity'|'integrity'|'style'|'coherence'|
  'conventions'|'verifier'|'coldread'], kind:'expr'|'forbid'|'pattern'|'style'|'structure'|'ignore',
  src, es, avoid, regex, srcRegex, note, severity:'CRI'|'MAY'|'MEN'|'SUG', profiles:[], updatedAt }
```

- `src`/`avoid`: formas separadas por `|`, `*` = cualquier final (como `sourcePattern` de COMeT).
- Reglas de serie: `app/data/rules-default.json`. El usuario guarda solo sus cambios
  (`rules.overrides[id]`), sus reglas (`rules.user`) y lápidas (`rules.tombstones`). Restaurar = borrar
  el override.

## 8. Módulos de revisión

Ids: `grammar`, `fidelity`, `integrity`, `style`, `coherence`, `conventions`, `verifier`, `coldread`,
más la Capa 0 `local`. Formato de respuesta de la IA (y de una IA externa):

```
<unidad> | <CAT> | <SEV> | <cita exacta> | <sugerencia> | <motivo>
FIN <n>
```

## 9. Estado de la versión 1 (2026-11-04) y detalles de implementación

- **Formatos.** `writeReplacements(model, repl, opts)` admite en DOCX `{ acceptRevisions, removeComments }`.
  Las copias enmascaradas usan los dos, para que no quede texto borrado ni comentarios con datos reales.
  En XLSX las celdas tapadas por una combinación llevan `merged:true` (el visor las omite). Los números y
  las fórmulas enmascarados pasan a texto (`inlineStr`). No se enmascaran encabezados ni pies de página
  de DOCX, notas del orador de PPTX ni comentarios de celda de XLSX.
- **Prueba de enmascarado.** `gateway.callAI` exige `masked: true` (lo pone solo `runner.js`, que construye
  los prompts con `session.masked`). No hay una marca dentro del texto.
- **Sin enmascarar** (2026-11-09, decisión del usuario): un proyecto marcado así en Archivos
  (`project.unmasked`: texto ya publicado) tiene `session.unmasked`, sus textos «enmascarados» son los
  reales (las entidades se siguen detectando para Nombres oficiales) y las llamadas llevan
  `unmaskedProject: true`, que la puerta acepta para cualquier proveedor. Las instrucciones pierden la
  línea de los datos ocultos (`prompts.withoutTags`). Se pregunta al marcarlo, no pasa a otros proyectos
  y se ve en la barra de pasos, Enmascarar, Revisar, el plan y el informe.
- **Llamadas fusionadas.** Se resuelve el modelo con el primer módulo (`module`) y el gasto se anota con
  `usageModule` (`fidelity+integrity`).
- **Capa 0.** `review/local-checks.js` hace estas comprobaciones:
  - cifras y etiquetas por párrafo;
  - formas distintas de una entidad;
  - párrafos sin pareja o sin traducir;
  - longitud y número de oraciones;
  - limpieza (palabras repetidas, espacios, signos de apertura y cierre);
  - mismo original con traducciones distintas;
  - paralelismo de los hermanos (agrupados por tipo de numeración);
  - convenciones de resoluciones (fórmulas, cursiva, `fixedPhrases` de `conventions.json`);
  - formato de millares;
  - reglas sin IA.

  El corrector ortográfico local (Hunspell) se retiró el 2026-11-05 a petición del usuario: la
  ortografía la corrige Word, y el módulo de Gramática ya no la revisa.
- **Fase 6, completa.** Incluye el «puente» para proveedores sin CORS (campo `relayUrl` del perfil), la
  similitud semántica y el modo diferido; los dos últimos se describen en el §10.
- **Pruebas.** `node tests/run-all.mjs` ejecuta estas cuatro:
  - la regla ASCII;
  - `formats.test.mjs` (escritura de los tres formatos, verificada con python-docx, python-pptx y
    openpyxl);
  - `ai-sync.test.mjs` (adaptadores, registro, puerta de salida, uso y sincronización);
  - `app.e2e.mjs`.

  `app.e2e.mjs` recorre la aplicación completa en Chromium con un proveedor simulado:
  - enmascarado y exportación;
  - Alt+E;
  - IA externa;
  - Capa 0 con errores provocados;
  - fusión, cascada y verificador;
  - aceptar y exportar el DOCX con cambios y comentarios;
  - reglas;
  - proyecto `.umbra`;
  - PPTX y XLSX.

  Los documentos de prueba se generan con `tests/fixtures/make_fixtures.py` y
  `tests/fixtures/make_e2e_fixtures.py`.

## 10. Fase 6: similitud semántica y modo diferido

### Similitud semántica (`review/semantic.js`, `ai/embeddings.js`)
- **Motor local:** `transformers.js` 3.7.6 incluido en `app/libs/transformers/` (Apache 2.0) con el modelo
  `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (q8). El primer uso descarga el motor
  `onnxruntime-web` (unos 22 MB, cdn.jsdelivr.net) y el modelo (unos 120 MB, huggingface.co); después
  quedan en la caché del navegador. Lee el texto real, que no sale del ordenador. Usa WebGPU si existe y,
  si no, WASM.
- **Motor por API:** `gateway.embedTexts()` envía solo texto enmascarado y anota el gasto. Llama a Gemini
  `models/{m}:batchEmbedContents` (`taskType: SEMANTIC_SIMILARITY`) o a `/embeddings` de Mistral y de los
  compatibles con OpenAI.
- **Funcionamiento:**
  - las oraciones de cada pareja se comparan también con las de los párrafos vecinos;
  - el umbral se adapta al documento (mediana − k·MAD, con k = 3,5 en sensibilidad normal y 2,5 en alta);
  - una oración del original sin equivalente da `OMI`, una de la traducción da `ADD`, y un párrafo de una
    sola oración da `MIST`;
  - estos hallazgos sustituyen a los de «oraciones» y «longitud» del mismo párrafo.
- **Cascada:** los párrafos sospechosos de la Capa 0 (`semantic`, `sentences`, `length`, `numbers`,
  `tags`) pasan también al modelo «a fondo» de Integridad y Fidelidad (`runPlan`, `hooks.localFlags`).
- **Configuración:** en `module_cfg.local`, con los campos `semantic` (`ask`, `off`, `local` o `api`),
  `semModel`, `semProvider`, `semApiModel` y `semSensitivity`.

### Modo diferido (`ai/batch.js`, `review/deferred.js`)
- **Formatos.** Están tomados de los SDK oficiales (`@google/genai` 2.32, `openai` 7.50,
  `@mistralai/mistralai` 3.5 y la API Message Batches de Anthropic):
  - Gemini: `models/{m}:batchGenerateContent` con `batch.inputConfig.requests.requests[]`; el estado está
    en `metadata.state` y los resultados en `metadata.output.inlinedResponses.inlinedResponses[]`.
  - Anthropic: `/v1/messages/batches`, con `results_url` en JSONL.
  - OpenAI: `/v1/files` (`purpose: batch`, JSONL) y después `/v1/batches`; los resultados se descargan
    de `/v1/files/{id}/content`.
  - Mistral: `/v1/batch/jobs` con `requests` en línea; los resultados se leen con `?inline=true`.
  - Un perfil compatible con OpenAI solo usa lotes si lleva `batch: true` (casilla del perfil).
- **Qué va en el lote.** Van solo la primera pasada (los lotes de cribado) y las llamadas de esqueleto,
  agrupadas por módulo. El plan se serializa (`serializePlan`) en `project.deferred[]` con las claves
  `g{grupo}b{lote}` y `s{n}`.
- **Al terminar.** Cuando llegan todas las respuestas, `runPlan(restorePlan(...), { prefetched })` analiza
  las respuestas guardadas y completa al momento, a precio normal, los lotes cortados, la cascada «a fondo»
  y el verificador.
- **Seguimiento.** UMBRA consulta el estado cada 60 s mientras la página está abierta, y también al
  reabrir el proyecto.
- **Gasto.** Se anota con el modelo `<id>#batch`; `priceFor` lo cobra al 50 % del precio del modelo.
- **Pruebas:** `tests/phase6.e2e.mjs`. El simulador `tests/mock-ai.mjs` imita las cuatro APIs de lotes y
  las de *embeddings*. El modelo local real no se puede descargar en las pruebas, así que se sustituye con
  `setLocalEmbedderFactory`.

## 11. Navegación por oraciones y tabla de hallazgos (2026-11-05)

Emula la navegación de Final Check de COMeT (comportamiento copiado; código nuevo, no importado).

- **`ui/nav.js`.**
  - Un segmento es una ORACIÓN: `sentenceSpans(text, lang)`, con el segmentador SRX (EN o FR para el
    original, ES para la traducción) y los desplazamientos medidos en `para.text`.
  - Los párrafos se emparejan por las unidades de la sesión. Las oraciones se emparejan por posición,
    y solo si los dos párrafos tienen el mismo número de oraciones (`peerSentence`). Si no, el otro
    lado se marca a nivel de párrafo (clase `.flash`, fija).
  - El resaltado usa la API de resaltado de CSS: `::highlight(um-seg)` para la oración y su pareja, y
    `::highlight(um-focus)` para el texto exacto de un hallazgo.
  - Al pulsar una oración, la hoja pulsada no se mueve: la otra se desplaza hasta poner la pareja a la
    misma altura (`alignOther`). Ir a un hallazgo o a un lugar centra las dos (`centerIn`).
  - ← y → recorren las oraciones; al pasar el ratón por un párrafo, su pareja se recuadra.
  - `preview.js` guarda en cada nodo de texto su desplazamiento (`__o`), y en cada etiqueta, `__o` y
    `__e`. `domPos`, `rangeOf` y `offsetAt` convierten entre desplazamientos y posiciones del DOM.
    Seleccionar un hallazgo ya no redibuja las hojas; después de redibujarlas, `nav.refresh()`
    vuelve a pintar las marcas.
  - `findingPlace(session, f)` da la oración de un hallazgo en las dos lenguas y su etiqueta
    «§párrafo.oración». La usan la lista, la tabla y el Excel para valorar.
- **`ui/findings-window.js`.** La tabla de hallazgos en una ventana aparte, como la de
  Transformations:
  - Se abre con `window.open('', 'umbra-findings', ...)` en el mismo origen. Su DOM se construye desde
    la ventana principal, y sus filas llaman directamente a la principal.
  - La ventana no guarda datos: se redibuja con cada evento `findings` o `finding`.
- **Entidades.**
  - La lista muestra por defecto solo las que tienen un problema.
  - «Ver dónde no cuadra» recorre las parejas de párrafos con un recuento distinto (`problemPlaces`)
    y marca las oraciones con `nav.focusUnit`.
  - «Emparejar…» (antes «Fusionar») propone primero las entidades que solo están en la otra lengua.
- **Excel para valorar** (`exportFeedbackXlsx`). Tiene una fila por hallazgo y las columnas «Su
  valoración» (con lista desplegable: `dataValidations` añadido con JSZip, porque SheetJS Community no
  la escribe), «Gravedad correcta» y «Comentario». Puede llevar el texto real o el enmascarado.
- **Fidelidad.**
  - Es de sentido: las instrucciones excluyen los cambios de estructura, de orden y de voz, las formas
    oficiales completas, los artículos y las preposiciones.
  - Los hallazgos cuya propuesta es idéntica a la cita se descartan al leer la respuesta
    (`parseFindings`).

## 12. Revisión solo con IA, sin artículos en las etiquetas (2026-11-05)

Ahora el objetivo, en palabras del usuario, es una revisión de fondo, del contenido, hecha por IA como la haría
un revisor humano. Las comprobaciones basadas en reglas ya las hacen el QA Checker y el Final Check de COMeT,
y aquí solo añadían ruido.

- **Retirado** (ver el historial de git):
  - las comprobaciones sin IA (`review/local-checks.js`);
  - la similitud semántica (`review/semantic.js`, `ai/embeddings.js`, `libs/transformers`);
  - el sistema de reglas (`rules/*`, `ui/rules-editor.js`, `data/rules-default.json`) y los perfiles.

  Lo que se describe de ellos en los §9 y §10 queda como historia.
- **Instrucciones** (`review/prompts.js`):
  - Son cortas, porque viajan una vez por lote.
  - Cada tarea dice qué buscar y también qué NO es de su competencia.
  - La Fidelidad es solo de sentido. Su prueba es: «¿el lector entendería algo distinto?».
- **Exigencia por módulo** (`strictness`, valores `grave`, `normal` o `estricta`):
  - Va en el prompt.
  - El ejecutor la impone además: descarta las gravedades que no se pidieron (`STRICT_ALLOWED`).
  - Por defecto es `grave` en Fidelidad, Integridad y Lectura en frío, y `normal` en el resto.
- **Respuestas cortadas** (`runner._runBatch`):
  - Ante un `TRUNCATED` del proveedor, o una respuesta sin `FIN`, se conservan las líneas completas.
  - Después se pregunta de nuevo por el resto, partido en mitades si hace falta (hasta 4 niveles).
  - Si un solo párrafo no cabe, se anota el error y los demás lotes siguen.
  - Gemini 2.5 y posteriores reciben `maxOutputTokens` de al menos 32768, porque su razonamiento cuenta
    contra ese límite.
  - Los lotes por defecto son más pequeños: 1100 palabras en los módulos bilingües y 1800 en los de solo
    español.
- **Etiquetas sin artículo**: `{ORGANO2}` es la misma en las dos lenguas. `TAG_RE` sigue leyendo
  `{la ORGANO2}` en textos antiguos.
- **Navegación** (`ui/nav.js`):
  - Cuando los dos párrafos no tienen el mismo número de oraciones, `alignSentences` las alinea con una
    programación dinámica (1-1, 1-2, 2-1, 1-0, 0-1). Usa la longitud y, como anclas, las entidades comunes.
  - Si un lado no tiene párrafo, se marca el más cercano (`nearestPara`).
  - La entidad que se mira lleva la clase `.hot` (brillo rojo).
- **Enmascarar** (`ui/mask-view.js`):
  - Al pulsar una tarjeta se navega a la entidad.
  - El tooltip de una etiqueta muestra solo la forma oculta, y su pareja recibe la clase `.glow`.
  - El menú contextual «Desenmascarar» de una frase deja ver su texto real y el de su pareja hasta el
    siguiente clic en otra frase.
  - `pairPicker` y `rankCandidates` ofrecen un buscador y una sugerencia automática en «Emparejar» y en
    Alt+E. La sugerencia se basa en:
    - el mismo párrafo;
    - estar sin pareja;
    - la misma sigla en otro orden (UNDP/PNUD);
    - una sigla y su nombre completo;
    - la misma cifra;
    - una forma corta;
    - raíces comunes.
- **Excel para valorar**: `dataValidations` se inserta antes de `ignoredErrors`. El orden del esquema
  importa a Excel y, si no se respeta, Excel «repara» el archivo.
- **Ajustes**:
  - `preselectSettingsSection` evita montar dos secciones seguidas.
  - El editor de reglas, retirado, era el que duplicaba contenido: guardaba su contenedor en una variable
    del módulo y lo compartían dos montajes asíncronos.

## 13. Calibración con el informe del usuario, Nombres oficiales y banco de pruebas (2026-11-05)

- **Instrucciones** (`review/prompts.js`): están calibradas con los casos del informe de revisión del usuario.
  - **Fidelidad**:
    - complemento compartido;
    - conector jurídico leído como temporal;
    - tiempo o aspecto que cambia los hechos;
    - modificador o salvedad desplazados;
    - exclusión leída como adición;
    - comparativo leído como superlativo;
    - presuposición;
    - connotación;
    - acepción.
  - **Integridad**:
    - palabras sueltas con alcance (potential, existing, where, strict, some, largely, relevant);
    - fórmulas jurídicas rebajadas;
    - paréntesis;
    - incisos;
    - partes de nombres.
  - **Gramática**:
    - régimen;
    - «lo informara»;
    - paralelismo;
    - correlación de tiempos;
    - coma de cierre de inciso.
  - La ortotipografía (ordinales, espacios, mayúsculas) queda fuera.
  - **Gravedad**: se mide por el efecto en lo que se entiende, no por el tamaño del cambio.
- **Nombres oficiales** (`review/names.js` y `gateway.callAINames`):
  - Es una llamada con la tabla de nombres reconocidos:
    - una fila por forma de la traducción;
    - con las formas del original;
    - de las categorías ORG, ORGANO, CARGO, PAIS y LUGAR.
  - La tabla se construye y se valida dentro de la puerta de salida: nada de personas, cifras, fechas,
    símbolos, URL ni términos propios, y nada que parezca una frase.
  - Hay un hallazgo por cada aparición de la forma señalada.
  - Los nombres compuestos que UMBRA no reconoce siguen en el texto visible. Los ven Fidelidad e
    Integridad, y entran en la tabla si se añaden con Alt+E o al diccionario.
- **Banco de pruebas** (`tools/make_bench.py` genera `app/data/calibration/banco_en.docx`, `banco_es.docx` y
  `banco.json`; la evaluación está en `review/bench.js`):
  - Contiene 31 párrafos: los casos del informe y 5 párrafos correctos.
  - Un hallazgo acierta si está en el párrafo y su cita, su propuesta o su motivo contienen una de las
    claves del error.
  - Todo lo demás es ruido.
  - Desde Archivos (o Más, en Revisar y Corregir):
    - se carga como un proyecto aparte;
    - muestra el resultado por módulo;
    - copia un resumen para el chat.

## 14. Interfaz en cinco pasos (2026-11-06)

El usuario eligió entre seis diseños (lienzo «UMBRA · Alternativas de interfaz») la combinación
**Foco** para preparar y **Consola** para corregir.

- **Armazón** (`index.html`, `main.js`):
  - barra lateral con los pasos `files`, `mask`, `review`, `correct` y `export` (botones
    `.step[data-view]`), cada uno con una línea de estado (`#st-<paso>`) y una marca cuando está hecho;
  - al pie: Ajustes y proveedores (`.step[data-view="settings"]`), Proyectos, Guía, modo oscuro,
    sincronización y gasto de la sesión;
  - la barra se pliega sola en Enmascarar y Corregir (`.app.compact`); el botón de arriba la fija;
  - encima de cada vista, `#topbar`: el título (`#vtitle`) y las herramientas de la vista (`#tools`).
- **Archivos** (`main.js`): las dos casillas (`#drop-src`, `#drop-tgt`), Nuevo proyecto, Abrir
  proyecto (.umbra), Banco de pruebas y Proyectos recientes.
- **Revisar** (`ui/review-view.js`): una tarjeta por revisor (`#rv-modules .mchip[data-mod]`) con
  casilla, descripción sencilla (`plain` en `module-list.js`), exigencia, modelo y coste estimado;
  aviso de privacidad; pie fijo con Atrás, el resumen (`#rv-summary`) y **Revisar ahora** (`#rv-run`,
  **Detener** mientras revisa). Al terminar pasa a Corregir. El avance se publica con el evento
  `review-status` para la línea del paso.
- **Corregir** (`ui/correct-view.js`):
  - filtros: módulo (botones `#cx-mods`), estado y gravedad (`select[data-filter]`), búsqueda
    (`#cx-q`);
  - **Segmentos**: una fila por unidad con hallazgos visibles (`#rv-findings .cx-row`: N.º, original,
    traducción con las marcas, una etiqueta `.cx-badge[data-id]` por hallazgo). Al elegir un hallazgo
    se pintan en la fila la oración y su pareja (`um-seg`) y el texto exacto (`um-focus`), con los
    mismos `sentencePeers` y `rangeOf` de `nav.js`;
  - **Documento**: las dos hojas y la navegación por oraciones de siempre (`createNav`);
  - inspector (`#cx-insp`): gravedad, módulo y lugar, «Dice», la propuesta editable (`#cx-sug`; lo
    que se acepta es lo escrito: `edited` si difiere de la sugerencia), el motivo, Aceptar
    (`#cx-accept`; «Suprimir» si una adición queda vacía), Rechazar, Ignorar y Deshacer. Tras
    decidir pasa al siguiente de la lista tal como estaba;
  - teclas J, K, A, R, E (y ← → en Documento); Ctrl+Intro acepta desde la propuesta.
- **Exportar** (`ui/export-view.js`): opciones grandes agrupadas (traducción corregida, informes,
  documentos enmascarados, proyecto). Ajustes ya no tiene sección Exportar.
- **Enmascarar**: las categorías pasan al menú «Qué enmascarar» (sigue abierto mientras se cambian) y
  la lengua del original al menú Opciones.
- Iconos: `ui/icons.js` (trazos SVG; sin emojis).

## 15. Red de seguridad, lo enviado a la IA y personas en todo el documento (2026-11-20)

Ideas tomadas del módulo de anonimización de Wordscope (lista y patrones aplicados a todo lo que sale,
prueba y vista de lo enviado), adaptadas a UMBRA.

- **Personas en todo el documento** (`redact/entities.js`, `spreadPersons`): una persona reconocida por
  su tratamiento («Ms. Maria Ivanova») se enmascara también cuando su nombre completo o su apellido
  aparecen solos, en las dos lenguas y con la misma clave (`per:<apellido>`), luego con la misma etiqueta.
  Una forma de una sola palabra que también aparece en minúscula en los textos es una palabra corriente
  («Long» con «long-term») y no se propaga. Las personas no cuentan como «Formas distintas».
- **Red de seguridad** (`ai/leak-guard.js`):
  - `buildLeakGuard(entidades, { skip, texts })` reúne las formas reales de las entidades del proyecto
    (sin cifras sueltas, sin formas de menos de tres caracteres, sin palabras corrientes y sin las
    entidades con una aparición que el traductor dejó a la vista: `ent.skipped`);
  - `state.js` la rehace en cada enmascarado (`_syncGuard`) y la quita al cerrar el proyecto o si es
    «Sin enmascarar»;
  - la puerta de salida (`gateway.js`) la aplica al texto de `callAI` y de cada petición de los lotes
    diferidos, y `mask-view.js` al texto para una IA externa: cada forma real pasa a su etiqueta y un
    aviso lo dice (`onLeak` → `ui/sent-view.js`, `initLeakNotice`);
  - no toca la tabla de Nombres oficiales (marcada con un símbolo privado de `gateway.js`) ni un
    proyecto «Sin enmascarar».
- **Lo enviado a la IA** (`sentLog` en `leak-guard.js`, `ui/sent-view.js`): la puerta registra cada
  llamada tal como sale (módulo, modelo, hora, instrucciones, texto, lo que enmascaró la red), solo en
  memoria y hasta 300 llamadas; se borra al recargar o al abrir otro proyecto. En Corregir, «Ver lo
  enviado» enseña el párrafo del hallazgo tal como salió (o, sin registro, como se enviaría hoy); en el
  menú Más de Revisar y Corregir, «Lo enviado a la IA» lista todas las llamadas.
- `findings.anchorItem`: si la cita trae una etiqueta que el párrafo enmascarado no tiene (la puso la
  red), se busca entera en el texto real.

## 16. Ajustes a mano del enmascarado y siglas (2026-11-20)

- **Señalar su pareja** (tarjetas «Sin pareja» o «Recuento distinto»): el texto que se seleccione en la
  otra hoja se añade como término del proyecto unido a esa entidad (`startPick`, `onPickSelection`).
- **Ampliar** (clic derecho en una etiqueta): la aparición con la palabra anterior o la siguiente abre
  «Enmascarar selección»; los términos ganan a las listas cuando se pisan (`PRIORITY` en `detect.js`).
- Los nombres de varias palabras de las listas se reconocen aunque una palabra cambie de mayúscula a
  minúscula (`_caseVariant`): «southern Africa» = Southern Africa = «África Meridional».
- **Nombre y sigla**: una entidad escrita en el documento con su nombre y con su sigla conserva un número,
  una tarjeta y un recuento; las apariciones de la sigla llevan `{CATns}` (`tagShort`, `occTag`).
  `TAG_RE` lee la «s»; `rehydrate` devuelve la sigla de cada lengua para la etiqueta con «s» y el nombre
  para la otra. Nombre + sigla no cuenta como «Formas distintas».


## 17. Enmascarar: «Por resolver» y Emparejar en tabla (2026-11-20)

- La columna de entidades (`mask-view.js`) ya no tiene tarjetas: arriba, **Por resolver** (`pendingItems`,
  una línea por problema, en caché hasta el siguiente enmascarado) y, plegada, **Todas las etiquetas**
  (`entityTable`, una fila por entidad con el filtro de categoría). Cada línea: un punto (rojo: sin pareja;
  ámbar: recuento o formas), la etiqueta, una frase corta, los párrafos (§) y como mucho dos botones más
  el menú «…» (`entityMenu`: lugares, Señalar, Es la misma que…, Categoría, A mi diccionario, No
  enmascarar).
- Una entidad solo en el original cuya mejor candidata (`rankCandidates`: `strong` y puntuación ≥ 6) está
  solo en la traducción sale como **una** línea, «parecen la misma», con **Unir** (`merges[b] = a`) y **No
  son la misma**.
- Dos campos nuevos en `project.mask` (`defaultMaskSettings`; los proyectos antiguos sin ellos cargan
  igual): `okKeys { key: status }` («Está bien así»: no sale entre lo pendiente mientras tenga ese
  problema) y `notPairs ['a|b']` («No son la misma»). Reiniciar y Opciones los vacían.
- **Emparejar** (`pairPicker`): tabla Etiqueta | Original | Traducción | Por qué, con buscador, filtros
  (Mismo párrafo, Sin pareja, Solo la categoría), 8 filas y «Ver las N restantes»; la línea de abajo dice
  en qué etiqueta quedará (`_mergedTag`). La misma tabla sirve a «Enmascarar selección» (fila «No»).
- La entidad que se mira (`.hot`, que pone `nav.js`) lleva un anillo rojo grueso con halo, la etiqueta
  algo mayor y tres latidos (`um-hot`); dentro de una oración marcada, las etiquetas conservan su color
  (`.tk::highlight`).

## 18. Pretraducir (2026-12-04)

La app «Pretraducciones con tu estilo» (un artefacto de claude.ai del mismo autor) integrada como una pantalla
de UMBRA, encima de los cinco pasos.

- **Página y marco.** `app/pretrad.html` (con `css/pretrad.css` y `js/pretrad/app.js`) se muestra en un
  `iframe` dentro de `#view-pretrad`, que `main.js` monta la primera vez que se abre y mantiene vivo (las
  tandas siguen en marcha en otras pantallas). Abierta sola, la página va a `index.html#pretrad`. La barra de
  la vista no se ve en esa pantalla: Pretraducir tiene su propia cabecera y sus pestañas.
- **Mensajes con la página** (`aUmbra` en `app.js`, `initPretradBridge` en `main.js`; solo del propio marco y
  la misma dirección): `usage` (el contador de la barra lateral), `sent` («Lo enviado a la IA»), `help`
  (la ayuda de UMBRA sobre el marco; `null` la cierra), `pickModel` (el menú de modelos de un módulo, con
  `title`), `go: 'settings'` y `open: 'bitext'` («Revisar en UMBRA»: el original y la versión más reciente
  de cada segmento, abiertos con `handleBitext` como un proyecto nuevo, enmascarado como todos).
- **IA** (`js/pretrad/ai.js`): todo por la puerta de salida. Tres módulos propios (`modules.js`:
  `pretrad` deep, `pretradLearn` y `pretradNames` triage), con su modelo en Ajustes › Módulos (tarjeta
  Pretraducir) o desde la pantalla («Ajustes de IA»). Una pretraducción es `callAIPretrad` con el envío en
  partes: el bloque fijo (instrucciones y manual), las partes del documento (enmascaradas) y las partes
  `style`, `refs` y `legacy`, que van tal cual (tercera excepción). Al aprender de una referencia, la
  referencia es la parte `refs`. Traducir nombres usa `callAINames` (solo ORG, ORGANO, CARGO, PAIS y LUGAR;
  las personas, los nombres propios sin tipo y los términos no se envían). El envío diferido usa los lotes
  de UMBRA (`submitDeferredPretrad`, `pollDeferred`, `fetchDeferred`, `cancelDeferred`).
- **Red.** La de Pretraducir es su propia comprobación antes de enviar (`fugasEnvio`, sobre los segmentos,
  el contexto, la parte revisada, lo aprendido y las listas de normas): si un nombre oculto sigue a la vista,
  no envía nada y pregunta (enmascararlo, enviar de todos modos o cancelar). El marco no pone red en la
  puerta (`setLeakGuard`), que en él queda vacía.
- **Datos** (`js/pretrad/db.js`): la pequeña base de documentos para la que se escribió el código, sobre el
  almacén `misc` de IndexedDB (claves `pretrad/...`). No viaja en el archivo de sincronización; su copia es la de Pretraducir ›
  Datos (lee también las de la versión de claude.ai). «Borrar todos los datos de UMBRA» la borra.
- **Manual y Legacy.** UMBRA es público y no lleva manual: el traductor carga el suyo una vez (.md propio, la
  copia o el paquete de DeepL Assistant, o una copia de la app), igual que su Legacy (TXT original TAB
  traducción). Los dos se guardan en el navegador.
- **Enmascarado.** `js/pretrad/masker.js` es el de la app original sobre `redact/detect.js` (con la opción
  `nocase` de las listas y los gentilicios de `gazetteer.json`). Cada documento nuevo empieza enmascarado;
  desactivarlo (segunda excepción, por documento) se pregunta, y el resumen de la pantalla lo dice.
- **Proveedores** (`ai/providers.js`): respuesta en directo (`onText`) para Anthropic, Gemini y los
  compatibles con OpenAI (si un servidor contesta el JSON entero, se lee igual), caché del bloque fijo en una
  serie de tandas (`cachePrefix`, Anthropic) y búsquedas de la IA en Legacy y en las referencias (`tools`,
  Anthropic, hasta seis rondas).
- **Pruebas:** `tests/pretrad.e2e.mjs` (con el simulador: eventos SSE, `tool_use` y `echoSegments`).
