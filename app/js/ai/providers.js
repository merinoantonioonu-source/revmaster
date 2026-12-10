/**
 * providers.js - The AI provider adapters. Every adapter builds a client with the same face:
 *   createClient(profile, modelId, apiKey) -> { name, model, adapter, providerId, complete(prompt, system, opts) }
 *   complete(...) -> Promise<string>   (opts: { temperature, maxTokens, thinking, onUsage, signal,
 *                                        onText, cachePrefix, tools })
 * and onUsage receives { input, cached, output, thoughts } as COMeT records it: `input` counts EVERY
 * token sent (`cached` of them served from the provider's cache), `output` the answer WITHOUT the
 * reasoning, `thoughts` the reasoning (billed as output).
 *
 * Origin: COMeT services/ai-providers/gemini-provider.js @ 04540f5 (adapted)
 * Origin: COMeT services/ai-providers/mistral-provider.js @ 04540f5 (adapted)
 * Origin: COMeT services/ai-providers/azure-openai-provider.js @ 04540f5 (adapted)
 * Origin: COMeT services/ai-providers/custom-openai-provider.js @ 04540f5 (adapted)
 *
 * What changed from COMeT:
 * - Errors carry err.code: NO_KEY, NO_URL, NETWORK, TIMEOUT, ABORTED, HTTP_401 (also 403 and a
 *   Gemini 400 about the key), HTTP_404, HTTP_429, HTTP_5XX, HTTP_<n>, EMPTY, TRUNCATED, REFUSED.
 *   TRUNCATED (the model hit maxTokens) carries err.partial = the text it wrote; usage is reported
 *   before the error is thrown, so the call is still recorded.
 * - NETWORK: a web page gets a bare TypeError both when the provider refuses calls from web pages
 *   (CORS) and when there is no connection. testConnection() tells the two apart with a no-cors probe.
 * - A NEW adapter for Anthropic (Messages API, direct browser access header).
 * - 'openai-compatible' (COMeT's custom provider) takes an optional profile.relayUrl: a user-owned
 *   relay/proxy that replaces the base URL, for providers that refuse calls from web pages. Any
 *   adapter takes it (and profile.baseUrl overrides the default address of the built-in ones).
 * - Every call takes an AbortSignal (opts.signal).
 * - For Pretraducir (2026-12-04), three optional settings the review modules do not use:
 *   onText({ text, delta }) asks for the answer as it is written (streaming: Anthropic, Gemini and the
 *   OpenAI style; Azure answers at once and does not call it); cachePrefix (Anthropic) marks the start of
 *   the prompt that repeats from one call to the next for the provider's cache; tools (Anthropic) are the
 *   page's own search functions [{ name, description, inputSchema, execute(input) }]: the model may call
 *   them and the client answers with what they return, up to five rounds.
 * This is the ONLY module that may fetch a provider (ARQUITECTURA: rules).
 */

export const ADAPTERS = [
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'mistral', label: 'Mistral' },
  { id: 'azure-openai', label: 'Azure OpenAI' },
  { id: 'anthropic', label: 'Anthropic (Claude)' },
  { id: 'openai-compatible', label: 'Compatible con OpenAI' }
];

export function adapterLabel(id) {
  const a = ADAPTERS.find(x => x.id === id);
  return a ? a.label : String(id || '');
}

const DEFAULT_MAX_TOKENS = 8192;
const DEFAULT_BASE = {
  gemini: 'https://generativelanguage.googleapis.com/v1beta',
  mistral: 'https://api.mistral.ai/v1',
  anthropic: 'https://api.anthropic.com/v1'
};
const AZURE_API_VERSION = '2024-06-01';

// ------------------------------------------------------------------ shared helpers

function _err(code, message, extra) {
  const e = new Error(message);
  e.code = code;
  if (extra) Object.assign(e, extra);
  return e;
}

function _trimUrl(u) { return String(u || '').trim().replace(/\/+$/, ''); }

/** The address a profile is called at: its relay, else its base URL, else the adapter's default. */
export function baseUrlOf(profile) {
  const p = profile || {};
  return _trimUrl(p.relayUrl) || _trimUrl(p.baseUrl) || DEFAULT_BASE[p.adapter] || '';
}

const NETWORK_MSG = (name) => 'No se ha podido llamar a ' + name + '. Puede que este proveedor no acepte llamadas ' +
  'desde una p\u00e1gina web (CORS) o que no haya conexi\u00f3n. Pulsa "Probar conexi\u00f3n" en Ajustes > Proveedores ' +
  'para saberlo, o usa otro proveedor.';

async function _send(url, init, name) {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (e && e.name === 'AbortError') throw _err('ABORTED', 'Llamada cancelada.');
    if (e && e.name === 'TimeoutError') throw _err('TIMEOUT', name + ' no ha respondido a tiempo.');
    // A failed call to a provider that answers a probe (the connection test works) was cut on the way: most
    // often a request too big for it or a program between the browser and the provider (antivirus, the
    // organization's proxy, a VPN, an extension). Say so, with the size of what was sent.
    const size = init && typeof init.body === 'string' ? init.body.length : 0;
    try { console.warn('UMBRA: llamada fallida a ' + name, url, Math.round(size / 1024) + ' KB', e); } catch (_) {}
    if (size > 200000 && await _reachable(url)) {
      throw _err('NETWORK', 'No ha llegado la llamada a ' + name + ', aunque ' + name + ' responde (la prueba de conexi\u00f3n funciona). ' +
        'Esta petici\u00f3n pesaba ' + _peso(size) + ': puede que sea demasiado grande para el proveedor o que un programa entre el navegador y ' +
        'el proveedor la haya cortado (antivirus, proxy de la organizaci\u00f3n, VPN o una extensi\u00f3n del navegador). Pruebe a enviar menos ' +
        '(en Pretraducir: contexto econ\u00f3mico, menos referencias o tandas m\u00e1s peque\u00f1as) o desde otra red.', { url, size });
    }
    throw _err('NETWORK', NETWORK_MSG(name) + (size ? ' (Petici\u00f3n de ' + _peso(size) + (e && e.message ? '; el navegador dice: ' + String(e.message).slice(0, 120) : '') + '.)' : ''), { url, size });
  }
}
const _peso = (n) => n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.round(n / 1024) + ' KB';

async function _readError(res) {
  let detail = '';
  let body = null;
  try {
    const text = await res.text();
    try { body = JSON.parse(text); } catch (_) { body = null; }
    if (body) {
      const e = Array.isArray(body) ? body[0] && body[0].error : body.error;
      detail = (e && (e.message || (typeof e === 'string' ? e : ''))) || body.message || body.detail || '';
      if (typeof detail !== 'string') detail = JSON.stringify(detail);
    } else {
      detail = String(text || '').slice(0, 300);
    }
  } catch (_) {}
  return { detail: String(detail || res.statusText || '').trim(), body };
}

function _httpError(status, name, detail) {
  let code, msg;
  if (status === 401 || status === 403) {
    code = 'HTTP_401';
    msg = name + ' rechaza la clave de API (' + status + '). Comprueba que la clave es correcta, est\u00e1 activa y no tiene restricciones de origen.';
  } else if (status === 404) {
    code = 'HTTP_404';
    msg = name + ' no encuentra la ruta o el modelo (404). Revisa la direcci\u00f3n y el nombre del modelo.';
  } else if (status === 429) {
    code = 'HTTP_429';
    msg = name + ' indica demasiadas solicitudes o cuota agotada (429). Espera un poco o revisa tu plan.';
  } else if (status >= 500) {
    code = 'HTTP_5XX';
    msg = name + ' tiene un error en su servidor (' + status + '). Vuelve a intentarlo m\u00e1s tarde.';
  } else {
    code = 'HTTP_' + status;
    msg = 'Error de ' + name + ' (' + status + ').';
  }
  if (detail) msg += ' Detalle: ' + String(detail).slice(0, 300);
  return _err(code, msg, { status, detail });
}

function _report(options, u) {
  if (typeof options.onUsage !== 'function') return;
  try { options.onUsage(u); } catch (_) {}
}

/** Did the caller ask for the answer as it is written? */
const _streams = (options) => typeof options.onText === 'function';

/** A server that ignored the request to stream answers the whole JSON at once: it is read as such. */
const _wholeJSON = (res) => {
  const t = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
  return /json/i.test(t) && !/event-stream/i.test(t);
};

function _say(options, text, delta) {
  try { options.onText({ text, delta }); } catch (_) {}
}

/**
 * Reads a server-sent events answer: onData(payload) for every event's "data:" lines (a JSON chunk, or
 * "[DONE]"). An error thrown by onData stops the reading and goes up as it is.
 */
async function _readSSE(res, onData, name) {
  if (!res.body || !res.body.getReader) {        // no stream to read: the whole body at once
    for (const block of String(await res.text()).split(/\r?\n\r?\n/)) _sseBlock(block, onData);
    return;
  }
  const rd = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { value, done } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let m;
      while ((m = /\r?\n\r?\n/.exec(buf))) {
        const block = buf.slice(0, m.index);
        buf = buf.slice(m.index + m[0].length);
        _sseBlock(block, onData);
      }
    }
    buf += dec.decode();
    if (buf.trim()) _sseBlock(buf, onData);
  } catch (e) {
    if (e && e.name === 'AbortError') throw _err('ABORTED', 'Llamada cancelada.');
    if (e && e.code) throw e;
    throw _err('NETWORK', 'Se ha cortado la conexi\u00f3n con ' + name + ' mientras respond\u00eda.');
  }
}

function _sseBlock(block, onData) {
  const data = String(block || '').split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n');
  if (data) onData(data);
}

function _jsonOr(s) {
  try { return JSON.parse(s); } catch (_) { return null; }
}

// OpenAI-style usage: completion_tokens INCLUDES the reasoning (Gemini reports it apart), so it is
// taken out and output + thoughts never counts the reasoning twice. (As COMeT.)
function _openaiUsage(data) {
  const u = (data && data.usage) || {};
  const thoughts = (u.completion_tokens_details && u.completion_tokens_details.reasoning_tokens) || 0;
  return {
    input: u.prompt_tokens || 0,
    cached: (u.prompt_tokens_details && u.prompt_tokens_details.cached_tokens) || 0,
    output: Math.max(0, (u.completion_tokens || 0) - thoughts),
    thoughts
  };
}

function _truncated(name, partial) {
  return _err('TRUNCATED', 'La respuesta de ' + name + ' se ha cortado: el modelo ha agotado el l\u00edmite de tokens ' +
    '(suele pasar con los modelos que razonan antes de contestar o con lotes demasiado grandes).', { partial: partial || '' });
}

function _empty(name, why) {
  return _err('EMPTY', 'Respuesta vac\u00eda de ' + name + (why ? ' (' + why + ')' : '') + '.');
}

function _refused(name, why) {
  return _err('REFUSED', name + ' no ha querido responder' + (why ? ' (' + why + ')' : '') + '.');
}

// ------------------------------------------------------------------ Gemini (from COMeT)

// Models Google has RETIRED, and the one it now sends their requests to. Called directly by the new
// name, as Google asks, so a saved choice of the old model keeps working when the redirection ends.
const RETIRED_MODELS = { 'gemini-3.5-flash': 'gemini-3.6-flash' };

// Only Gemini 1.x and 2.x take a TEMPERATURE. Since Gemini 3.6 Flash the sampling parameters have no
// effect, and Google has announced that its upcoming models will answer 400 INVALID_ARGUMENT to a
// request that carries them.
function _geminiTakesTemperature(model) {
  return /^gemini-[12](?:[.-]|$)/i.test(String(model || '').replace(/^models\//, '').trim());
}

// HOW MUCH THE MODEL REASONS before it answers ('minimal' | 'low' | 'high'). Gemini 3 and later take
// a level (thinkingLevel), Gemini 2.5 a budget of tokens (thinkingBudget: 0 turns it off on Flash; a
// Pro model takes no less than 128; -1 = dynamic). Null: nothing is sent, the model keeps its default.
function _geminiThinking(model, level) {
  if (!level) return null;
  const id = String(model || '').replace(/^models\//, '').trim().toLowerCase();
  const m = /^gemini-(\d+)(?:\.(\d+))?/.exec(id);
  if (!m) return null;
  const major = parseInt(m[1], 10), minor = parseInt(m[2] || '0', 10);
  if (major >= 3) return { thinkingLevel: level };
  if (major === 2 && minor >= 5) {
    if (level === 'minimal') return { thinkingBudget: /pro/.test(id) ? 128 : 0 };
    return { thinkingBudget: level === 'low' ? 1024 : -1 };
  }
  return null;
}
// What to try when a model answers 400 to a level: 'minimal' falls back to 'low' (never straight to
// the model's own default, which reasons the most), 'low' to no setting at all.
const _THINKING_FALLBACK = { minimal: 'low', low: null, medium: 'low', high: null };
// The levels a model refused (model + '|' + level): not sent to it again (this page's life).
const _REFUSED = new Set();

class GeminiClient {
  constructor(profile, model, apiKey) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    const id = String(model || 'gemini-2.5-flash').replace(/^models\//, '').trim();
    this.model = RETIRED_MODELS[id] || id;
    this.name = profile.name || 'Google Gemini';
    this.url = baseUrlOf(profile) + '/models/' + encodeURIComponent(this.model) + ':generateContent';
    this.streamUrl = baseUrlOf(profile) + '/models/' + encodeURIComponent(this.model) + ':streamGenerateContent?alt=sse';
  }

  async complete(prompt, systemPrompt, options = {}) {
    if (!this.apiKey) throw _err('NO_KEY', 'Falta la clave de API de ' + this.name + '.');
    const payload = {
      contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
      generationConfig: { maxOutputTokens: options.maxTokens || DEFAULT_MAX_TOKENS }
    };
    // Gemini 2.5 and later reason before they answer and those tokens count against maxOutputTokens:
    // with 8192 a long batch could be cut with no answer at all. They accept up to 65536; the cap
    // costs nothing (only tokens actually written are billed).
    if (/^gemini-(?:2\.5|[3-9])/i.test(this.model)) payload.generationConfig.maxOutputTokens = Math.max(payload.generationConfig.maxOutputTokens, 32768);
    // Temperature only where the model takes it. 0 is a valid value.
    if (_geminiTakesTemperature(this.model)) {
      payload.generationConfig.temperature = options.temperature !== undefined ? options.temperature : 0.7;
    }
    if (systemPrompt) payload.systemInstruction = { parts: [{ text: String(systemPrompt) }] };

    let level = options.thinking || null;
    while (level && _REFUSED.has(this.model + '|' + level)) level = _THINKING_FALLBACK[level] || null;
    const thinking = _geminiThinking(this.model, level);
    if (thinking) payload.generationConfig.thinkingConfig = thinking;

    const stream = _streams(options);
    const send = () => _send(stream ? this.streamUrl : this.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey },
      body: JSON.stringify(payload),
      signal: options.signal
    }, this.name);
    let res = await send();

    // A 400 to a request that carried a thinking setting: once more with the next level down, as long
    // as there is one. A level refused this way is not sent to this model again.
    while (res.status === 400 && level && payload.generationConfig.thinkingConfig) {
      _REFUSED.add(this.model + '|' + level);
      level = _THINKING_FALLBACK[level] || null;
      const next = _geminiThinking(this.model, level);
      if (next) payload.generationConfig.thinkingConfig = next;
      else delete payload.generationConfig.thinkingConfig;
      res = await send();
    }

    if (!res.ok) {
      const { detail } = await _readError(res);
      if (res.status === 400 && /api[ _-]?key/i.test(detail)) throw _httpError(401, this.name, detail);
      throw _httpError(res.status, this.name, detail);
    }
    let data;
    if (stream && !_wholeJSON(res)) {
      // Each event is a piece of the answer; the last ones carry the finish reason and the usage.
      let full = '', reason = '', usageMeta = null, feedback = null;
      await _readSSE(res, (payload) => {
        const j = _jsonOr(payload);
        if (!j) return;
        if (j.error) throw _httpError(j.error.code || 500, this.name, j.error.message || '');
        if (j.usageMetadata) usageMeta = j.usageMetadata;
        if (j.promptFeedback && j.promptFeedback.blockReason) feedback = j.promptFeedback;
        const c = j.candidates && j.candidates[0];
        if (c && c.finishReason) reason = c.finishReason;
        const ps = (c && c.content && Array.isArray(c.content.parts)) ? c.content.parts : [];
        const d = ps.filter(q => q && typeof q.text === 'string' && !q.thought).map(q => q.text).join('');
        if (d) { full += d; _say(options, full, d); }
      }, this.name);
      data = { usageMetadata: usageMeta || {}, promptFeedback: feedback,
        candidates: [{ finishReason: reason, content: { parts: [{ text: full }] } }] };
    } else {
      data = await res.json();
      if (stream) {
        const c0 = data && data.candidates && data.candidates[0];
        const t0 = ((c0 && c0.content && c0.content.parts) || []).filter(q => q && typeof q.text === 'string' && !q.thought).map(q => q.text).join('');
        if (t0) _say(options, t0, t0);
      }
    }
    // Google bills the reasoning (thoughtsTokenCount) as output too.
    const u = data.usageMetadata || {};
    _report(options, {
      input: u.promptTokenCount || 0,
      cached: u.cachedContentTokenCount || 0,
      output: u.candidatesTokenCount || 0,
      thoughts: u.thoughtsTokenCount || 0
    });
    const cand = data.candidates && data.candidates[0];
    const parts = (cand && cand.content && Array.isArray(cand.content.parts)) ? cand.content.parts : [];
    const text = parts.filter(p => p && typeof p.text === 'string' && !p.thought).map(p => p.text).join('');
    const reason = (cand && cand.finishReason) || '';
    if (data.promptFeedback && data.promptFeedback.blockReason) throw _refused(this.name, data.promptFeedback.blockReason);
    if (/^(SAFETY|PROHIBITED_CONTENT|BLOCKLIST|SPII|RECITATION)$/.test(reason)) throw _refused(this.name, reason);
    if (reason === 'MAX_TOKENS') throw _truncated(this.name, text);
    if (!text) throw _empty(this.name, reason);
    return text;
  }
}

// ------------------------------------------------------------------ OpenAI style (Mistral, compatible)

// Parameters a model refused with a 400 (model + '|' + what): not sent to it again. OpenAI's
// reasoning models want max_completion_tokens instead of max_tokens and take no temperature.
const _OAI_REFUSED = new Set();

class OpenAIStyleClient {
  constructor(profile, model, apiKey, kind) {
    this.kind = kind;                        // 'mistral' | 'openai-compatible'
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.model = String(model || '').trim();
    this.name = profile.name || (kind === 'mistral' ? 'Mistral' : 'Proveedor compatible con OpenAI');
    this.base = baseUrlOf(profile);
    // A local provider (Ollama, llama.cpp...) may need no key at all.
    this.keyOptional = kind === 'openai-compatible' && profile.trust === 'local';
  }

  // Tolerant endpoint: a pasted full path (.../chat/completions) is kept, otherwise it is added.
  _endpoint() {
    if (/\/chat\/completions\/?$/.test(this.base)) return this.base.replace(/\/+$/, '');
    return this.base + '/chat/completions';
  }

  async complete(prompt, systemPrompt, options = {}) {
    if (!this.apiKey && !this.keyOptional) throw _err('NO_KEY', 'Falta la clave de API de ' + this.name + '.');
    if (!this.base) throw _err('NO_URL', 'Falta la direcci\u00f3n base de ' + this.name + '.');
    if (!this.model) throw _err('NO_MODEL', 'Falta el nombre del modelo de ' + this.name + '.');

    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: String(systemPrompt) });
    messages.push({ role: 'user', content: String(prompt || '') });
    const payload = { model: this.model, messages };
    const stream = _streams(options);
    if (stream) payload.stream = true;
    const maxT = options.maxTokens || DEFAULT_MAX_TOKENS;
    const temp = options.temperature !== undefined ? options.temperature : 0.7;
    const tag = (what) => this.base + '|' + this.model + '|' + what;
    const build = () => {
      delete payload.max_tokens; delete payload.max_completion_tokens; delete payload.temperature;
      if (_OAI_REFUSED.has(tag('max_tokens'))) payload.max_completion_tokens = maxT;
      else payload.max_tokens = maxT;
      if (!_OAI_REFUSED.has(tag('temperature'))) payload.temperature = temp;
      // The usage comes in a last chunk only if asked for (some servers refuse the option: then without).
      delete payload.stream_options;
      if (stream && !_OAI_REFUSED.has(tag('stream_options'))) payload.stream_options = { include_usage: true };
    };
    build();

    const headers = { 'Content-Type': 'application/json', 'Accept': stream ? 'text/event-stream' : 'application/json' };
    if (this.apiKey) headers.Authorization = 'Bearer ' + this.apiKey;
    const send = () => _send(this._endpoint(), {
      method: 'POST', headers, body: JSON.stringify(payload), signal: options.signal
    }, this.name);

    let res = await send();
    // A 400 that names one of the two parameters some models refuse: once more without it.
    for (let i = 0; i < 3 && res.status === 400; i++) {
      const { detail } = await _readError(res.clone());
      let changed = false;
      if (/stream_options/.test(detail) && payload.stream_options) { _OAI_REFUSED.add(tag('stream_options')); changed = true; }
      else if (/max_tokens/.test(detail) && !_OAI_REFUSED.has(tag('max_tokens'))) { _OAI_REFUSED.add(tag('max_tokens')); changed = true; }
      else if (/temperature/i.test(detail) && !_OAI_REFUSED.has(tag('temperature'))) { _OAI_REFUSED.add(tag('temperature')); changed = true; }
      if (!changed) break;
      build();
      res = await send();
    }

    if (!res.ok) {
      const { detail } = await _readError(res);
      throw _httpError(res.status, this.name, detail);
    }
    let data;
    if (stream && !_wholeJSON(res)) {
      let full = '', reason = '', usage = null, inner = '';
      await _readSSE(res, (payload) => {
        if (payload.trim() === '[DONE]') return;
        const j = _jsonOr(payload);
        if (!j) return;
        if (j.error && j.error.message) inner = j.error.message;
        if (j.usage) usage = j.usage;
        const c = j.choices && j.choices[0];
        if (!c) return;
        if (c.finish_reason) reason = c.finish_reason;
        const dc = c.delta && c.delta.content;
        const d = Array.isArray(dc) ? dc.map(x => (x && typeof x.text === 'string') ? x.text : '').join('') : (typeof dc === 'string' ? dc : '');
        if (d) { full += d; _say(options, full, d); }
      }, this.name);
      data = { usage: usage || {}, choices: [{ finish_reason: reason, message: { content: full } }] };
      if (inner) data.error = { message: inner };
    } else {
      data = await res.json();
      if (stream) {
        const m0 = data && data.choices && data.choices[0] && data.choices[0].message;
        const t0 = m0 && typeof m0.content === 'string' ? m0.content : '';
        if (t0) _say(options, t0, t0);
      }
    }
    _report(options, _openaiUsage(data));
    const choice = data.choices && data.choices[0];
    const content = choice && choice.message && choice.message.content;
    const text = Array.isArray(content)
      ? content.map(c => (c && typeof c.text === 'string') ? c.text : '').join('')
      : (typeof content === 'string' ? content : '');
    const reason = (choice && choice.finish_reason) || '';
    // Some providers (OpenRouter among them) answer 200 with an error inside.
    const inner = (data.error && data.error.message) || (choice && choice.error && choice.error.message);
    if (!text && inner) throw _err('HTTP_200_ERROR', 'Error de ' + this.name + ': ' + inner);
    if (reason === 'content_filter') throw _refused(this.name, 'filtro de contenido');
    if (reason === 'length') throw _truncated(this.name, text);
    if (!text) throw _empty(this.name, reason);
    return text;
  }
}

// ------------------------------------------------------------------ Azure OpenAI (from COMeT)

class AzureClient {
  constructor(profile, model, apiKey) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.endpoint = baseUrlOf(profile);
    // The model of an Azure profile IS its deployment (the profile's deployment by default).
    this.deployment = String(model || profile.deployment || '').trim();
    this.model = this.deployment;
    this.apiVersion = String(profile.apiVersion || AZURE_API_VERSION).trim();
    this.name = profile.name || 'Azure OpenAI';
  }

  async complete(prompt, systemPrompt, options = {}) {
    if (!this.apiKey) throw _err('NO_KEY', 'Falta la clave de API de ' + this.name + '.');
    if (!this.endpoint) throw _err('NO_URL', 'Falta el endpoint de ' + this.name + '.');
    if (!this.deployment) throw _err('NO_MODEL', 'Falta el nombre del deployment de ' + this.name + '.');
    const url = this.endpoint + '/openai/deployments/' + encodeURIComponent(this.deployment) +
      '/chat/completions?api-version=' + encodeURIComponent(this.apiVersion);
    const messages = [];
    if (systemPrompt) messages.push({ role: 'system', content: String(systemPrompt) });
    messages.push({ role: 'user', content: String(prompt || '') });
    // As COMeT: only the messages (a reasoning deployment refuses temperature and max_tokens).
    const res = await _send(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'api-key': this.apiKey },
      body: JSON.stringify({ messages }),
      signal: options.signal
    }, this.name);
    if (!res.ok) {
      const { detail } = await _readError(res);
      if (res.status === 404) {
        throw _err('HTTP_404', 'Deployment "' + this.deployment + '" no encontrado (404). Revisa el nombre y el endpoint.', { status: 404, detail });
      }
      throw _httpError(res.status, this.name, detail);
    }
    const data = await res.json();
    _report(options, _openaiUsage(data));
    const choice = data.choices && data.choices[0];
    const text = choice && choice.message && typeof choice.message.content === 'string' ? choice.message.content : '';
    const reason = (choice && choice.finish_reason) || '';
    if (reason === 'content_filter') throw _refused(this.name, 'filtro de contenido de Azure');
    if (reason === 'length') throw _truncated(this.name, text);
    if (!text) throw _empty(this.name, reason);
    return text;
  }
}

// ------------------------------------------------------------------ Anthropic (new)

// Version of a Claude model id: 'claude-sonnet-5-5' -> [5, 5]; 'claude-3-5-sonnet-...' -> [3, 5].
function _claudeVersion(model) {
  const id = String(model || '').toLowerCase();
  let m = /^claude-(?:[a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(id);
  if (!m) m = /^claude-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(id);
  if (!m) return null;
  return [parseInt(m[1], 10), parseInt(m[2] || '0', 10)];
}

// Sampling parameters were removed on the Claude 4.7+ and 5.x models (a 400 if sent).
function _claudeTakesTemperature(model) {
  const v = _claudeVersion(model);
  if (!v) return false;
  return v[0] < 4 || (v[0] === 4 && v[1] <= 6);
}

// Effort (output_config.effort) controls how much the model thinks on the current models: Opus 4.5+,
// the 4.6+ family and every 5.x model. UMBRA's 'minimal' is the lowest effort there is; 'medium' (only
// Pretraducir asks for it) is passed as it is.
function _claudeEffort(model, level) {
  if (!level) return null;
  const v = _claudeVersion(model);
  if (!v) return null;
  const opus45 = /opus/.test(String(model)) && v[0] === 4 && v[1] === 5;
  if (!(v[0] >= 5 || (v[0] === 4 && v[1] >= 6) || opus45)) return null;
  return level === 'high' ? 'high' : level === 'medium' ? 'medium' : 'low';
}

const _CLAUDE_REFUSED = new Set();

class AnthropicClient {
  constructor(profile, model, apiKey) {
    this.apiKey = apiKey ? String(apiKey).trim() : '';
    this.model = String(model || '').trim();
    this.name = profile.name || 'Anthropic';
    this.url = baseUrlOf(profile) + '/messages';
  }

  async complete(prompt, systemPrompt, options = {}) {
    if (!this.apiKey) throw _err('NO_KEY', 'Falta la clave de API de ' + this.name + '.');
    if (!this.model) throw _err('NO_MODEL', 'Falta el nombre del modelo de ' + this.name + '.');
    const text0 = String(prompt || '');
    // The start that repeats from one call to the next, marked for the cache (read at a fraction of the price).
    const cp = options.cachePrefix && text0.length > options.cachePrefix.length && text0.startsWith(options.cachePrefix) ? options.cachePrefix : '';
    const content = cp ? [{ type: 'text', text: cp, cache_control: options.cacheTtl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } }, { type: 'text', text: text0.slice(cp.length) }] : text0;
    const messages = [{ role: 'user', content }];
    const payload = {
      model: this.model,
      max_tokens: options.maxTokens || DEFAULT_MAX_TOKENS,
      messages
    };
    if (systemPrompt) payload.system = String(systemPrompt);
    if (_claudeTakesTemperature(this.model) && options.temperature !== undefined) payload.temperature = options.temperature;
    const effort = _CLAUDE_REFUSED.has(this.model + '|effort') ? null : _claudeEffort(this.model, options.thinking || null);
    if (effort) payload.output_config = { effort };
    const tools = Array.isArray(options.tools) ? options.tools.filter(t => t && t.name && typeof t.execute === 'function') : [];
    if (tools.length) payload.tools = tools.map(t => ({ name: t.name, description: t.description || '', input_schema: t.inputSchema || { type: 'object', properties: {} } }));
    const stream = _streams(options);
    if (stream) payload.stream = true;

    const send = () => _send(this.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      },
      body: JSON.stringify(payload),
      signal: options.signal
    }, this.name);

    const usage = { input: 0, cached: 0, output: 0, thoughts: 0 };
    let full = '';
    for (let round = 0; round < 6; round++) {
      let res = await send();
      // A model that refuses the effort setting: once more without it (and not again this page's life).
      if (res.status === 400 && payload.output_config) {
        const { detail } = await _readError(res.clone());
        if (/effort|output_config/i.test(detail)) {
          _CLAUDE_REFUSED.add(this.model + '|effort');
          delete payload.output_config;
          res = await send();
        }
      }
      if (!res.ok) {
        if (round) _report(options, usage);
        const { detail } = await _readError(res);
        throw _httpError(res.status, this.name, detail);
      }
      if (round && full) { full += '\n\n'; if (stream) _say(options, full, '\n\n'); }
      const asStream = stream && !_wholeJSON(res);
      const got = asStream ? await this._readStream(res, options, (d) => { full += d; _say(options, full, d); })
        : await this._readWhole(res);
      if (!asStream) {
        const t = got.blocks.filter(b => b && b.type === 'text' && typeof b.text === 'string').map(b => b.text).join('');
        full += t;
        if (stream && t) _say(options, full, t);
      }
      // input_tokens counts only the uncached part: every token sent = uncached + cache reads + cache
      // writes. output_tokens includes the thinking, which Anthropic does not report apart.
      const u = got.usage || {};
      const cachedRead = u.cache_read_input_tokens || 0;
      usage.input += (u.input_tokens || 0) + cachedRead + (u.cache_creation_input_tokens || 0);
      usage.cached += cachedRead;
      usage.output += u.output_tokens || 0;
      const reason = got.reason || '';
      if (reason === 'tool_use' && tools.length && round < 5) {
        // The model asks for one or more searches: their answers go back in the next round.
        const blocks = got.blocks.filter(Boolean);
        messages.push({ role: 'assistant', content: blocks });
        const results = [];
        for (const b of blocks.filter(x => x.type === 'tool_use')) {
          const t = tools.find(x => x.name === b.name);
          try {
            const r = t ? await t.execute(b.input || {}, { signal: options.signal }) : 'Herramienta desconocida.';
            results.push({ type: 'tool_result', tool_use_id: b.id, content: typeof r === 'string' ? r : JSON.stringify(r) });
          } catch (e) {
            results.push({ type: 'tool_result', tool_use_id: b.id, content: 'Error: ' + ((e && e.message) || String(e)), is_error: true });
          }
        }
        messages.push({ role: 'user', content: results });
        continue;
      }
      _report(options, usage);
      if (reason === 'refusal') {
        const cat = got.stopDetails && got.stopDetails.category;
        throw _refused(this.name, cat ? 'categor\u00eda ' + cat : 'negativa del modelo');
      }
      if (reason === 'max_tokens') throw _truncated(this.name, full);
      if (!full.trim()) throw _empty(this.name, reason);
      return full;
    }
    _report(options, usage);
    throw _err('EMPTY', this.name + ' ha pedido demasiadas b\u00fasquedas seguidas sin responder.');
  }

  async _readWhole(res) {
    const data = await res.json();
    return { blocks: Array.isArray(data.content) ? data.content : [], reason: data.stop_reason || '', usage: data.usage || {}, stopDetails: data.stop_details || null };
  }

  /** The Messages API as events: the blocks rebuilt (text, thinking with its signature, tool calls). */
  async _readStream(res, options, onDelta) {
    const blocks = [];
    let reason = '', stopDetails = null;
    const usage = {};
    await _readSSE(res, (payload) => {
      const j = _jsonOr(payload);
      if (!j) return;
      if (j.type === 'message_start') {
        const u = (j.message && j.message.usage) || {};
        for (const k of ['input_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens']) usage[k] = u[k] || 0;
      } else if (j.type === 'content_block_start') {
        const b = Object.assign({}, j.content_block);
        if (b.type === 'tool_use') { b._json = ''; b.input = {}; }
        blocks[j.index] = b;
      } else if (j.type === 'content_block_delta') {
        const b = blocks[j.index], d = j.delta || {};
        if (!b) return;
        if (d.type === 'text_delta') { b.text = (b.text || '') + d.text; onDelta(d.text); }
        else if (d.type === 'thinking_delta') b.thinking = (b.thinking || '') + d.thinking;
        else if (d.type === 'signature_delta') b.signature = (b.signature || '') + d.signature;
        else if (d.type === 'input_json_delta') b._json += d.partial_json || '';
      } else if (j.type === 'content_block_stop') {
        const b = blocks[j.index];
        if (b && b.type === 'tool_use') { b.input = (b._json && _jsonOr(b._json)) || {}; delete b._json; }
      } else if (j.type === 'message_delta') {
        if (j.delta && j.delta.stop_reason) reason = j.delta.stop_reason;
        if (j.delta && j.delta.stop_details) stopDetails = j.delta.stop_details;
        if (j.usage && typeof j.usage.output_tokens === 'number') usage.output_tokens = j.usage.output_tokens;
      } else if (j.type === 'error') {
        const e = j.error || {};
        throw _err(/overloaded/i.test(e.type || '') ? 'HTTP_5XX' : 'HTTP_STREAM', 'Error de ' + this.name + ' mientras respond\u00eda: ' + (e.message || e.type || ''), { detail: e.message || '' });
      }
    }, this.name);
    return { blocks, reason, usage, stopDetails };
  }
}

// ------------------------------------------------------------------ public API

/**
 * A client for one profile and model. apiKey may be '' for a local OpenAI-compatible provider.
 * Throws err.code 'BAD_ADAPTER' for an unknown adapter.
 */
export function createClient(profile, modelId, apiKey) {
  const p = profile || {};
  let impl;
  switch (p.adapter) {
    case 'gemini': impl = new GeminiClient(p, modelId, apiKey); break;
    case 'mistral': impl = new OpenAIStyleClient(Object.assign({}, p, { baseUrl: p.baseUrl || DEFAULT_BASE.mistral }), modelId || 'mistral-large-latest', apiKey, 'mistral'); break;
    case 'azure-openai': impl = new AzureClient(p, modelId, apiKey); break;
    case 'anthropic': impl = new AnthropicClient(p, modelId, apiKey); break;
    case 'openai-compatible': impl = new OpenAIStyleClient(p, modelId, apiKey, 'openai-compatible'); break;
    default: throw _err('BAD_ADAPTER', 'Tipo de proveedor desconocido: ' + String(p.adapter || '(vac\u00edo)') + '.');
  }
  return {
    name: impl.name,
    model: impl.model,
    adapter: p.adapter,
    providerId: p.id || '',
    complete: (prompt, system, opts) => impl.complete(prompt, system, opts || {})
  };
}

/** Is the origin of `url` reachable at all (a no-cors probe: an opaque answer still means "it is there")? */
async function _reachable(url) {
  let origin = '';
  try { origin = new URL(url).origin + '/'; } catch (_) { return false; }
  try {
    const opts = { mode: 'no-cors', cache: 'no-store' };
    if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opts.signal = AbortSignal.timeout(8000);
    await fetch(origin, opts);
    return true;
  } catch (_) {
    return false;
  }
}

function _probeUrl(profile, modelId) {
  const p = profile || {};
  if (p.adapter === 'gemini') return baseUrlOf(p) + '/models/' + encodeURIComponent(modelId || '') + ':generateContent';
  if (p.adapter === 'anthropic') return baseUrlOf(p) + '/messages';
  return baseUrlOf(p) || DEFAULT_BASE.mistral;
}

/**
 * Sends a tiny request ("answer OK"). -> { ok, message, code?, cors? } with a Spanish message.
 * opts: { onUsage, timeoutMs }. On a network failure it probes the address to tell apart "the
 * provider does not accept calls from web pages (CORS)" (cors: true) from "no connection".
 */
export async function testConnection(profile, modelId, apiKey, opts) {
  const o = opts || {};
  const p = profile || {};
  const model = String(modelId || (p.models && p.models[0] && p.models[0].id) || p.deployment || '').trim();
  const label = (p.name || adapterLabel(p.adapter)) + (model ? ' (' + model + ')' : '');
  const keyOptional = p.adapter === 'openai-compatible' && p.trust === 'local';
  if (!apiKey && !keyOptional) return { ok: false, code: 'NO_KEY', message: 'Falta la clave de API de ' + (p.name || 'este proveedor') + '.' };
  let signal;
  try { if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) signal = AbortSignal.timeout(o.timeoutMs || 60000); } catch (_) {}
  try {
    const client = createClient(p, model, apiKey);
    // Room to answer: a model that reasons first spends tokens thinking before it writes anything.
    const text = await client.complete('Responde solo con la palabra OK.', null, {
      maxTokens: p.adapter === 'anthropic' ? 1024 : 256, temperature: 0, thinking: 'minimal',
      onUsage: o.onUsage, signal
    });
    return { ok: true, message: 'Conexi\u00f3n correcta con ' + label + '. Ha respondido: "' + String(text).trim().slice(0, 40) + '".' };
  } catch (e) {
    const code = (e && e.code) || 'ERROR';
    if (code === 'TRUNCATED') {
      return { ok: true, message: 'Conexi\u00f3n correcta con ' + label + ' (la respuesta de prueba se cort\u00f3 por el l\u00edmite de tokens, pero el proveedor responde).' };
    }
    if (code === 'NETWORK') {
      const reach = await _reachable(_probeUrl(p, model));
      if (reach) {
        return { ok: false, code, cors: true, message: 'No acepta llamadas desde la web: ' + label + ' responde, pero rechaza las llamadas ' +
          'que hace una p\u00e1gina web (CORS). Usa ese modelo a trav\u00e9s de otro proveedor o pon una "URL de puente" propia en el perfil.' };
      }
      return { ok: false, code, cors: false, message: 'No se ha podido conectar con ' + label + ': no hay conexi\u00f3n, la direcci\u00f3n es incorrecta ' +
        'o el servidor no responde. Si la direcci\u00f3n es correcta, puede que el proveedor no acepte llamadas desde una p\u00e1gina web (CORS).' };
    }
    return { ok: false, code, message: (e && e.message) || String(e) };
  }
}

// For tests: the pure rules.
export const _internals = { _geminiTakesTemperature, _geminiThinking, _claudeVersion, _claudeTakesTemperature, _claudeEffort };

// Shared low-level helpers for the batch module (ai/batch.js),
// so they speak to each provider exactly like the clients above.
export const _http = {
  send: _send, readError: _readError, httpError: _httpError, err: _err, base: baseUrlOf,
  DEFAULT_BASE, DEFAULT_MAX_TOKENS, RETIRED_MODELS,
  geminiThinking: _geminiThinking, geminiTakesTemperature: _geminiTakesTemperature,
  claudeEffort: _claudeEffort, claudeTakesTemperature: _claudeTakesTemperature, openaiUsage: _openaiUsage
};
