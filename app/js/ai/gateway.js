/**
 * gateway.js - The one door every AI call of UMBRA goes through.
 *
 * Origin: COMeT services/ai-service.js @ 04540f5 (adapted)  (complete() + usage record)
 *
 * callAI() resolves the module's provider and model (registry.js: the module's role, its other role,
 * the general choice, the first provider with a key), REFUSES text that has not been masked unless
 * the caller allows it AND the provider is local (trust 'local'), or the PROJECT is "Sin enmascarar"
 * (unmaskedProject: a text already published, the translator's own choice, made project by project in
 * Archivos and shown on every screen), calls the provider and records what
 * the call used (usage.js) - also when the provider cut the answer short (TRUNCATED), because those
 * tokens were spent too.
 *
 * The safety net (leak-guard.js): before a masked text leaves, any real form of an entity of the open
 * project still in it is replaced by its tag, and the user is warned. Every call is recorded as it was
 * sent ("Lo enviado a la IA").
 *
 * Ways out for text that is not masked, each chosen by the owner and shown on screen: the table of
 * institutional names (callAINames); a project or a Pretraducir document "Sin enmascarar" (a text
 * already published: unmaskedProject); and, only in Pretraducir, the translator's own Legacy and
 * references (callAIPretrad, the parts of kind OPEN_KINDS, 2026-12-04). No other.
 */

import { resolveClient, getProvider, getApiKey } from './registry.js';
import { recordUsage, costOf, priceFor, BATCH_SUFFIX } from './usage.js';
import { batchKind, submitBatch, pollBatch, batchResults, cancelBatch } from './batch.js';
import { guardText, logSent } from './leak-guard.js';

export const DEFAULT_TEMPERATURE = 0.2;

function _err(code, message, extra) {
  const e = new Error(message);
  e.code = code;
  if (extra) Object.assign(e, extra);
  return e;
}

/** May this text leave? Masked; or the project is "Sin enmascarar"; or allowed and the provider is local. */
const _mayLeave = (o, trust) => o.masked === true || o.unmaskedProject === true || (o.allowUnmasked === true && trust === 'local');
const _mayAsk = (o) => o.masked === true || o.unmaskedProject === true || o.allowUnmasked === true;

/** Marks the names table (built and checked in callAINames): the one text the net does not touch. */
const NAMES_TABLE = Symbol('names-table');
/** Marks a pretranslation prompt built in callAIPretrad: the net has looked at its masked parts. */
const PRETRAD_PROMPT = Symbol('pretrad-prompt');
/** A masked text, to be looked at by the net. */
const _watched = (o) => o.masked === true && o.unmaskedProject !== true && !o[NAMES_TABLE] && !o[PRETRAD_PROMPT];

const UNMASKED_MSG = 'El texto no est\u00e1 enmascarado: solo un proveedor local (de confianza "Local") puede recibirlo. ' +
  'Enmascara el documento o elige un proveedor local para este m\u00f3dulo.';

/** Rough token count of a text (characters / 3.8, as COMeT estimates). */
export function estimateTokens(text) {
  const s = String(text || '');
  return s ? Math.ceil(s.length / 3.8) : 0;
}

/**
 * callAI({ module, role, prompt, system, masked, allowUnmasked, project, file, words, thinking,
 *          maxTokens, temperature, signal })
 *   -> { text, usage, providerId, modelId, cost, fallback, source, wanted }
 * role: 'triage' (default) | 'deep'. masked must be true unless unmaskedProject === true (the project
 * is "Sin enmascarar") or allowUnmasked === true and the provider is local. Errors carry err.code: 'UNMASKED', 'NO_PROVIDER', and the providers' codes
 * (NETWORK, HTTP_401, HTTP_429, TRUNCATED with err.partial...), plus err.providerId / err.modelId.
 */
export async function callAI(opts) {
  const o = opts || {};
  // Refused before anything else when the caller did not even ask for a local provider.
  if (!_mayAsk(o)) throw _err('UNMASKED', UNMASKED_MSG);
  const r = await resolveClient(o.module || '', o.role || 'triage');
  if (!_mayLeave(o, r.trust)) {
    throw _err('UNMASKED', UNMASKED_MSG, { providerId: r.providerId, modelId: r.modelId });
  }

  // The safety net, then the record of what leaves.
  let prompt = String(o.prompt || '');
  let leaks = [];
  if (_watched(o)) { const g = guardText(prompt); prompt = g.text; leaks = g.hits; }
  if (o[PRETRAD_PROMPT]) { const g = o[PRETRAD_PROMPT](); prompt = g.prompt; leaks = g.leaks; }
  logSent({ module: o.usageModule || o.module || '', role: o.role || 'triage', providerId: r.providerId, modelId: r.modelId,
    system: o.system || '', prompt, leaks, unmasked: o.unmaskedProject === true || (!_watched(o) && !o[NAMES_TABLE] && !o[PRETRAD_PROMPT]),
    names: !!o[NAMES_TABLE], open: o[PRETRAD_PROMPT] ? o.openKinds : undefined, tools: o[PRETRAD_PROMPT] && o.tools ? o.tools.map(t => t.name) : undefined });

  let usage = null;
  const onUsage = (u) => { usage = u; };
  const record = () => recordUsage({
    module: o.usageModule || o.module || '', provider: r.providerId, model: r.modelId,
    usage: usage || { input: 0, cached: 0, output: 0, thoughts: 0 },
    project: o.project || '', file: o.file || '', words: o.words || 0
  });

  let text;
  try {
    text = await r.client.complete(prompt, o.system || '', {
      temperature: o.temperature !== undefined ? o.temperature : DEFAULT_TEMPERATURE,
      maxTokens: o.maxTokens,
      thinking: o.thinking || null,
      onUsage,
      signal: o.signal,
      // Pretraducir only: the answer as it is written, the cached start and its own searches.
      onText: typeof o.onText === 'function' ? o.onText : undefined,
      cachePrefix: o.cachePrefix || undefined,
      cacheTtl: o.cachePrefix && o.cacheTtl === '1h' ? '1h' : undefined,
      tools: o[PRETRAD_PROMPT] && Array.isArray(o.tools) && o.tools.length ? o.tools : undefined
    });
  } catch (e) {
    // Tokens the provider reported are spent even when the answer is unusable.
    if (usage) { try { await record(); } catch (_) {} }
    if (e && typeof e === 'object') { e.providerId = r.providerId; e.modelId = r.modelId; e.usage = usage; }
    throw e;
  }

  let cost = await record();
  if (cost === undefined) {
    try { cost = costOf(usage || {}, await priceFor(r.providerId, r.modelId)); } catch (_) { cost = null; }
  }
  return {
    text,
    usage: usage || { input: 0, cached: 0, output: 0, thoughts: 0 },
    providerId: r.providerId,
    modelId: r.modelId,
    cost: (typeof cost === 'number') ? cost : null,
    fallback: !!r.fallback,
    source: r.source,
    wanted: r.wanted || null
  };
}

// ------------------------------------------------------------------ the table of institutional names

const NAME_CATS = new Set(['ORG', 'ORGANO', 'CARGO', 'PAIS', 'LUGAR']);
const NOT_A_NAME = 'La lista de nombres contiene algo que no es un nombre de organismo, \u00f3rgano, cargo, pa\u00eds o lugar: no se env\u00eda.';

/**
 * callAINames({ rows:[{ n, cat, src, tgt }], module, role, system, ... }) -> as callAI.
 * The one exception to "only masked text": the user chose to have the official names checked, so the
 * table of public institutional names (never persons, figures, dates, symbols, URLs or the text) may
 * go out. The prompt is built HERE from rows that are checked one by one; nothing else can travel.
 */
export async function callAINames(o) {
  const rows = (o && o.rows) || [];
  if (!rows.length) throw _err('EMPTY', 'No hay nombres que revisar.');
  for (const r of rows) {
    if (!NAME_CATS.has(r.cat) || !Number.isInteger(r.n)) throw _err('UNMASKED', NOT_A_NAME);
    for (const form of String(r.src || '').split(' / ').concat([String(r.tgt || '')])) {
      const f = form.trim();
      // A name, not a sentence: short, no line breaks or separators, few lowercase content words
      // (verbs, nouns of a sentence), no final full stop.
      const lower = f.split(/\s+/).filter(w => /^[a-z\u00df-\u00ff]{4,}/.test(w)).length;
      if (!f || f.length > 160 || /[\n\r|{}]/.test(f) || f.split(/\s+/).length > 22 || lower > 6 || /[.!?;:]$/.test(f)) throw _err('UNMASKED', NOT_A_NAME);
    }
  }
  const prompt = 'NOMBRES (fila | categor\u00eda | original | traducci\u00f3n):\n' +
    rows.map(r => r.n + ' | ' + r.cat + ' | ' + r.src + ' | ' + r.tgt).join('\n') + '\n(FIN ' + rows.length + ')';
  return callAI(Object.assign({}, o, { prompt, masked: true, rows: undefined, [NAMES_TABLE]: true }));
}

// ------------------------------------------------------------------ pretranslation (Pretraducir)

/**
 * The THIRD exception (the owner's choice, 2026-12-04): in Pretraducir, the translator's own Legacy
 * (translation memory) and references (the bitexts and texts attached for a job, the style models among
 * them) travel as they are, so that the AI imitates them: in a pretranslation, and when it learns from a
 * reference. Only parts of these kinds; every other part of the prompt is the masked document and its
 * masked context, and the net looks at it. What the AI's searches return (tools: buscar_legacy,
 * buscar_referencias) comes from the same two sources.
 */
export const OPEN_KINDS = Object.freeze(['legacy', 'refs', 'style']);
const _OPEN = new Set(OPEN_KINDS);

/**
 * The prompt of some parts, the net on every part that must be masked.
 * -> { prompt, leaks, openKinds, prefix } (prefix: the first `cacheParts` parts as they leave).
 */
function _pretradPrompt(parts, unmaskedDoc, cacheParts) {
  let prompt = '', prefix = '';
  const leaks = [];
  const openKinds = new Set();
  (parts || []).forEach((p, i) => {
    let text = String((p && p.text) || '');
    if (text && _OPEN.has(p.kind)) openKinds.add(p.kind);
    else if (text && !unmaskedDoc) {
      const g = guardText(text);
      text = g.text;
      for (const h of g.hits) leaks.push(h);
    }
    prompt += text;
    if (i < (cacheParts || 0)) prefix += text;
  });
  return { prompt, leaks, openKinds: Array.from(openKinds), prefix };
}

/**
 * callAIPretrad({ module, role, parts:[{ kind, text }], system, unmaskedDoc, tools, cacheParts, onText,
 *   maxTokens, thinking, temperature, signal, project, file, words }) -> as callAI.
 * parts: the prompt in order. Kind 'legacy', 'refs' or 'style' (OPEN_KINDS) goes as it is; any other kind
 * is masked text (the caller masked it), watched by the net. unmaskedDoc: the document is "Sin enmascarar"
 * (the second exception, chosen document by document in Pretraducir), so nothing is watched. cacheParts:
 * how many parts at the start repeat in the next call of a series (marked for the provider's cache).
 * tools: the page's searches of the translator's Legacy and references (Anthropic only).
 */
export async function callAIPretrad(o) {
  const opts = Object.assign({}, o || {});
  const unmaskedDoc = opts.unmaskedDoc === true;
  const parts = Array.isArray(opts.parts) ? opts.parts : [];
  if (!parts.some(p => p && String(p.text || '').trim())) throw _err('EMPTY', 'No hay nada que enviar.');
  let built = null;
  const build = () => built || (built = _pretradPrompt(parts, unmaskedDoc, opts.cacheParts || 0));
  const pre = build();
  return callAI(Object.assign(opts, {
    prompt: pre.prompt, parts: undefined, openKinds: pre.openKinds,
    masked: !unmaskedDoc, unmaskedProject: unmaskedDoc || undefined,
    cachePrefix: pre.prefix && pre.prefix.length < pre.prompt.length ? pre.prefix : undefined,
    [PRETRAD_PROMPT]: build
  }));
}

/**
 * submitDeferredPretrad({ module, role, requests:[{ key, parts, system, maxTokens, thinking }], unmaskedDoc })
 *   -> job, as submitDeferred: the same rule as callAIPretrad, request by request.
 */
export async function submitDeferredPretrad(o) {
  const unmaskedDoc = !!(o && o.unmaskedDoc === true);
  const r = await resolveClient(o.module || '', o.role || 'triage');
  const key = await getApiKey(r.providerId);
  const reqs = (o.requests || []).map(q => {
    const g = _pretradPrompt(q.parts, unmaskedDoc, 0);
    logSent({ module: o.module || '', role: o.role || 'triage', providerId: r.providerId, modelId: r.modelId,
      system: q.system || '', prompt: g.prompt, leaks: g.leaks, unmasked: unmaskedDoc, open: g.openKinds, deferred: true });
    return Object.assign({ temperature: DEFAULT_TEMPERATURE }, q, { parts: undefined, prompt: g.prompt });
  });
  const job = await submitBatch(r.profile, key, r.modelId, reqs);
  return Object.assign(job, { providerId: r.providerId });
}

// ------------------------------------------------------------------ deferred batches (-50 %)

/** Can this module role run as a deferred batch? -> { ok, kind, providerId, modelId, profileName } */
export async function deferredSupport(module, role) {
  const r = await resolveClient(module || '', role || 'triage');
  const kind = batchKind(r.profile);
  return { ok: !!kind, kind, providerId: r.providerId, modelId: r.modelId, profileName: (r.profile && r.profile.name) || r.providerId };
}

/**
 * submitDeferred({ module, role, requests:[{ key, prompt, system, maxTokens, thinking }], masked })
 *   -> job { kind, id, model, providerId, submittedAt, total }
 * Same masking rule as callAI: only masked text leaves, unless the project is "Sin enmascarar" or the
 * provider is local and allowed.
 */
export async function submitDeferred(o) {
  if (!_mayAsk(o)) throw _err('UNMASKED', UNMASKED_MSG);
  const r = await resolveClient(o.module || '', o.role || 'triage');
  if (!_mayLeave(o, r.trust)) throw _err('UNMASKED', UNMASKED_MSG);
  const key = await getApiKey(r.providerId);
  const reqs = (o.requests || []).map(q => {
    const out = Object.assign({ temperature: DEFAULT_TEMPERATURE }, q);
    let leaks = [];
    if (_watched(o)) { const g = guardText(out.prompt); out.prompt = g.text; leaks = g.hits; }
    logSent({ module: o.module || '', role: o.role || 'triage', providerId: r.providerId, modelId: r.modelId,
      system: out.system || '', prompt: String(out.prompt || ''), leaks, unmasked: !_watched(o), deferred: true });
    return out;
  });
  const job = await submitBatch(r.profile, key, r.modelId, reqs);
  return Object.assign(job, { providerId: r.providerId });
}

async function _jobCtx(job) {
  const profile = await getProvider(job.providerId);
  if (!profile) throw _err('NO_PROVIDER', 'El proveedor de este lote ya no existe en Ajustes.');
  return { profile, key: await getApiKey(job.providerId) };
}

export async function pollDeferred(job) {
  const { profile, key } = await _jobCtx(job);
  return pollBatch(job, profile, key);
}

/**
 * The answers of a finished job: Map(key -> { text, usage, error, truncated }). Records the usage
 * of every answer at the batch price (model '<id>#batch'), attributed to the module of its request.
 * usageOf(key) -> { module, project, file, words } tells where each answer belongs.
 */
export async function fetchDeferred(job, last, usageOf) {
  const { profile, key } = await _jobCtx(job);
  const res = await batchResults(job, profile, key, last);
  let cost = 0;
  for (const [k, v] of res) {
    if (!v || !v.usage) continue;
    const where = (usageOf && usageOf(k)) || {};
    try {
      await recordUsage({ module: where.module || 'other', provider: job.providerId, model: job.model + BATCH_SUFFIX,
        usage: v.usage, project: where.project || '', file: where.file || '', words: where.words || 0 });
      const c = costOf(v.usage, await priceFor(job.providerId, job.model + BATCH_SUFFIX));
      if (typeof c === 'number') cost += c;
    } catch (_) {}
  }
  res.cost = cost;
  return res;
}

export async function cancelDeferred(job) {
  const { profile, key } = await _jobCtx(job);
  return cancelBatch(job, profile, key);
}

