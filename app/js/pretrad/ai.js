/**
 * ai.js - Pretraducir's AI calls. All of them go through UMBRA's gateway (ai/gateway.js), with the
 * provider and model chosen for each Pretraducir module (modules.js) in Ajustes > Modulos:
 *
 *   sample(prompt, opts)          a masked text (learning from a revision, consolidating rules,
 *                                 correcting the warnings): callAI, masked unless the document is
 *                                 "Sin enmascarar" (opts.unmaskedDoc). With opts.parts instead of a
 *                                 prompt (learning from a reference): callAIPretrad.
 *   sample.json(prompt, opts)     the same, and the JSON value of the answer.
 *   sample.last                   the last answer (its usage and model, for the record).
 *   sample.pretranslate(opts)     a pretranslation: callAIPretrad, with opts.parts [{ kind, text }];
 *                                 the translator's Legacy and references go as they are (the owner's third
 *                                 exception), the rest masked.
 *   sample.names(rows, opts)      the names to translate, alone (callAINames: the names-table exception,
 *                                 the same categories as Nombres oficiales; never persons nor the text).
 *   sample.defer / poll / fetch / cancel   the deferred send (-50 %): submitDeferredPretrad and friends.
 *   sample.info(module)           which provider and model a module will use right now (no call).
 *
 * opts: { module, role, effort ('high'|'medium'|'low'|'' ), onText({ text }), signal, maxTokens, unmaskedDoc }.
 * Answers: { text, truncated, modelApplied, providerId, usage: { in, out, cr, cw, th }, cost }.
 * Errors are thrown as { code, umbraMsg, message } with Pretraducir's codes (cancelled, no_key, bad_key,
 * rate_limited, prompt_too_large, unmasked, upstream_error) and the gateway's own message to show.
 */

import { callAI, callAIPretrad, callAINames, submitDeferredPretrad, pollDeferred, fetchDeferred, cancelDeferred,
  deferredSupport } from '../ai/gateway.js';
import { resolveClient, getProvider, modelLabel, onRegistryChanged } from '../ai/registry.js';
import { onUsage } from '../ai/usage.js';
import { pretradModuleById } from './modules.js';

const MAX_TOKENS = 32000;

function _mod(opts) {
  const m = pretradModuleById(opts && opts.module) || pretradModuleById('pretrad');
  return { module: m.id, role: (opts && opts.role) || m.role };
}

const _thinking = (effort) => (effort === 'high' || effort === 'medium' || effort === 'low') ? effort : null;

function _usage(u) {
  const x = u || {};
  return { in: x.input || 0, out: (x.output || 0) + (x.thoughts || 0), cr: x.cached || 0, cw: 0, th: x.thoughts || 0 };
}

function _answer(r) {
  const cost = typeof r.cost === 'number' ? r.cost : null;
  // The cost travels in the usage too: Pretraducir's record (Gasto) keeps it as it was priced.
  return { text: r.text, truncated: false, modelApplied: r.modelId, providerId: r.providerId,
    usage: Object.assign(_usage(r.usage), { coste: cost }), cost, fallback: !!r.fallback };
}

/** A gateway error as Pretraducir shows it (a cut answer is not an error: it comes back marked). */
function _fail(e) {
  const code = e && e.code;
  if (code === 'TRUNCATED') return null;
  const map = { ABORTED: 'cancelled', NO_PROVIDER: 'no_key', NO_KEY: 'no_key', HTTP_401: 'bad_key', HTTP_429: 'rate_limited',
    HTTP_413: 'prompt_too_large', UNMASKED: 'unmasked', EMPTY: 'empty_completion' };
  let c = map[code] || 'upstream_error';
  if (/too long|too many tokens|context length|prompt is too long/i.test(String((e && (e.detail || e.message)) || ''))) c = 'prompt_too_large';
  const out = { code: c, umbraMsg: c === 'cancelled' ? '' : String((e && e.message) || e || ''), message: String((e && e.message) || ''),
    providerId: e && e.providerId, modelId: e && e.modelId };
  return out;
}

async function _run(fn) {
  try {
    return _answer(await fn());
  } catch (e) {
    const f = _fail(e);
    if (!f) {
      // The provider cut the answer: what it wrote comes back, marked as truncated.
      return { text: String(e.partial || ''), truncated: true, modelApplied: e.modelId || '', providerId: e.providerId || '',
        usage: _usage(e.usage), cost: null };
    }
    throw f;
  }
}

function _common(opts) {
  const o = opts || {};
  const m = _mod(o);
  return {
    module: m.module, role: m.role, thinking: _thinking(o.effort), signal: o.signal,
    onText: typeof o.onText === 'function' ? o.onText : undefined,
    maxTokens: o.maxTokens || MAX_TOKENS, project: o.project || '', file: o.file || '', words: o.words || 0
  };
}

const JSON_TAIL = '\n\nResponde solo con el objeto JSON, sin texto antes ni despu\u00e9s.';

async function _keep(p) {
  const r = await p;
  sample.last = r;
  return r;
}

export function sample(prompt, opts) {
  const o = opts || {};
  if (Array.isArray(o.parts)) {
    return _keep(_run(() => callAIPretrad(Object.assign(_common(o), {
      parts: o.parts, system: o.system || '', unmaskedDoc: o.unmaskedDoc === true
    }))));
  }
  return _keep(_run(() => callAI(Object.assign(_common(o), {
    prompt: String(prompt || ''), system: o.system || '',
    masked: o.unmaskedDoc !== true, unmaskedProject: o.unmaskedDoc === true || undefined
  }))));
}
sample.last = null;

sample.json = async (prompt, opts) => {
  const o = opts || {};
  const r = Array.isArray(o.parts)
    ? await sample('', Object.assign({}, o, { parts: o.parts.concat([{ kind: 'fixed', text: JSON_TAIL }]) }))
    : await sample(String(prompt || '') + JSON_TAIL, o);
  const v = parseJSON(r.text);
  if (v === undefined) throw { code: 'invalid_json', text: r.text, umbraMsg: 'La IA no ha respondido con el formato pedido. Vuelve a intentarlo.' };
  return v;
};

/** The JSON value in a model's answer (bare, inside ```json fences, or between the first { or [ and the last } or ]). */
export function parseJSON(text) {
  const t = String(text || '');
  const tryP = (s) => { try { return JSON.parse(s); } catch (_) { return undefined; } };
  let v = tryP(t.trim());
  if (v === undefined) { const m = t.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) v = tryP(m[1]); }
  if (v === undefined) {
    const a = t.search(/[{[]/), b = Math.max(t.lastIndexOf('}'), t.lastIndexOf(']'));
    if (a >= 0 && b > a) v = tryP(t.slice(a, b + 1));
  }
  return v;
}

sample.pretranslate = (opts) => {
  const o = opts || {};
  return _keep(_run(() => callAIPretrad(Object.assign(_common(o), {
    parts: o.parts || [], system: o.system || '', unmaskedDoc: o.unmaskedDoc === true,
    cacheParts: o.cacheParts || 0, cacheTtl: o.cacheTtl === '1h' ? '1h' : undefined, tools: Array.isArray(o.tools) && o.tools.length ? o.tools : undefined
  }))));
};

/**
 * rows: [{ n, cat, src }] (cat among ORG ORGANO CARGO PAIS LUGAR: the gateway refuses anything else).
 * The answer is the model's text; system holds what to do with the table and how to answer.
 */
sample.names = (rows, opts) => {
  const o = opts || {};
  return _keep(_run(() => callAINames(Object.assign(_common(Object.assign({ module: 'pretradNames' }, o)), {
    rows: (rows || []).map(r => ({ n: r.n, cat: r.cat, src: r.src, tgt: '\u2014' })), system: o.system || ''
  }))));
};

sample.defer = async (opts) => {
  const o = opts || {};
  const c = _common(o);
  try {
    return await submitDeferredPretrad({ module: c.module, role: c.role, unmaskedDoc: o.unmaskedDoc === true,
      requests: [{ key: o.key || 'tanda', parts: o.parts || [], system: o.system || '', maxTokens: c.maxTokens, thinking: c.thinking }] });
  } catch (e) { throw _fail(e) || e; }
};

/** -> { state: 'running'|'done'|'failed'|'cancelled'|'expired', message } */
sample.poll = async (job) => {
  try { return await pollDeferred(job); } catch (e) { throw _fail(e) || e; }
};

/** -> { text, truncated, usage, cost, error } of the one request of a finished job. */
sample.fetch = async (job, st, where) => {
  try {
    const res = await fetchDeferred(job, st, () => Object.assign({ module: 'pretrad' }, where || {}));
    const first = res.values().next().value || null;
    if (!first) return { error: 'El lote termin\u00f3 sin resultados.' };
    if (first.error) return { error: String(first.error) };
    const cost = typeof res.cost === 'number' ? res.cost : null;
    return { text: first.text || '', truncated: !!first.truncated, usage: Object.assign(_usage(first.usage), { coste: cost }), cost, model: job.model };
  } catch (e) { throw _fail(e) || e; }
};

/** Stops waiting for a job and asks the provider to cancel it. */
sample.cancel = async (job) => {
  try { return await cancelDeferred(job); } catch (e) { throw _fail(e) || e; }
};

/** Can this module send deferred right now? -> { ok, label } */
sample.deferOk = async (module) => {
  try { const m = _mod({ module }); const d = await deferredSupport(m.module, m.role); return { ok: !!d.ok, providerId: d.providerId, modelId: d.modelId }; }
  catch (_) { return { ok: false }; }
};

/**
 * Which provider and model the module will use now, for the screen:
 * -> { ok, providerId, providerName, modelId, label, adapter, tools, fallback, wanted, message }
 */
sample.info = async (module) => {
  const m = _mod({ module });
  try {
    const r = await resolveClient(m.module, m.role);
    const p = r.profile || (await getProvider(r.providerId)) || {};
    return { ok: true, providerId: r.providerId, providerName: p.name || r.providerId, modelId: r.modelId,
      label: modelLabel(p, r.modelId), adapter: p.adapter || '', tools: p.adapter === 'anthropic', fallback: !!r.fallback,
      wanted: r.wanted || null, source: r.source };
  } catch (e) {
    return { ok: false, message: String((e && e.message) || e) };
  }
};

/** fn() whenever the providers, keys or module choices change (also from UMBRA's own Ajustes). */
export function onAIChanged(fn) { return onRegistryChanged(fn); }

/** fn(entry) after every call this page records: the parent page adds it to its meter. */
export function onRecorded(fn) { return onUsage((totals, entry) => fn(entry)); }
