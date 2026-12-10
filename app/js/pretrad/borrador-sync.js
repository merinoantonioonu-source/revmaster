/**
 * borrador-sync.js - A draft keeps where each tag was, so that a Spanish form written later reaches it.
 *
 * The AI answers with tags ({NP1}, {ORG3s}...) and Pretraducir puts the names back. Until now the draft was
 * kept only with the names put back, as plain text: a tag still "Por decidir" (no Spanish form yet, so the
 * English came back) could only be fixed later by a text replacement (mkFix). Now each batch also keeps:
 *   borradorMk   the answer with its tags, segment by segment (as notasMk does for the notes);
 *   borradorEnt  who each tag of that answer was: { '{NP1}': { o: original form, f: [forms] } } (tag numbers
 *                change when the masker is rebuilt, the forms do not);
 *   borradorSync the text that came out of putting the names back, segment by segment;
 *   borradorPend where the terms still "Por decidir" landed: per segment [{ s, e, orig, tag }].
 * When the tag table changes, every segment whose draft is still equal to borradorSync (not edited by hand)
 * is rebuilt from borradorMk with the current table: no AI, no cost, deterministic.
 *
 * Pure functions over a Masker instance (masker.js create()); app.js reads and writes the batches.
 */

import { Masker } from './masker.js';

const low = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\u2019/g, "'");

/** Who each tag of a masker is: { '{NP1}': { o, f:[forms, lower case] } }. */
export function identidades(M) {
  const out = {};
  for (const e of M.list()) out[e.tag] = { o: low(e.orig), f: Array.from(new Set([e.orig].concat(e.forms || []).map(low).filter(Boolean))) };
  return out;
}

/** The entities of a masker by their original form and by any of their forms. */
export function indice(M) {
  const byO = new Map(), byF = new Map();
  for (const e of M.list()) {
    const o = low(e.orig);
    if (o && !byO.has(o)) byO.set(o, e);
    for (const f of [e.orig].concat(e.forms || [])) { const k = low(f); if (k && !byF.has(k)) byF.set(k, e); }
  }
  return { byO, byF };
}

/** The entity a stored identity refers to in the current masker (its original form first), or null. */
function buscar(id, ix) {
  if (!id) return null;
  if (id.o && ix.byO.has(id.o)) return ix.byO.get(id.o);
  for (const f of id.f || []) if (ix.byF.has(f)) return ix.byF.get(f);
  return null;
}

/**
 * One segment rebuilt from its tagged text with the current masker:
 * -> { text, pend:[{ s, e, orig, tag }] }, or null when a tag can no longer be found (left as it is).
 * The articles in front of the tags are fixed as at the first time (arreglaArticulos), with what is known now.
 */
export function sustituir(mk, ent, M, ix) {
  const idx = ix || indice(M);
  let fallo = false;
  const remap = String(mk == null ? '' : mk).replace(Masker.tagRe(), (all, cat, n, suf) => {
    const e = buscar(ent && ent['{' + cat + n + '}'], idx);
    if (!e) { fallo = true; return all; }
    return e.tag.slice(0, -1) + (suf || '') + '}';
  });
  if (fallo) return null;
  const v = Masker.arreglaArticulos(remap, M.arts());
  const unk = new Map(M.list().filter(e => e.unk).map(e => [e.tag, e]));
  let out = '', pos = 0;
  const pend = [];
  for (const m of v.matchAll(Masker.tagRe())) {
    out += v.slice(pos, m.index);
    const r = M.unmask(m[0], 'es');
    const base = Masker.tagBase(m[0]), e = unk.get(base);
    if (e && r && r !== m[0]) pend.push({ s: out.length, e: out.length + r.length, orig: e.orig, tag: base });
    out += r;
    pos = m.index + m[0].length;
  }
  return { text: out + v.slice(pos), pend };
}

/** Whether a segment's stored marks still describe its draft (it was not edited by hand since). */
export function vigente(t, i) {
  return !!(t && t.borradorMk && t.borradorSync && t.borrador && t.borradorMk[i] && t.borrador[i] === t.borradorSync[i]);
}

/**
 * The terms "Por decidir" a batch's draft still shows: [{ orig, tag, segs:[index] }].
 * Segments with stored marks use them; the others (older batches, segments edited by hand) are searched for
 * the original forms of the pending terms (formasPend: [{ orig, tag }]), case-sensitive, whole words.
 */
export function pendientesDe(t, formasPend) {
  const out = new Map();
  if (!t || !t.borrador || t.revisada) return [];
  const add = (orig, tag, i) => { const k = low(orig); const x = out.get(k) || { orig, tag, segs: [] }; if (!x.segs.includes(i)) x.segs.push(i); out.set(k, x); };
  const F = (formasPend || []).filter(x => x && x.orig && x.orig.length > 2);
  const res = F.map(x => ({ x, re: new RegExp('(?<![\\p{L}\\p{N}])' + String(x.orig).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\p{N}])', 'u') }));
  t.borrador.forEach((b, i) => {
    if (!b) return;
    if (vigente(t, i)) { for (const p of (t.borradorPend || [])[i] || []) add(p.orig, p.tag, i); return; }
    for (const { x, re } of res) if (re.test(b)) add(x.orig, x.tag, i);
  });
  return Array.from(out.values());
}
