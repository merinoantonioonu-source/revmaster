/**
 * db.js - Pretraducir's data: the small document database its code was written against, kept in UMBRA's
 * IndexedDB (store/idb.js, store 'misc', one value per path, under the prefix 'pretrad/'):
 *   docs/<id>, docs/<id>/tandas/<id>, refs/<id>, reglas/<id>, medidas/<id>, uso/<id>, config/<name>
 * and LEGACY_KEY, the translator's translation memory as one text (never in a copy, never sent whole).
 *
 *   openDB() -> { doc(path), collection(path) }
 *     doc(path):        get() -> { id, exists, data() }, set(value), update(patch), delete(), onSnapshot(fn),
 *                       collection(name)
 *     collection(path): doc(id?), add(value), get() -> { docs, size, empty }, onSnapshot(fn),
 *                       where()/orderBy()/limit() (no-ops: the callers sort and filter themselves)
 *   update(patch): a nested object is merged; { __delete__: true } as a value removes that field.
 *
 * Everything is read once into memory at the start; a write changes memory first (the listeners hear of
 * it at once, after the current task) and then IndexedDB. A full disk is reported as code 'quota_exceeded'.
 * Nothing here leaves the browser.
 */

import { idbEntries, idbPut, idbDel, idbGet } from '../store/idb.js';

const STORE = 'misc';
const PFX = 'pretrad/';
export const LEGACY_KEY = '__legacy__';

const _clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const _parent = (p) => p.split('/').slice(0, -1).join('/');
const _rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function _merge(a, b) {
  const o = Object.assign({}, a || {});
  for (const [k, v] of Object.entries(b || {})) {
    const obj = v && typeof v === 'object' && !Array.isArray(v);
    if (obj && v.__delete__) delete o[k];
    else if (obj && o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) o[k] = _merge(o[k], v);
    else o[k] = v;
  }
  return o;
}

export function openDB() {
  const mem = new Map();
  const subs = new Set();
  const ready = idbEntries(STORE).then((list) => {
    for (const [k0, v] of list) {
      const k = String(k0);
      if (k.startsWith(PFX) && !k.startsWith(PFX + '__')) mem.set(k.slice(PFX.length), v);
    }
  }).catch((e) => { console.error('pretrad db', e); });

  const meta = { fromCache: false, hasPendingWrites: false };
  const snap = (p) => {
    const v = mem.get(p);
    return { id: p.split('/').pop(), exists: v !== undefined, data: () => _clone(v), metadata: meta };
  };
  const query = (p) => {
    const docs = Array.from(mem.keys()).filter(k => _parent(k) === p).sort().map(snap);
    return { docs, size: docs.length, empty: !docs.length, docChanges: () => [], metadata: meta };
  };
  let timer = null;
  const notify = () => {
    clearTimeout(timer);
    timer = setTimeout(() => { for (const f of Array.from(subs)) { try { f(); } catch (e) { console.error(e); } } }, 0);
  };
  const write = async (p, v) => {
    await ready;
    if (v === undefined) mem.delete(p); else mem.set(p, _clone(v));
    notify();
    try {
      if (v === undefined) await idbDel(STORE, PFX + p); else await idbPut(STORE, PFX + p, _clone(v));
    } catch (e) {
      const err = new Error(String((e && e.message) || e));
      err.code = 'quota_exceeded';
      throw err;
    }
  };
  const doc = (p) => ({
    id: p.split('/').pop(),
    path: p,
    get: async () => { await ready; return snap(p); },
    set: (d) => write(p, d),
    update: async (d) => {
      await ready;
      if (!mem.has(p)) { const e = new Error('No existe: ' + p); e.code = 'invalid_argument'; throw e; }
      return write(p, _merge(mem.get(p), d));
    },
    delete: () => write(p, undefined),
    onSnapshot: (next) => { const f = () => next(snap(p)); subs.add(f); ready.then(f); return () => subs.delete(f); },
    collection: (s) => col(p + '/' + s)
  });
  const col = (p) => {
    const q = {
      path: p,
      doc: (id) => doc(p + '/' + (id || _rid())),
      add: async (d) => { const r = doc(p + '/' + _rid()); await r.set(d); return r; },
      get: async () => { await ready; return query(p); },
      onSnapshot: (next) => { const f = () => next(query(p)); subs.add(f); ready.then(f); return () => subs.delete(f); }
    };
    q.where = () => q; q.orderBy = () => q; q.limit = () => q;
    return q;
  };
  return { doc, collection: col, ready };
}

/** The translator's Legacy as it was loaded (a text: original TAB translation, one segment per line), or ''. */
export async function loadLegacyText() {
  try { const v = await idbGet(STORE, PFX + LEGACY_KEY); return typeof v === 'string' ? v : ''; } catch (_) { return ''; }
}

export async function saveLegacyText(text) {
  if (text) await idbPut(STORE, PFX + LEGACY_KEY, String(text));
  else await idbDel(STORE, PFX + LEGACY_KEY);
}

/** Downloads a text or a Blob as a file (the copies, the bitexts, the manual). */
export function saveFile({ filename, data }) {
  const ext = (String(filename).split('.').pop() || '').toLowerCase();
  const type = { json: 'application/json', md: 'text/markdown', html: 'text/html', csv: 'text/csv' }[ext] || 'text/plain';
  const blob = data instanceof Blob ? data : new Blob([data], { type: type + ';charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
