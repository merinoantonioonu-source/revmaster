/**
 * masker.js - Pretraducir's masker: hides names, figures, dates and the like from the AI in the
 * translator's segments and puts them back in the answer (Masker.create(opts) -> prepare, mask, guard,
 * unmask, tags, legend, list, arts, fugas).
 *
 * It finds entities with UMBRA's own detectors (redact/detect.js: the gazetteer, numbers, dates, symbols,
 * URLs, persons, acronyms, the translator's terms) and adds what a pretranslation needs on top: runs of
 * capitalised words as proper names (NP), numbered military units, demonyms ({PAIS1g}), the Spanish
 * article, gender and number of every tag, the translator's glossary of tags, and the check that nothing
 * hidden is left in what is about to be sent (fugas).
 *
 * Origin: Pretraducciones con tu estilo (the claude.ai artifact of the same author), build/glue.js
 * (adapted: an ES module on detect.js and entities.js instead of a copy of them). Some comments are
 * still in Spanish, as in the original.
 */

import { compileGazetteer, detectSpans, guessLang, numberValue, L } from '../redact/detect.js';
import { isAcronymForm, lowercaseWords, isOrdinaryWord } from '../redact/entities.js';

const _rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ------------------------------------------------------------------ glue for the translation app
const CATS = ['PER', 'NUM', 'FECHA', 'SIMB', 'URL', 'PAIS', 'LUGAR', 'ORG', 'ORGANO', 'NP', 'CARGO'];
const DEFAULT_CATS = CATS.filter(c => c !== 'CARGO');
const CAT_ES = { NP: 'Nombres propios', PER: 'Personas', NUM: 'Cifras', FECHA: 'Fechas', SIMB: 'Signaturas y s\u00edmbolos', URL: 'Direcciones web y correos',
  PAIS: 'Pa\u00edses', LUGAR: 'Lugares', ORG: 'Organismos', ORGANO: '\u00d3rganos', CARGO: 'Cargos', X: 'T\u00e9rminos propios' };
const CAT_1 = { NP: 'nombre propio', PER: 'persona', NUM: 'cifra', FECHA: 'fecha', SIMB: 'signatura o s\u00edmbolo', URL: 'direcci\u00f3n web o correo',
  PAIS: 'pa\u00eds', LUGAR: 'lugar', ORG: 'organismo', ORGANO: '\u00f3rgano', CARGO: 'cargo', X: 't\u00e9rmino' };
/* Una etiqueta: {PAIS1}, {ORG2s} (su sigla), {PAIS1g} (su gentilicio) o {PAIS1g:fp} (gentilicio con concordancia). */
const TAG_SRC = '\\{(NUM|FECHA|ORGANO|ORG|PAIS|LUGAR|PER|CARGO|SIMB|URL|NP|X)(\\d+)(s|a|g(?::[mf][sp])?)?\\}';
const TAG_RE = new RegExp(TAG_SRC, 'g');
const tagRe = (fl) => new RegExp(TAG_SRC, fl == null ? 'g' : fl);
/** Las etiquetas de un texto, sin la concordancia de los gentilicios, ordenadas: para comparar original y traducci\u00f3n. */
const tagsDe = (t) => (String(t || '').match(tagRe()) || []).map(x => x.replace(/:[mf][sp]\}$/, '}')).sort().join();
/** El texto sin etiquetas (para buscar en Legacy y en las referencias). */
const sinEtiquetas = (t, rep) => String(t || '').replace(tagRe(), rep == null ? ' ' : rep);
/** {PAIS1g:fp} \u2192 {PAIS1}: la entidad de una etiqueta. */
const tagBase = (t) => String(t || '').replace(/(?:s|a|g(?::[mf][sp])?)\}$/, '}');
const GENT_COD = ['ms', 'fs', 'mp', 'fp'];
// ------------------------------------------------------------------ nombres propios por may\u00fasculas (a\u00f1adido para la app)
const CONN = 'of|the|for|and|on|de|del|la|las|los|el|y|e|para|sobre|du|des|le|les|et|pour|sur';
const CONNSEQ = '(?:(?:of|for|on|de|del|du|des|sobre|pour|sur|para)(?:\\s+(?:the|la|las|los|el|le|les))?|and|y|e|et)';
/* Una palabra con may\u00fascula o, detr\u00e1s de otra, un nombre \u00e1rabe con part\u00edcula: \u00abSubul al-Salam\u00bb, \u00abAhmed bin-Ali\u00bb. */
const CAP_TOK = "\\p{Lu}[\\p{L}\\p{M}\u2019'\\-]*", AR_TOK = "(?:al|el|ad|an|ar|as|ash|at|az|bin|ibn|bint|abu|bou)[\\-\u2010\u2011\u2019']\\p{Lu}[\\p{L}\\p{M}\u2019'\\-]*";
const CAP_RE = new RegExp(CAP_TOK + "(?:\\s+(?:" + CONNSEQ + "\\s+)?(?:" + CAP_TOK + "|" + AR_TOK + "))+", 'gu');
const TITULO = /^(?:(?:Special|Personal|Deputy|High|Under|Assistant|Executive|Permanent|Vice|Acting|Alto|Alta|Adjunto|Adjunta|Especial|Personal|Permanente)[\s-]+)*(?:Representatives?|Commissioners?|Envoys?|Rapporteurs?|Coordinators?|Presidents?|Vice-Presidents?|Chairs?|Chairpersons?|Co-Chairs?|Directors?|Ministers?|Secretar(?:y|ies)|Ambassadors?|Advis[eo]rs?|Prosecutors?|Judges?|Registrars?|Representantes?|Comisionad[oa]s?|Enviad[oa]s?|Relator(?:es|as?)?|Coordinador(?:es|as?)?|President(?:e|a|es)|Copresidentes?|Directora?s?|Ministr[oa]s?|Secretari[oa]s?|Embajador(?:es|as?)?|Asesor(?:es|as?)?|Fiscal(?:es)?)\b/u;
const CAP_LEAD = /^(?:The|A|An|This|These|That|Those|Its|Their|Our|His|Her|In|On|At|For|To|By|With|From|As|And|But|Under|Since|During|Through|Following|Within|Both|All|Each|We|I|It|He|She|They|Mr|Mrs|Ms|Dr|Madam|Mister|El|La|Los|Las|Lo|Un|Una|Unos|Unas|En|Por|Para|Con|Desde|Durante|Seg\u00fan|Le|Les|Des|Du|Une|Dans|Pour|Avec|Sur|Ce|Cette|Ces)\.?\s+/u;
const CONN_EDGE_L = new RegExp('^(?:(?:' + CONN + ')\\s+)+', 'i'), CONN_EDGE_R = new RegExp('(?:\\s+(?:' + CONN + '))+$', 'i');
const CAP_STOP = new Set(['member states', 'member state', 'states members', 'states parties', 'state party', 'states party', 'united nations', 'secretary-general', 'under-secretary-general', 'general assembly', 'security council', 'mr. president', 'madam president', 'non-governmental organizations', 'estados miembros', 'estado miembro', 'estados partes', 'estado parte', 'naciones unidas', 'asamblea general', 'consejo de seguridad', 'secretario general', 'secretaria general', '\u00e9tats membres', 'etats membres', 'nations unies']);
const capsIn = s => (s.match(/(?:^|[\s\-])\p{Lu}/gu) || []).length;
/* Un n\u00famero delante de un nombre: \u00ab444 Brigade\u00bb, \u00ab444th Brigade\u00bb, \u00ab3+3 Joint Commission\u00bb. */
const NUMNOM_RE = /(?<![\p{L}\p{N}])(\d{1,4}(?:st|nd|rd|th|e|er|\u00e8me)?|\d+\s?\+\s?\d+)\s+(\p{Lu}[\p{L}\p{M}\u2019'\-]*(?:\s+(?:(?:of|for)\s+(?:the\s+)?)?\p{Lu}[\p{L}\p{M}\u2019'\-]*)*)/gu;
/* Unidades militares numeradas: \u00ab111th Brigade\u00bb, \u00abBrigade 111\u00bb, \u00abla 111\u00aa Brigada\u00bb, \u00abla Brigada 111\u00bb. Todas las formas
   de una misma unidad, en ingl\u00e9s y en espa\u00f1ol, son una sola entidad (clave unit:n\u00famero:cabeza), para que tu revisi\u00f3n en
   espa\u00f1ol tambi\u00e9n se enmascare. Sin esto, \u00ab111\u00aa Brigada\u00bb quedaba a la vista al aprender. */
const UNIT_EN = { brigade: ['Brigada', 'f'], battalion: ['Batall\u00f3n', 'm'], division: ['Divisi\u00f3n', 'f'], regiment: ['Regimiento', 'm'], corps: ['Cuerpo', 'm'], army: ['Ej\u00e9rcito', 'm'], company: ['Compa\u00f1\u00eda', 'f'], squadron: ['Escuadr\u00f3n', 'm'], platoon: ['Pelot\u00f3n', 'm'], unit: ['Unidad', 'f'], 'battle group': ['Grupo de Combate', 'm'], 'task force': ['Fuerza de Tareas', 'f'] };
const UNIT_ES = Object.fromEntries(Object.entries(UNIT_EN).map(([k, v]) => [v[0].toLowerCase(), k]));
const _uh = (L) => Object.keys(L).sort((a, b) => b.length - a.length).map(x => x.replace(/\s+/g, '\\s+')).join('|');
const UNIT_RE = {
  en: [new RegExp('(?<![\\p{L}\\p{N}])(\\d{1,4})(?:st|nd|rd|th|e|er|\u00e8me)?\\s+((?:\\p{Lu}[\\p{L}\\-]*\\s+){0,3}?)(' + _uh(UNIT_EN) + ')(?![\\p{L}])', 'giu'),
       new RegExp('(?<![\\p{L}])(' + _uh(UNIT_EN) + ')\\s+(?:No\\.?\\s*)?(\\d{1,4})(?![\\p{N}])', 'giu')],
  es: [new RegExp('(?<![\\p{L}\\p{N}])(\\d{1,4})\\s*\\.?[\u00aa\u00ba]?\\s+(' + _uh(UNIT_ES) + ')(?![\\p{L}])', 'giu'),
       new RegExp('(?<![\\p{L}])(' + _uh(UNIT_ES) + ')\\s+(?:n\\.?\\s?\u00ba\\s*)?(\\d{1,4})(?![\\p{N}])', 'giu')]
};
/* Nombres de pila frecuentes: con uno delante, lo que sigue es una persona. */
const NOMBRES_PILA = new Set('Mohamed Mohammed Muhammad Mohammad Mohamad Ahmed Ahmad Ali Hassan Hasan Hussein Husain Khaled Khalid Omar Umar Abdel Abdul Abdullah Abdallah Abdelhamid Abdulhamid Mahmoud Mahmud Mustafa Moustafa Ibrahim Yusuf Youssef Yousef Salah Saleh Salih Fawzi Naji Hamza Osama Usama Fathi Faraj Fayez Fayiz Jamal Kamal Karim Majid Nasser Nasir Rashid Saad Saeed Said Sami Tarek Tariq Walid Waleed Yasser Yasir Ziad Imad Emad Hafez Haftar Aguila Abdelrahman Abdulrahman Mansour Mansur Musa Moussa Idriss Idris Issa Isa Adam Suleiman Sulayman Othman Uthman Bashir Mukhtar Amin Anwar Aisha Fatima Fatma Khadija Mariam Maryam Najla Hanan Layla Leila Nour Noura Salma Samira Zainab Zeinab John James Robert Michael William David Richard Joseph Thomas Charles Maria Mary Anna Elena Sofia Laura Ana Carlos Juan Jos\u00e9 Luis Jorge Pedro Antonio Manuel Francisco Javier Miguel Jean Pierre Marie Fran\u00e7ois Paul Peter Andrew Stephen Daniel Mark Hanna Stephanie Ghassan Ant\u00f3nio Martin Volker J\u00e1n Ivan Sergei Vladimir Olga Natalia'.split(' '));
/* Cadenas largas que pueden ser un nombre conocido: \u00abAlliance for the Northern Coast-Ruritania\u00bb. */
const CHAIN_RE = new RegExp(CAP_TOK + "(?:\\s+(?:(?:of|of\\s+the|in|in\\s+the|and|and\\s+the|for|for\\s+the|on|de|del|de\\s+la|de\\s+los|y|en)\\s+)?" + CAP_TOK + ")+", 'gu');
/* Cargo delante de un nombre propio: \u00abPresident of the National Transition Council\u00bb \u2192 se enmascara solo \u00abNational Transition Council\u00bb. */
const TITULO_PRE = new RegExp(TITULO.source + "[\\p{L}]*(?:\\s+(?:of|for|on|de|del|du|des|of the|de la|de los|de las|para)(?:\\s+(?:the|la|las|los|el|le|les))?)?\\s+", 'u');
/* Lo que queda tras quitar el cargo y no es un nombre propio (carteras ministeriales, etc.). */
const CAP_STOP_POST = new Set(['foreign affairs', 'home affairs', 'internal affairs', 'interior', 'human rights', 'humanitarian affairs', 'political affairs', 'peace operations', 'political and peacebuilding affairs', 'legal affairs', 'economic and social affairs', 'asuntos exteriores', 'relaciones exteriores', 'derechos humanos', 'asuntos humanitarios', 'asuntos pol\u00edticos', 'asuntos jur\u00eddicos']);
/* \u00daltimas palabras que delatan una instituci\u00f3n y no una persona (\u00abArmed Forces\u00bb, \u00abSecurity Apparatus\u00bb). */
const INST = new Set('council councils government forces force army apparatus brigade brigades battalion division corps guard guards police unit units unity assembly committee commission office ministry agency mission party front movement union court bank fund programme program state states nations organization organisation authority service services department institute centre center republic kingdom coalition alliance network initiative plan agreement declaration conference summit process group groups board team secretariat parliament congress senate house chamber faction factions militia militias company corporation association federation league society foundation university school hospital airport port bridge road street square city province region district governorate area zone camp sea river lake mountains island islands desert basin valley gulf bay strait coast consejo gobierno fuerzas fuerza ej\u00e9rcito aparato brigada unidad asamblea comit\u00e9 comisi\u00f3n oficina ministerio organismo misi\u00f3n partido frente movimiento uni\u00f3n tribunal banco fondo programa estado estados naciones organizaci\u00f3n autoridad servicio departamento instituto centro rep\u00fablica reino coalici\u00f3n alianza red iniciativa plan acuerdo declaraci\u00f3n conferencia cumbre proceso grupo junta equipo secretar\u00eda parlamento congreso senado c\u00e1mara facci\u00f3n milicia empresa asociaci\u00f3n federaci\u00f3n liga sociedad fundaci\u00f3n universidad escuela hospital aeropuerto puerto puente carretera calle plaza ciudad provincia regi\u00f3n distrito gobernaci\u00f3n zona campamento mar r\u00edo lago monta\u00f1as isla islas desierto golfo bah\u00eda estrecho costa'.split(' '));
const CONN_W = new Set(CONN.split('|'));
/* N\u00facleos que dicen que un nombre es un lugar; el resto de INST, que es una organizaci\u00f3n. */
const LUGAR_HEAD = new Set('city province region district governorate area zone camp sea river lake mountains island islands desert basin valley gulf bay strait coast airport airbase port bridge road street square town village oasis municipality crossing ciudad provincia regi\u00f3n distrito gobernaci\u00f3n zona campamento mar r\u00edo lago monta\u00f1as isla islas desierto golfo bah\u00eda estrecho costa aeropuerto puerto puente carretera calle plaza pueblo aldea oasis municipio'.split(' '));
const ORG_HEAD = new Set([...INST].filter(w => !LUGAR_HEAD.has(w)).concat('bureau house agency authority corporation office'.split(' ')));
/* Grados y tratamientos que van delante de un nombre de persona: quedan fuera de la etiqueta. */
const RANGO = /^(?:(?:Lieutenant|Major|Brigadier|Field|Air|Rear|Vice)\s+)?(?:General|Colonel|Major|Captain|Lieutenant|Commander|Admiral|Marshal|Sergeant|Brigadier|Sheikh|Sheik|Shaykh|Imam|Emir|King|Queen|Prince|Princess|Judge|Justice|Professor|Prof|Doctor|Dr|Senator|Ambassador|Mayor|Mr|Mrs|Ms|Mister|Madam|General|Coronel|Capit\u00e1n|Teniente|Comandante|Jeque|Doctora?|Profesora?|Se\u00f1ora?|Sr|Sra)\.?\s+/u;
const MESES_EN = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MESES_FR = ['janvier', 'f\u00e9vrier', 'mars', 'avril', 'mai', 'juin', 'juillet', 'ao\u00fbt', 'septembre', 'octobre', 'novembre', 'd\u00e9cembre'];
const MESES_ES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesDe = (w) => { const l = String(w || '').toLowerCase(); for (const L of [MESES_EN, MESES_FR, MESES_ES]) { const i = L.indexOf(l); if (i > -1) return i + 1; } return 0; };
/* Un mes suelto (para unirlo a la fecha de al lado). */
const MES_SUELTO_RE = new RegExp('(?<![\\p{L}])(' + MESES_EN.concat(MESES_FR, MESES_ES).map(m => m[0].toUpperCase() + m.slice(1)).join('|') + ')(?![\\p{L}])', 'gu');
/* Cargos que no forman parte del nombre que tienen al lado: \u00abPresidencia de {ORG1}\u00bb, \u00ab{PER1} Gobernador\u00bb. */
const EDGE_TIT = new Set('Presidency Presidencia Secretariat Secretar\u00eda Directorate Direcci\u00f3n Governor Gobernador Gobernadora Director Directora Commander Comandante Ambassador Embajador Embajadora Envoy Enviado Enviada Coordinator Coordinador Coordinadora Representative Representante Prosecutor Fiscal Judge Juez Jueza Chief Jefe Jefa Head Speaker Mayor Alcalde Alcaldesa Deputy Adjunto Adjunta Acting Interim Interino Interina Chair Chairperson President Presidente Presidenta Minister Ministro Ministra Spokesperson Portavoz Leader Dirigente'.split(' '));
/* Palabras con may\u00fascula que no son nombres (una sola lista para el detector, la comprobaci\u00f3n final y los \u00abposibles\u00bb). */
const NO_NOMBRE = new Set(('The A An This These That Those Its Their Our His Her In On At For To By With From As And But Under Since During Through Following Within Both All Each We It He She They I Mr Mrs Ms Dr Madam Panel Council Committee Security General Assembly Secretary Secretary-General Under-Secretary-General Government Governments Member States State Annex Resolution Resolutions Mission Office Group Experts Report Chair Chairs President Prime Minister Ministry Article Paragraph Section Table Figure Note United Nations UN English Arabic Chinese Internet Excellency However Meanwhile Moreover Furthermore Nevertheless Therefore Thus Also Although While Whereas If When Where What Which Who Some Many Most Several Other Another Such No Not None Further Finally First Second Third Accordingly Consequently Despite Given Owing Pursuant Regarding Concerning Notwithstanding Between Among Against Before After Upon Over Without Into Onto Toward Towards Per Via Annexes Appendix Chapter Part Volume Supplement Addendum Corrigendum Draft Item Agenda Programme Budget Fund Plan Strategy Framework Declaration Convention Protocol Agreement Charter Statute Rules Regulations Provisional Official Records Summary Introduction Conclusion Conclusions Recommendations Recommendation Background Overview Mandate Methodology Findings Sanctions Measures Arms Embargo Travel Ban Asset Freeze Arab Arabs Islamic African Africans European Asian American Latin Western Eastern Northern Southern Central Middle Governor Governors Director Directors Commander Commanders Ambassador Envoy Coordinator Rapporteur Representative Representatives Prosecutor Judge Chief Head Speaker Mayor King Queen Prince Sheikh Emir Deputy Vice Acting Interim Senior Special Permanent Executive Gobernador Gobernadora Director Directora Comandante Embajador Embajadora Enviado Enviada Coordinador Coordinadora Relator Relatora Representante Fiscal Juez Jefe Jefa Portavoz Alcalde Rey Reina Pr\u00edncipe Jeque Emir Adjunto Adjunta Interino Interina Especial Permanente Ejecutivo Ejecutiva Presidencia Secretar\u00eda Direcci\u00f3n Fuerzas Brigada Partido Frente Movimiento \u00c1rabe \u00c1rabes Isl\u00e1mico Isl\u00e1mica Lunes Martes Mi\u00e9rcoles Jueves Viernes S\u00e1bado Domingo El La Los Las Lo Un Una En Por Para Con Desde Seg\u00fan Sin Sobre Entre Tras Ante Hasta Adem\u00e1s Asimismo Tambi\u00e9n Sin Embargo No Si Cuando Donde Que Como Este Esta Estos Estas Ese Esa Su Sus Grupo Consejo Comit\u00e9 Secretario Secretaria Presidente Presidenta Ministro Ministra Gobierno Estado Estados Miembros Anexo Art\u00edculo Informe P\u00e1rrafo Secci\u00f3n Cuadro Figura Nota Naciones Unidas'
  + ' ' + MESES_EN.concat(MESES_FR, MESES_ES).map(m => m[0].toUpperCase() + m.slice(1)).join(' ') + ' Monday Tuesday Wednesday Thursday Friday Saturday Sunday').split(' '));
/* Quita del principio una cartera (\u00abForeign Affairs of Ruritania\u00bb \u2192 \u00abRuritania\u00bb); devuelve cu\u00e1ntos caracteres quitar. */
function cortaPost(s) {
  const s0 = s.toLowerCase();
  if (CAP_STOP_POST.has(s0)) return s.length;
  for (const p of CAP_STOP_POST) if (s0.startsWith(p + ' ')) return p.length + s.slice(p.length).match(/^\s+(?:(?:of|the|for|and|on|de|del|la|las|los|el|y|du|des|le|les|et)\s+)*/)[0].length;
  return 0;
}
/* Del nombre de una persona (\u00abGeneral Ivo Zarnov\u00bb, \u00abTomas Velden\u00bb), el apellido que puede aparecer suelto. */
function apellido(surface, lower) {
  const w = String(surface).split(/\s+/).filter(Boolean);
  if (w.length < 2 || w.length > 5 || w.some(x => CONN_W.has(x.toLowerCase()) || !/^\p{Lu}/u.test(x))) return '';
  if (w.some(x => INST.has(x.toLowerCase()))) return '';
  const a = w[w.length - 1].replace(/[\u2019']s$/, '');
  if (a.length < 3 || isAcronymForm(a) || isOrdinaryWord(a, lower)) return '';
  return a;
}
function esTitular(text) { const t = String(text).trim(); if (/[.;:!?]$/.test(t) || t.length > 160) return false; const w = t.match(/\p{L}{4,}/gu) || []; return w.length >= 2 && w.filter(x => /^\p{Lu}/u.test(x)).length / w.length > 0.6; }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

function esDate(key) {
  const m = /^date:(\d{4}|\?{4})-(\d\d|\?\?)(?:-(\d\d))?$/.exec(key || '');
  if (!m || m[2] === '??') return '';
  const mes = MESES[parseInt(m[2], 10) - 1];
  const y = m[1] !== '????' ? m[1] : '';
  const d = m[3] ? String(parseInt(m[3], 10)) : '';
  return (d ? d + ' de ' : '') + mes + (y ? ' de ' + y : '');
}
function _group(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); }
function esNum(surface, lang) {
  const s = String(surface || '').replace(/[\u00a0\u202f]/g, ' ');
  const m = /^([\d., ]*\d)(?:\s+([A-Za-z\u00c0-\u024f]+(?:\s+[A-Za-z\u00c0-\u024f]+)?))?$/.exec(s.trim());
  if (!m) return surface;
  const digits = m[1].replace(/ /g, '');
  const v = numberValue(m[1], lang);
  if (!isFinite(v)) return surface;
  let txt;
  if (!m[2] && /^\d{4}$/.test(digits)) txt = digits;           // a year or a four-figure number written without separator
  else {
    const p = String(v).split('.');
    txt = (Math.abs(v) >= 1000 ? _group(p[0]) : p[0]) + (p[1] ? ',' + p[1] : '');
  }
  if (!m[2]) return txt;
  const w = m[2].toLowerCase();
  const one = v === 1;
  if (/^(million|millions|millones|mill\u00f3n)$/.test(w)) return txt + (one ? ' mill\u00f3n' : ' millones');
  if (/^(billion|billions)$/.test(w)) return txt + (lang === 'fr' ? (one ? ' bill\u00f3n' : ' billones') : ' mil millones');
  if (/^(milliard|milliards)$/.test(w)) return txt + ' mil millones';
  if (/^(trillion|trillions)$/.test(w)) return txt + (one ? ' bill\u00f3n' : ' billones');
  return txt + ' ' + m[2];
}
const _main = (forms, filt) => Object.keys(forms || {}).filter(f => !filt || filt(f)).sort((a, b) => forms[b] - forms[a])[0] || '';

// ------------------------------------------------------------------ art\u00edculo, g\u00e9nero y n\u00famero en espa\u00f1ol
/* C\u00f3digos: \u00abel\u00bb, \u00abla\u00bb, \u00ablos\u00bb, \u00ablas\u00bb (con art\u00edculo) o \u00ab0\u00bb + g\u00e9nero (m/f, o nada si no se sabe) + n\u00famero (s/p): \u00ab0fs\u00bb, \u00ab0s\u00bb. */
const GRAM_CODES = ['el', 'la', 'los', 'las', '0ms', '0fs', '0mp', '0fp'];
const artDe = (g, n) => (g === 'f' ? (n === 'p' ? 'las' : 'la') : (n === 'p' ? 'los' : 'el'));
function gramDeCodigo(c) {
  c = String(c || '');
  if (['el', 'la', 'los', 'las'].includes(c)) return { a: c, g: c === 'la' || c === 'las' ? 'f' : 'm', n: c === 'los' || c === 'las' ? 'p' : 's' };
  const m = /^0([mf]?)([sp])$/.exec(c);
  return m ? { a: '', g: m[1], n: m[2] } : null;
}
const gramCodigo = (x) => (x ? (x.a || '0' + (x.g || '') + x.n) : '');
/* N\u00facleos espa\u00f1oles que llevan art\u00edculo, con su g\u00e9nero. */
const ES_HEAD = {};
'consejo gobierno aparato ej\u00e9rcito frente movimiento grupo comit\u00e9 ministerio partido tribunal banco fondo cuerpo servicio departamento instituto centro estado reino programa plan acuerdo proceso parlamento congreso senado hospital aeropuerto puerto campamento comando mando cuartel batall\u00f3n regimiento destacamento escuadr\u00f3n contingente cuerpo directorio gabinete organismo consorcio sindicato colectivo bloque eje c\u00e1rtel clan \u00f3rgano foro di\u00e1logo grupo pacto protocolo tratado sistema mecanismo equipo observatorio secretariado alto'.split(' ').forEach(w => { ES_HEAD[w] = 'm'; });
'fuerza brigada milicia unidad comisi\u00f3n autoridad c\u00e1mara oficina misi\u00f3n coalici\u00f3n alianza asamblea organizaci\u00f3n red guardia polic\u00eda divisi\u00f3n compa\u00f1\u00eda empresa corporaci\u00f3n agencia sociedad rep\u00fablica federaci\u00f3n liga fundaci\u00f3n universidad junta facci\u00f3n operaci\u00f3n iniciativa conferencia cumbre declaraci\u00f3n direcci\u00f3n administraci\u00f3n secretar\u00eda comandancia guarnici\u00f3n agrupaci\u00f3n asociaci\u00f3n confederaci\u00f3n uni\u00f3n plataforma entidad instituci\u00f3n fiscal\u00eda corte gendarmer\u00eda legi\u00f3n patrulla falange c\u00e9lula'.split(' ').forEach(w => { ES_HEAD[w] = 'f'; });
/* N\u00facleos ingleses (el \u00faltimo sustantivo, o el que va antes de \u00abof\u00bb), con el g\u00e9nero y el n\u00famero de su traducci\u00f3n. */
const EN_HEAD = {};
('forces:fp force:fs militias:fp militia:fs brigades:fp brigade:fs battalion:ms battalions:mp council:ms government:ms apparatus:ms army:ms armies:mp front:ms movement:ms group:ms groups:mp unit:fs units:fp committee:ms commission:fs authority:fs authorities:fp ministry:ms office:fs mission:fs party:ms coalition:fs alliance:fs assembly:fs court:fs tribunal:ms bank:ms fund:ms organization:fs organisation:fs network:fs guard:fs guards:fp police:fs corps:ms division:fs company:fs corporation:fs agency:fs service:ms services:mp department:ms institute:ms centre:ms center:ms state:ms republic:fs kingdom:ms programme:ms program:ms plan:ms agreement:ms declaration:fs conference:fs summit:fs process:ms board:fs parliament:ms congress:ms senate:ms faction:fs factions:fp federation:fs league:fs foundation:fs university:fs hospital:ms airport:ms port:ms camp:ms operation:fs initiative:fs command:ms directorate:fs administration:fs secretariat:fs regiment:ms squadron:ms contingent:ms cabinet:ms union:fs platform:fs bloc:ms cartel:ms gang:fs gangs:fp patrol:fs legion:fs').split(' ').forEach(x => { const [k, v] = x.split(':'); EN_HEAD[k] = { g: v[0], n: v[1] }; });
/* Pa\u00edses que en las Naciones Unidas llevan art\u00edculo: \u00abel Sud\u00e1n\u00bb, \u00abel Iraq\u00bb, \u00abla Argentina\u00bb, \u00ablos Pa\u00edses Bajos\u00bb. */
const PAIS_ART = /^(?:Afganist\u00e1n|Arabia Saudita|Argentina|Bahamas|Brasil|Camer\u00fan|Canad\u00e1|Chad|Congo|Ecuador|Gab\u00f3n|India|Iraq|Jap\u00f3n|L\u00edbano|Maldivas|N\u00edger|Pakist\u00e1n|Paraguay|Per\u00fa|Senegal|Sud\u00e1n|Sud\u00e1n del Sur|Togo|Uruguay|Yemen|Comoras|Santa Sede|(?:Rep\u00fablica|Federaci\u00f3n|Estados|Emiratos|Islas|Pa\u00edses|Reino|Estado)\b.*)$/u;
/* Lugares con art\u00edculo: los que empiezan por un nombre com\u00fan (\u00abla Franja de Gaza\u00bb) y algunos m\u00e1s. */
const LUGAR_ART = /^(?:(?:Franja|Ribera|Cuerno|Oriente|Golfo|Mar|Oc\u00e9ano|Regi\u00f3n|Pen\u00ednsula|Valle|Lago|R\u00edo|Monte|Montes|Cuenca|Desierto|Canal|Estrecho|Zona|Cordillera|Delta|Altos|Alto|Bajo|Gran)\b.*|Sahel|Gol\u00e1n|Magreb|Caribe|Pac\u00edfico|Atl\u00e1ntico|Mediterr\u00e1neo|B\u00e1ltico|\u00c1rtico|Ant\u00e1rtico|S\u00e1hara Occidental|Kurdist\u00e1n iraqu\u00ed)$/u;
function gramEs(es) {
  const w = String(es || '').trim().split(/\s+/);
  if (!w[0]) return null;
  const h = w[0].toLowerCase();
  if (ES_HEAD[h]) return { a: artDe(ES_HEAD[h], 's'), g: ES_HEAD[h], n: 's' };
  for (const cut of [1, 2]) { const b = h.slice(0, -cut); if (h.endsWith(cut === 1 ? 's' : 'es') && ES_HEAD[b]) return { a: artDe(ES_HEAD[b], 'p'), g: ES_HEAD[b], n: 'p' }; }
  return null;
}
function gramEn(orig) {
  const w = String(orig || '').replace(/[\u2019']s\b/g, '').split(/\s+/).filter(Boolean);
  const i = w.findIndex(x => /^(?:of|for|on)$/i.test(x));
  const h = (i > 0 ? w[i - 1] : w[w.length - 1] || '').toLowerCase().replace(/[^a-z]/g, '');
  const x = EN_HEAD[h];
  return x ? { a: artDe(x.g, x.n), g: x.g, n: x.n } : null;
}

function create(opts) {
  const o = opts || {};
  const srcLang = o.srcLang === 'fr' ? 'fr' : 'en';
  const cats = new Set(o.cats || CATS);
  const skip = new Set((o.skip || []).map(s => String(s).trim().toLowerCase()).filter(Boolean));
  /* Lo que has dejado de enmascarar corta las secuencias de may\u00fasculas: sin \u00abChad\u00bb, \u00abChad and Niger\u00bb no es un nombre. */
  const skipRe = skip.size ? new RegExp('(?<![\\p{L}\\p{N}])(?:' + Array.from(skip).filter(x => /\p{L}/u.test(x)).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}])', 'giu') : null;
  // Con el ap\u00f3strofo recto o el tipogr\u00e1fico: \u00abMa'aden\u00bb y \u00abMa\u2019aden\u00bb son el mismo t\u00e9rmino.
  const _apos = L => [...new Set(L.flatMap(x => { x = String(x); return /['\u2019]/.test(x) ? [x, x.replace(/\u2019/g, "'"), x.replace(/'/g, '\u2019')] : [x]; }))];
  const userTerms = (o.terms || []).filter(t => t && t.en).map((t, i) => { const m = /^(el|la|los|las)\s+(?=\S)/.exec(String(t.es || '')); return { id: 'u' + i, key: 't:u' + i, cat: CAT_ES[t.cat] ? t.cat : 'X', art: t.art || (m ? m[1] : ''), en: _apos([t.en, ...(t.alt || [])]), fr: _apos([t.en, ...(t.alt || [])]), es: [m ? t.es.slice(m[0].length) : (t.es || t.en)], sinEs: !t.es, nocase: !!t.nocase }; });
  const OVR = {}, REV = {}, GRAM = {};
  for (const [k, v] of Object.entries(o.gram || {})) if (gramDeCodigo(v)) GRAM[String(k).toLowerCase()] = v;
  const GRAMG = {};
  for (const [k, v] of Object.entries(o.gramGlos || {})) if (gramDeCodigo(v)) GRAMG[String(k).toLowerCase()] = v;
  /* Una forma espa\u00f1ola con su art\u00edculo delante (\u00ablas Fuerzas de la Costa Norte\u00bb, venga de DeepL, de tu glosario o de una
     lista): el art\u00edculo no va en la forma (lo escribe Claude delante de la etiqueta y, si no, se duplicar\u00eda: \u00ablas las
     Fuerzas\u00bb); pasa a ser el art\u00edculo de la etiqueta, salvo que ya le hayas dado uno. */
  const ART0 = /^(el|la|los|las)\s+(?=\S)/;
  for (const [k0, v0] of Object.entries(o.override || {})) if (v0) {
    const k = String(k0).toLowerCase(); let v = String(v0).trim();
    const m = ART0.exec(v);
    if (m) { v = v.slice(m[0].length); if (!GRAM[k]) GRAM[k] = m[1]; }
    OVR[k] = v; REV[v.toLowerCase()] = k;
  }
  const entries = (o.gazetteer || []).filter(e => cats.has(e.cat));
  const byKey = new Map();
  for (const e of entries) byKey.set('g:' + e.id, e);
  for (const t of userTerms) byKey.set(t.key, t);
  /* Gentilicios de los pa\u00edses: \u00abChilean\u00bb (ingl\u00e9s) y \u00abchileno, chilena, chilenos, chilenas\u00bb (espa\u00f1ol), con la clave del pa\u00eds. */
  const GENT = { src: new Map(), es: new Map() };
  if (cats.has('PAIS')) for (const e of entries) if (e.cat === 'PAIS' && e.gent) {
    for (const f of e.gent.en || []) if (f && !GENT.src.has(f)) GENT.src.set(f, 'g:' + e.id);
    for (const c of GENT_COD) { const f = e.gent.es && e.gent.es[c]; if (f && !GENT.es.has(f)) GENT.es.set(f, { key: 'g:' + e.id, cod: c }); }
  }
  const _gre = (m) => m.size ? new RegExp('(?<![\\p{L}\\p{N}{\\-])(?:' + Array.from(m.keys()).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}}])', 'gu') : null;
  const GENT_RE = { src: _gre(GENT.src), es: _gre(GENT.es) };
  const ctx = { gaz: compileGazetteer(entries), terms: userTerms.length ? compileGazetteer(userTerms, e => e.key) : null, cats, acronyms: o.acronyms !== false, spelled: false };
  const reg = new Map(), byTag = new Map(), order = [], count = {};
  let lower = new Set(), personRe = null, personKey = new Map(), loneRe = null, G = null, dirty = true;
  /* L\u00e9xico de Legacy ({ en, es: palabras que all\u00ed aparecen en min\u00fascula; frecuente(frase): en cu\u00e1ntos segmentos est\u00e1}). */
  const LEX = o.lexicon && o.lexicon.en ? o.lexicon : null;
  /* Nombres que ya conoces (tu glosario de etiquetas, los de DeepL Assistant): se reconocen enteros. */
  const CONOCIDOS = new Set((o.conocidos || []).map(x => String(x || '').trim().toLowerCase()).filter(x => x.includes(' ')));
  let midCaps = new Set();
  const PER_HINT = new Set(), CLS = new Map(), apMap = new Map(), PARTES_Y = new Set();

  function ent(key, cat) {
    let e = reg.get(key);
    if (!e) {
      count[cat] = (count[cat] || 0) + 1;
      let g = byKey.get(key) || null;
      // Una unidad militar numerada: su forma espa\u00f1ola por defecto, con el ordinal delante (\u00abla 111\u00aa Brigada\u00bb).
      if (!g && key.startsWith('unit:')) { const [, n, h, adj] = key.split(':'), u = UNIT_EN[h]; if (u && !adj) g = { es: [n + (u[1] === 'f' ? '\u00aa ' : '\u00ba ') + u[0]], art: u[1] === 'f' ? 'la' : 'el' }; }
      e = { key, cat, n: count[cat], art: g && g.art || '', src: {}, tgt: {}, g };
      reg.set(key, e); byTag.set(cat + e.n, e); order.push(e); dirty = true;
    }
    return e;
  }
  function detect(text, lang) {
    let sp = detectSpans(text, lang, ctx).filter(s => !skip.has(String(s.surface).toLowerCase()));
    if (personRe) {
      const add = [];
      personRe.lastIndex = 0;
      for (const m of String(text).matchAll(personRe)) {
        const start = m.index, end = start + m[0].length, taken = x => x.start < end && start < x.end;
        if (sp.some(taken) || add.some(taken) || skip.has(m[0].toLowerCase())) continue;
        add.push({ start, end, cat: 'PER', key: personKey.get(m[0]), surface: m[0], art: '', src: 'per+' });
      }
      if (add.length) sp = sp.concat(add).sort((a, b) => a.start - b.start);
    }
    const gre = lang === 'es' ? GENT_RE.es : GENT_RE.src;
    if (gre) {
      const add = [];
      gre.lastIndex = 0;
      for (const m of String(text).matchAll(gre)) {
        const start = m.index, end = start + m[0].length;
        if (skip.has(m[0].toLowerCase()) || sp.some(x => x.start < end && start < x.end)) continue;
        const g = lang === 'es' ? GENT.es.get(m[0]) : { key: GENT.src.get(m[0]) };
        add.push({ start, end, cat: 'PAIS', key: g.key, art: '', src: 'gaz', gent: true, cod: g.cod || '', surface: m[0] });
      }
      if (add.length) sp = sp.concat(add).sort((a, b) => a.start - b.start);
    }
    if (cats.has('NP')) sp = capMerge(String(text), lang, sp, esTitular(text));
    if (lang === 'es') sp = formasEs(String(text), sp);
    return sp;
  }
  /* The Spanish forms you gave (or that were learnt from your revision) are found in Spanish text even when they do not
     look like a name: \u00abconsejo municipal de Eastbrook\u00bb starts in lower case and the capitals rule misses it, so it was
     left visible in your revised part. Whole words, any case; the entity of the original form it belongs to. */
  let REV_RE = null;
  function formasEs(text, sp) {
    if (REV_RE === null) {
      const L = Object.keys(REV).filter(f => f.length >= 4 && /\p{L}/u.test(f) && !skip.has(f)).sort((a, b) => b.length - a.length);
      REV_RE = L.length ? new RegExp('(?<![\\p{L}\\p{N}{])(?:' + L.map(_rx).join('|') + ')(?![\\p{L}\\p{N}}])', 'giu') : false;
    }
    if (!REV_RE) return sp;
    const add = [];
    REV_RE.lastIndex = 0;
    for (const m of text.matchAll(REV_RE)) {
      const start = m.index, end = start + m[0].length;
      if (sp.some(x => x.start < end && start < x.end) || add.some(x => x.start < end && start < x.end)) continue;
      const k = REV[m[0].toLowerCase()];
      let key = 'cap:' + k;
      for (const e of reg.values()) if (Object.keys(e.src).some(f => f.toLowerCase() === k)) { key = e.key; break; }
      const e0 = reg.get(key);
      add.push({ start, end, cat: (e0 && e0.cat) || CLS.get(key) || 'NP', key, art: '', src: 'ovr', surface: m[0] });
    }
    return add.length ? sp.concat(add).sort((a, b) => a.start - b.start) : sp;
  }
  /* Secuencias de palabras con may\u00fascula inicial (Government of National Unity, Northern Coast Armed Forces). */
  const esComun = (w, lang) => { const l = String(w || '').toLowerCase(); return lower.has(l) || !!(LEX && (lang === 'es' ? LEX.es : LEX.en).has(l)); };
  const esPrincipio = (text, pos) => /(?:^|[.!?:;\n\u2022]|>>>|\t)\s*["\u201c\u2018(\u00ab\-\u2013\u2014]?\s*$/.test(text.slice(Math.max(0, pos - 12), pos)) || pos === 0;
  /* \u00bfUna palabra suelta con may\u00fascula es un nombre? Solo con el l\u00e9xico de Legacy: si all\u00ed nunca va en min\u00fascula. */
  function palabraNombre(text, a, w, lang) {
    if (!LEX || w.length < 3 || isAcronymForm(w) || NO_NOMBRE.has(w) || CAP_STOP.has(w.toLowerCase()) || INST.has(w.toLowerCase()) || CONN_W.has(w.toLowerCase())) return false;
    if (mesDe(w) || esComun(w, lang) || esComun(w.replace(/[\u2019']s$/, ''), lang)) return false;
    if (/^\p{Lu}[\p{Ll}]*-\p{Ll}/u.test(w)) return false;                  // \u00abSub-regional\u00bb
    if (esPrincipio(text, a) && !midCaps.has(w)) return false;
    return true;
  }
  function capMerge(text, lang, sp, titular) {
    const add = [];
    let base = sp.slice();
    const T = skipRe ? text.replace(skipRe, x => 'x'.repeat(x.length)) : text;
    const libre = (a, b, sinGaz) => !base.concat(add).some(x => x.start < b && a < x.end && !(sinGaz && x.src === 'gaz' && x.start >= a && x.end <= b));
    // 2.7 Nombres conocidos, enteros: en tu glosario de etiquetas, en DeepL Assistant o al menos dos veces en Legacy.
    if (lang !== 'es' && (CONOCIDOS.size || (LEX && LEX.frecuente))) {
      for (const m of T.matchAll(CHAIN_RE)) {
        const W = [...m[0].matchAll(/\S+/g)].map(x => ({ w: x[0], a: m.index + x.index }));
        if (W.length > 12) continue;
        let hit = null;
        // el m\u00e1s largo que se conozca; la \u00faltima palabra puede llevar pegado un \u00ab-Pa\u00eds\u00bb (\u00abCoast-Ruritania\u00bb)
        for (let i = 0; i < W.length; i++) {
          if (!/^\p{Lu}/u.test(W[i].w) || CAP_LEAD.test(W[i].w + ' ')) continue;
          for (let k = W.length; k > i + 2; k--) {
            if (!/^\p{Lu}/u.test(W[k - 1].w)) continue;
            const a = W[i].a, b0 = W[k - 1].a + W[k - 1].w.length, suf = /[\-\u2010\u2011]\p{Lu}[\p{L}\p{M}]+$/u.exec(W[k - 1].w);
            for (const b of suf ? [b0, b0 - suf[0].length] : [b0]) {
              if (hit && b - a <= hit[1] - hit[0]) continue;
              const f = text.slice(a, b), fl = f.toLowerCase();
              if (CAP_STOP.has(fl) || skip.has(fl) || TITULO.test(f) || RANGO.test(f) || EDGE_TIT.has(f.split(/\s+/)[0])) continue;
              if (CONOCIDOS.has(fl) || (LEX && LEX.frecuente && LEX.frecuente(f) >= 2)) hit = [a, b];
            }
          }
        }
        if (!hit) continue;
        let [a, b] = hit;
        const suf = /^[\-\u2010\u2011]\p{Lu}[\p{L}\p{M}]+/u.exec(text.slice(b));            // \u00ab\u2026the Coast-Ruritania\u00bb
        if (suf) b += suf[0].length;
        if (base.concat(add).some(x => x.start <= a && b <= x.end)) continue;              // ya es un nombre del diccionario (\u00abBosnia and Herzegovina\u00bb)
        if (base.concat(add).some(x => x.start < b && a < x.end && !(x.start >= a && x.end <= b))) continue;
        base = base.filter(x => !(x.start >= a && x.end <= b));
        add.push(mk(text, a, b, lang));
      }
    }
    for (const m of T.matchAll(CAP_RE)) {
      if (add.some(x => x.start <= m.index && m.index + m[0].length <= x.end)) continue;
      let s = m[0].replace(/[\-\u2010\u2011](?:\p{Ll}[\p{L}\p{M}\u2019'\-]*)$/u, ''), st = m.index, k;   // \u00abForces-affiliated\u00bb \u2192 \u00abForces\u00bb
      while ((k = CAP_LEAD.exec(s))) { s = s.slice(k[0].length); st += k[0].length; }
      // A principio de frase, una palabra com\u00fan no es parte del nombre: \u00abKey State institutions\u00bb, \u00abSevere Floods\u00bb.
      { const p0 = /^(\S+)\s+(?=\p{Lu})/u.exec(s); if (p0 && esPrincipio(text, st) && esComun(p0[1], lang) && !midCaps.has(p0[1]) && !CONOCIDOS.has(s.toLowerCase())) { st += p0[0].length; s = s.slice(p0[0].length); } }
      let s0 = s.toLowerCase();
      for (const p of CAP_STOP) if (s0.startsWith(p + ' ')) { const cut = s.slice(p.length).match(/^\s+(?:(?:of|the|for|and|on|de|del|la|las|los|el|y|du|des|le|les|et)\s+)*/)[0]; st += p.length + cut.length; s = s.slice(p.length + cut.length); s0 = s.toLowerCase(); }
      if (TITULO.test(s)) { const k2 = TITULO_PRE.exec(s); if (!k2) continue; st += k2[0].length; s = s.slice(k2[0].length); const c2 = cortaPost(s); if (c2 >= s.length) continue; st += c2; s = s.slice(c2); s0 = s.toLowerCase(); for (const p of CAP_STOP) if (s0.startsWith(p + ' ')) { const cut = s.slice(p.length).match(/^\s+(?:(?:of|the|for|and|on|de|del|la|las|los|el|y|du|des|le|les|et)\s+)*/)[0]; st += p.length + cut.length; s = s.slice(p.length + cut.length); s0 = s.toLowerCase(); } }
      // 2.4 El grado queda fuera: \u00abGeneral {PER1}\u00bb.
      const rg = RANGO.exec(s);
      if (rg) { const r = s.slice(rg[0].length); if (r && /^\p{Lu}/u.test(r) && !r.split(/\s+/).some(w => INST.has(w.toLowerCase()))) { st += rg[0].length; s = r; s0 = s.toLowerCase(); PER_HINT.add(s0); } }
      // Cargos en los bordes: fuera.
      for (let g = 0; g < 3; g++) {
        const ml = /^(\S+)\s+(?:(?:of|de|del|of\s+the|de\s+la|de\s+los|de\s+las)\s+)?(?=\p{Lu})/u.exec(s);
        if (ml && EDGE_TIT.has(ml[1])) { st += ml[0].length; s = s.slice(ml[0].length); continue; }
        const mr = /\s+(?:(?:of|de|del)\s+)?(\S+)$/u.exec(s);
        if (mr && EDGE_TIT.has(mr[1])) { s = s.slice(0, s.length - mr[0].length); continue; }
        break;
      }
      s0 = s.toLowerCase();
      // 2.2 En un t\u00edtulo todo va con may\u00fascula: el nombre empieza en la primera palabra poco com\u00fan.
      if (titular) {
        if (!LEX) continue;
        const W = [...s.matchAll(/\S+/g)];
        const i0 = W.findIndex(x => /^\p{Lu}/u.test(x[0]) && !esComun(x[0], lang) && !NO_NOMBRE.has(x[0]));
        if (i0 < 0) continue;
        st += W[i0].index; s = s.slice(W[i0].index); s0 = s.toLowerCase();
      }
      const rangos = partirY(text, st, st + s.length, base);
      for (const [a, b] of rangos) {
        const w = text.slice(a, b);
        // una sola palabra de un par (\u00abArvel and Tosk\u00bb): es un nombre, y se oculta tambi\u00e9n donde aparezca suelta
        if (rangos.length > 1 && !/\s/.test(w)) {
          if (w.length >= 3 && !NO_NOMBRE.has(w) && !INST.has(w.toLowerCase()) && !isOrdinaryWord(w, lower) && !(LEX && esComun(w, lang)) && libre(a, b)) { add.push(mk(text, a, b, lang)); PARTES_Y.add(w); }
          continue;
        }
        procesa(text, lang, a, b, base, add, (nb) => { base = nb; });
      }
    }
    // 2.8a Unidades militares numeradas, en las dos lenguas, con una sola clave por unidad.
    for (const [k, re] of (UNIT_RE[lang === 'es' ? 'es' : 'en'] || []).entries()) for (const m of text.matchAll(re)) {
      // \u00ab2nd Infantry Division\u00bb y \u00ab2nd Armoured Division\u00bb son unidades distintas: lo de en medio va en la clave (y entonces
      // la forma espa\u00f1ola no se adivina: queda pendiente para que la des t\u00fa).
      const enAdj = lang !== 'es' && !k, a = m.index, b = a + m[0].length, num = k ? m[2] : m[1], headRaw = (k ? m[1] : enAdj ? m[3] : m[2]).replace(/\s+/g, ' ');
      const adj = enAdj ? String(m[2] || '').trim().toLowerCase().replace(/\s+/g, '-') : '';
      if (!/^\p{Lu}/u.test(headRaw)) continue;                     // \u00abtwo brigades\u00bb, \u00abthe battalion\u00bb no son nombres
      // Con la bandera i, \p{Lu} tambi\u00e9n acepta min\u00fasculas: lo de en medio tiene que ir de verdad con may\u00fascula
      // (\u00ab2024 the Riverside Martyrs Brigade\u00bb no es una unidad), y un a\u00f1o sin ordinal tampoco (\u00abin 2024 Brigade commanders\u00bb).
      if (enAdj && m[2] && !String(m[2]).trim().split(/\s+/).every(w => /^\p{Lu}/u.test(w))) continue;
      if (!k && /^(?:19|20)\d\d(?![\p{L}])/u.test(m[0])) continue;
      const head = lang === 'es' ? UNIT_ES[headRaw.toLowerCase()] : headRaw.toLowerCase();
      if (!head || base.concat(add).some(x => x.src === 'gaz' && x.start < b && a < x.end)) continue;
      base = base.filter(x => !(x.start < b && a < x.end));
      for (let q = add.length - 1; q >= 0; q--) if (add[q].start < b && a < add[q].end) add.splice(q, 1);
      add.push({ start: a, end: b, cat: cats.has('ORG') ? 'ORG' : 'NP', key: 'unit:' + Number(num) + ':' + head + (adj ? ':' + adj : ''), art: UNIT_EN[head][1] === 'f' ? 'la' : 'el', src: 'unit', surface: text.slice(a, b) });
    }
    // 2.8 N\u00fameros que forman parte de un nombre: \u00ab444 Brigade\u00bb, \u00ab444th Brigade\u00bb, \u00ab3+3 Joint Commission\u00bb.
    if (lang !== 'es') for (const m of text.matchAll(NUMNOM_RE)) {
      const a = m.index, b = a + m[0].length, nom = m[2], ws = nom.split(/\s+/);
      if (add.some(x => x.src === 'unit' && x.start < b && a < x.end)) continue;
      if (CAP_STOP.has(nom.toLowerCase()) || [...CAP_STOP].some(p => nom.toLowerCase().startsWith(p + ' '))) continue;
      if (!(ORG_HEAD.has(ws[ws.length - 1].toLowerCase()) || capsIn(nom) >= 2)) continue;
      if (skip.has(m[0].toLowerCase()) || base.concat(add).some(x => x.start < b && a < x.end && !(x.start >= a && x.end <= b))) continue;
      base = base.filter(x => !(x.start >= a && x.end <= b));
      for (let q = add.length - 1; q >= 0; q--) if (add[q].start >= a && add[q].end <= b) add.splice(q, 1);
      add.push(mk(text, a, b, lang));
    }
    // 2.9 Un mes suelto unido a una fecha enmascarada: \u00ablate June and early July 2026\u00bb.
    const fechas = base.filter(x => x.cat === 'FECHA');
    if (fechas.length) for (const m of text.matchAll(MES_SUELTO_RE)) {
      const a = m.index, b = a + m[1].length, f = fechas.find(x => x.start >= b && x.start - b <= 25 && /^\s+(?:and|or|to|through|until|y|o|a|hasta|et|ou|au)\s+(?:(?:early|mid|late|the end of|end of|principios de|mediados de|finales de|fin de|d\u00e9but|mi|fin)[\s\-]+)?$|^\s*[\u2013\u2014-]\s*$/i.test(text.slice(b, x.start)));
      if (!f || !libre(a, b)) continue;
      // sin a\u00f1o: \u00abfinales de junio y principios de julio de 2026\u00bb
      add.push({ start: a, end: b, cat: 'FECHA', key: 'date:????-' + String(mesDe(m[1])).padStart(2, '0'), art: '', src: 'date', surface: m[1] });
    }
    if (loneRe) {
      const all = () => base.concat(add);
      loneRe.lastIndex = 0;
      for (const m of text.matchAll(loneRe)) {
        const a = m.index, b = a + m[0].length;
        if (skip.has(m[0].toLowerCase()) || all().some(x => x.start < b && a < x.end)) continue;
        const pk = apMap.get(m[0]);
        if (pk) add.push({ start: a, end: b, cat: (reg.get(pk) || {}).cat || CLS.get(pk) || 'PER', key: pk, art: '', src: 'cap', ape: true, surface: m[0] });
        else add.push(mk(text, a, b, lang));
      }
    }
    // 2.1 Una palabra suelta con may\u00fascula que en Legacy nunca va en min\u00fascula (\u00abArvel\u00bb, \u00abTosk\u00bb).
    if (LEX) for (const m of T.matchAll(/\p{Lu}[\p{L}\p{M}\u2019'\-]{2,}/gu)) {
      let w = m[0].replace(/[\u2019']s$/, '').replace(/[\-\u2010\u2011]+$/, ''), a = m.index;
      if (/[\-\u2010\u2011]\p{Ll}/u.test(w)) w = w.replace(/[\-\u2010\u2011]\p{Ll}.*$/u, '');      // \u00abArvel-based\u00bb \u2192 \u00abArvel\u00bb
      const b = a + w.length;
      if (!libre(a, b) || !palabraNombre(text, a, w, lang)) continue;
      add.push(mk(text, a, b, lang));
    }
    if (!add.length) return base.length === sp.length ? sp : base.slice().sort((a, b) => a.start - b.start);
    return base.concat(add).sort((a, b) => a.start - b.start);
  }
  /* 2.5 \u00abArvel and Tosk\u00bb son dos nombres; \u00abMinistry of Planning and Finance\u00bb o \u00abBosnia and Herzegovina\u00bb, uno. */
  function partirY(text, a, b, base) {
    const s = text.slice(a, b), m = /^(.+?)\s+(?:and|y|e|et)\s+(?:the\s+|la\s+|el\s+|los\s+|las\s+)?(.+)$/u.exec(s);
    if (!m) return [[a, b]];
    const iy = a + m[1].length;
    if (/\s(?:of|for|on|de|del|para|pour|sur|du|des)\s/i.test(' ' + m[1] + ' ')) return [[a, b]];
    if (base.some(x => (x.src === 'gaz' || x.src === 'term') && x.start < iy + 1 && iy < x.end)) return [[a, b]];
    if (CONOCIDOS.has(s.toLowerCase())) return [[a, b]];
    const b2 = a + s.length - m[2].length;
    return [[a, iy]].concat(partirY(text, b2, b, base));
  }
  function procesa(text, lang, st, en2, base, add, setBase) {
    let s = text.slice(st, en2);
    const s0 = s.toLowerCase();
    if (capsIn(s) < 2 || CAP_STOP.has(s0) || skip.has(s0) || TITULO.test(s)) return;
    const ov2 = base.filter(x => x.start < en2 && st < x.end);
    const dentro = ov2.length && ov2.every(x => x.src === 'gaz' && /^(PAIS|LUGAR|ORG|ORGANO)$/.test(x.cat) && x.start >= st && x.end <= en2);
    if (dentro) {
      // 2.6 Un gentilicio delante de un nombre sin n\u00facleo de organizaci\u00f3n se queda aparte: \u00abChilean Arvel-based\u00bb.
      const g0 = ov2.length === 1 && ov2[0].gent && ov2[0].start === st ? ov2[0] : null;
      if (g0) {
        const r = text.slice(g0.end, en2).trim();
        if (!r.split(/\s+/).some(w => ORG_HEAD.has(w.toLowerCase().replace(/[\u2019']s$/, '')))) {
          if (capsIn(r) >= 2) add.push(mk(text, en2 - r.length, en2, lang));
          return;
        }
      }
      let resto = s; for (const x of ov2) resto = resto.replace(text.slice(x.start, x.end), ' ');
      if (capsIn(resto) >= 1) { setBase(base.filter(x => !ov2.includes(x))); add.push(mk(text, st, en2, lang)); return; }
    }
    let pieces = [[st, en2]], k;
    for (const x of ov2) pieces = pieces.flatMap(([a, b]) => (x.end <= a || x.start >= b) ? [[a, b]] : [[a, x.start], [x.end, b]]);
    for (let [a, b] of pieces) {
      let t = text.slice(a, b);
      const l = t.length - t.replace(/^[\s,;:()]+/, '').length; a += l; t = t.slice(l);
      t = t.replace(/[\s,;:()]+$/, ''); b = a + t.length;
      const cl = (CONN_EDGE_L.exec(t) || [''])[0]; a += cl.length; t = t.slice(cl.length);
      const cr = (CONN_EDGE_R.exec(t) || [''])[0]; t = t.slice(0, t.length - cr.length); b = a + t.length;
      while ((k = CAP_LEAD.exec(t))) { a += k[0].length; t = t.slice(k[0].length); }
      if (TITULO.test(t)) { const k2 = TITULO_PRE.exec(t); if (!k2) continue; a += k2[0].length; t = t.slice(k2[0].length); const c2 = cortaPost(t); if (c2 >= t.length) continue; a += c2; t = t.slice(c2); }
      if (capsIn(t) < 2 || CAP_STOP.has(t.toLowerCase()) || skip.has(t.toLowerCase()) || TITULO.test(t)) continue;
      add.push(mk(text, a, b, lang));
    }
  }
  function mk(text, a, b, lang) {
    // El posesivo no es parte del nombre: \u00abTosk Brigade's\u00bb es \u00abTosk Brigade\u00bb; \u00abthe Forces' positions\u00bb, \u00abForces\u00bb.
    if (lang !== 'es') { const t = text.slice(a, b); if (/\p{L}['\u2019]s$/u.test(t)) b -= 2; else if (/s['\u2019]$/u.test(t)) b -= 1; }
    const surface = text.slice(a, b), low = surface.toLowerCase();
    const key = lang === 'es' ? (REV[low] ? 'cap:' + REV[low] : reg.has('cap:' + low) ? 'cap:' + low : 'capes:' + low) : 'cap:' + low;
    return { start: a, end: b, cat: CLS.get(key) || 'NP', key, art: '', src: 'cap', surface };
  }
  function note(s, lang) {
    const e = ent(s.key, s.cat);
    if (s.gent || s.ape) { const k = s.gent ? (lang === 'es' ? 'gtgt' : 'gsrc') : 'asrc', gs = (e[k] = e[k] || {}); if (!gs[s.surface]) dirty = true; gs[s.surface] = (gs[s.surface] || 0) + 1; return e; }
    const side = lang === 'es' ? e.tgt : e.src;
    if (!side[s.surface]) dirty = true;
    side[s.surface] = (side[s.surface] || 0) + 1;
    if (s.art && !e.art) e.art = s.art;
    return e;
  }
  function hasBoth(e) {
    const f = Object.keys(e.src).concat(Object.keys(e.tgt), e.g ? [].concat(e.g.en || [], e.g.fr || [], e.g.es || []) : []);
    return f.some(isAcronymForm) && f.some(x => !isAcronymForm(x));
  }
  function tagOf(e, surface, s) {
    if (s && s.gent) return '{' + e.cat + e.n + 'g' + (s.cod ? ':' + s.cod : '') + '}';
    if (s && s.ape) return '{' + e.cat + e.n + 'a}';
    return '{' + e.cat + e.n + (isAcronymForm(surface) && hasBoth(e) ? 's' : '') + '}';
  }

  /* 2.3 Qu\u00e9 es un nombre detectado por may\u00fasculas: persona, organizaci\u00f3n, lugar u otro. Votos por aparici\u00f3n. */
  function voto(votos, s, text, lang) {
    const v = votos.get(s.key) || { PER: 0, ORG: 0, LUGAR: 0 };
    const surf = s.surface, ws = surf.split(/\s+/), wl = ws.map(w => w.toLowerCase().replace(/[\u2019']s$/, ''));
    const iof = wl.findIndex(w => /^(of|for|on|de|del|para)$/.test(w)), head = iof > 0 ? wl[iof - 1] : wl[wl.length - 1];
    const pre = text.slice(Math.max(0, s.start - 40), s.start), post = text.slice(s.end, s.end + 50);
    if (ORG_HEAD.has(head) || (lang === 'es' && ORG_HEAD.has(wl[0]))) v.ORG += 3;
    if (LUGAR_HEAD.has(head) || (lang === 'es' && LUGAR_HEAD.has(wl[0]))) v.LUGAR += 3;
    if (/^\s+(?:district|province|region|governorate|area|airbase|air\s+base|port|city|town|village|oasis|municipality|border|crossing|corridor)\b/i.test(post)) v.LUGAR += 3;
    if (PER_HINT.has(surf.toLowerCase())) v.PER += 3;
    if (/(?:\bMr|\bMrs|\bMs|\bDr|\bSr|\bSra)\.?\s+$/.test(pre)) v.PER += 3;
    if (NOMBRES_PILA.has(ws[0]) && ws.length >= 2 && !wl.some(w => INST.has(w))) v.PER += 2;
    if (/^[\u2019']s\b/.test(post) && ws.length <= 3 && !wl.some(w => INST.has(w))) v.PER += 1;
    if (/^,\s+(?:a|an|the|un|una|el|la)?\s*(?:senior|former|deputy|chief|head|commander|leader|director|officer|spokes\w*|member|minister|general|colonel|president|chair\w*|founder|governor|alto|antiguo|jefe|comandante|dirigente|portavoz)/i.test(post)) v.PER += 3;
    if (/(?:^|\s)(?:in|from|to|towards|toward|through|near|at|via|into|across|outside|around|between|en|desde|hacia|hasta)\s+(?:the\s+)?$/i.test(pre) && !ORG_HEAD.has(head) && ws.length <= 3) v.LUGAR += 2;
    if (ws.length >= 2 && ws.length <= 4 && !wl.some(w => INST.has(w) || CONN_W.has(w)) && /(?:^|\s)(?:al|el|bin|ibn|abu|bint)[\-\u2010\u2011\u2019']/i.test(surf)) v.PER += 1;
    votos.set(s.key, v);
  }
  function decide(v) {
    const L = Object.entries(v).sort((a, b) => b[1] - a[1]);
    return L[0][1] >= 2 && L[0][1] > L[1][1] ? L[0][0] : 'NP';
  }
  /** items: [{ text, lang }] - every text of the document, in order, so that numbering is stable. */
  function prepare(items) {
    items = items.map(i => ({ text: i.text, lang: i.lang === 'es' ? 'es' : srcLang, rev: !!i.rev }));
    for (const e of order) { e.obs = {}; e.the = 0; e.occ = 0; }
    const texts = items.map(i => i.text || '');
    lower = lowercaseWords(texts);
    const spans = items.map(i => detectSpans(i.text || '', i.lang, ctx).filter(s => !skip.has(String(s.surface).toLowerCase())));
    if (cats.has('PER')) {
      const forms = new Map();
      for (const sp of spans) for (const s of sp) {
        if (s.src !== 'per') continue;
        const w = String(s.surface).split(/\s+/).filter(Boolean);
        for (let i = 0; i < w.length; i++) {
          const f = w.slice(i).join(' ').replace(/[.,;:]+$/, '');
          if (f.length >= 3 && /^\p{Lu}/u.test(f) && !forms.has(f) && !isOrdinaryWord(f, lower)) forms.set(f, s.key);
        }
      }
      personKey = forms;
      personRe = forms.size ? new RegExp('(?<![\\p{L}\\p{N}{])(?:' + Array.from(forms.keys()).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}}])', 'gu') : null;
    }
    midCaps = new Set();
    for (const t of texts) for (const m of String(t).matchAll(/\p{Lu}[\p{L}\p{M}\u2019'\-]{2,}/gu)) if (!/(?:^|[.!?:;\n\u2022]|>>>|\t)\s*["\u201c\u2018(\u00ab\-\u2013\u2014]?\s*$/.test(t.slice(Math.max(0, m.index - 12), m.index)) && m.index > 0) midCaps.add(m[0]);
    if (cats.has('NP')) {
      CLS.clear(); apMap.clear(); PER_HINT.clear(); PARTES_Y.clear(); loneRe = null;
      const ap = new Set(), votos = new Map(), apCand = [];
      for (const it of items) { const t = it.text || ''; for (const s of detect(t, it.lang)) if (s.src === 'cap' && !s.ape) {
        voto(votos, s, t, it.lang);
        const a = apellido(s.surface, lower); if (a) { ap.add(a); apCand.push([a, s.key]); }
      } }
      for (const [k, v] of votos) { const c = decide(v); if (c !== 'NP') CLS.set(k, c); }
      for (const w of PARTES_Y) if (!skip.has(w.toLowerCase())) ap.add(w);
      for (const [a, k] of apCand) if (CLS.get(k) === 'PER' && !apMap.has(a)) apMap.set(a, k);
      // Formas cortas que has pedido ocultar (\u00abZarnov\u00bb de \u00abGeneral Ivo Zarnov\u00bb): sueltas, sin romper el nombre largo.
      for (const f of o.cortos || []) { const x = String(f || '').trim(); if (x.length >= 2 && !skip.has(x.toLowerCase())) ap.add(x); }
      // Personas y nombres que has a\u00f1adido t\u00fa (\u00abIvo Zarnov\u00bb): su apellido suelto (\u00abZarnov\u2019s resignation\u00bb) tambi\u00e9n.
      for (const u of userTerms) if (u.cat === 'PER' || u.cat === 'NP') for (const f of u.en) { const x = apellido(f, lower); if (x && !userTerms.some(v => v.en.some(g => g.toLowerCase() === x.toLowerCase()))) ap.add(x); }
      loneRe = ap.size ? new RegExp('(?<![\\p{L}\\p{N}{\\-])(?:' + Array.from(ap).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}}\\-])', 'gu') : null;
    }
    items.forEach(it => {
      const t = it.text || '';
      for (const s of detect(t, it.lang)) {
        if (s.gent || s.ape) { note(s, it.lang); continue; }
        const e = note(s, it.lang), pre = t.slice(Math.max(0, s.start - 6), s.start);
        if (it.lang === 'es') { if (it.rev) { const m = /(?:^|[^\p{L}])(el|la|los|las|del|al)\s+$/iu.exec(pre); const a = m ? m[1].toLowerCase().replace(/^(?:del|al)$/, 'el') : '-'; e.obs = e.obs || {}; e.obs[a] = (e.obs[a] || 0) + 1; } }
        else { e.occ = (e.occ || 0) + 1; if (/(?:^|[^\p{L}])the\s+$/i.test(pre)) e.the = (e.the || 0) + 1; }
      }
    });
  }
  /* Art\u00edculo, g\u00e9nero y n\u00famero en espa\u00f1ol de una entidad, y de d\u00f3nde sale. */
  function gram(e) {
    if (['NUM', 'FECHA', 'SIMB', 'URL', 'PER'].includes(e.cat)) return null;
    const u = Object.keys(e.src).concat(Object.keys(e.tgt)).map(f => GRAM[f.toLowerCase()]).find(Boolean);
    if (u) return { ...gramDeCodigo(u), src: 't\u00fa', fuerte: true };
    if (e.key.startsWith('t:') && GRAM_CODES.includes(e.art)) return { ...gramDeCodigo(e.art), src: 'tu lista de t\u00e9rminos', fuerte: true };
    const obs = Object.entries(e.obs || {}).filter(([k]) => k !== '-').sort((a, b) => b[1] - a[1]);
    const sin = (e.obs || {})['-'] || 0;
    if (obs.length && obs[0][1] >= sin) { const x = gramDeCodigo(obs[0][0]); return { ...x, src: 'tu revisi\u00f3n', fuerte: true }; }
    const ug = Object.keys(e.src).concat(Object.keys(e.tgt)).map(f => GRAMG[f.toLowerCase()]).find(Boolean);
    if (ug) return { ...gramDeCodigo(ug), src: 'tu glosario', fuerte: true };
    const es = form(e, false, 'es');
    if (e.g && !e.key.startsWith('t:')) {
      const g = e.art === 'la' || e.art === 'las' ? 'f' : 'm', n = e.art === 'los' || e.art === 'las' ? 'p' : 's';
      const con = e.cat === 'PAIS' ? PAIS_ART.test(es) : e.cat === 'LUGAR' ? LUGAR_ART.test(es) : true;
      return { a: con ? artDe(g, n) : '', g, n, src: 'diccionario', fuerte: true };
    }
    const known = es && es.toLowerCase() !== String(_main(e.src) || '').toLowerCase() || Object.keys(e.src).some(f => OVR[f.toLowerCase()]);
    if (known) { const x = gramEs(es); if (x) return { ...x, src: 'forma espa\u00f1ola', fuerte: false }; }
    if (sin && !obs.length) return { a: '', g: '', n: 's', src: 'tu revisi\u00f3n', fuerte: true };
    if (/^\S+\s+(?:and|y|e|et)\s+\S+$/u.test(_main(e.src) || '')) return { a: '', g: '', n: 'p', src: 'deducido del ingl\u00e9s', fuerte: false };
    const x = gramEn(_main(e.src));
    if (x) return { ...x, src: 'deducido del ingl\u00e9s', fuerte: false };
    if (e.occ && !e.the && e.cat !== 'X') return { a: '', g: '', n: 's', src: 'deducido del ingl\u00e9s', fuerte: false };
    return null;
  }
  function buildGuard() {
    const tagFor = new Map();
    for (const e of order.slice().sort((a, b) => (b.cat === 'X') - (a.cat === 'X'))) {
      const forms = Object.keys(e.src).concat(Object.keys(e.tgt), e.g ? [].concat(e.g.en || [], e.g.fr || [], e.g.es || []) : []);
      for (const raw of forms) {
        const f = String(raw || '').trim();
        if (f.length < 3 || tagFor.has(f) || skip.has(f.toLowerCase())) continue;
        if (!/\p{L}/u.test(f) && !/\d[.,\u00a0\u202f ]\d/.test(f) && !/[\/@:]/.test(f)) continue;
        if (isOrdinaryWord(f, lower)) continue;
        tagFor.set(f, tagOf(e, f));
      }
      for (const f of Object.keys(e.asrc || {})) if (f.length >= 3 && !tagFor.has(f) && !skip.has(f.toLowerCase())) tagFor.set(f, '{' + e.cat + e.n + 'a}');
      const gn = e.g && e.g.gent;
      if (gn) {
        for (const f of Object.keys(e.gsrc || {}).concat(gn.en || [])) if (f.length >= 3 && !tagFor.has(f) && !skip.has(f.toLowerCase())) tagFor.set(f, '{' + e.cat + e.n + 'g}');
        for (const c of GENT_COD) { const f = gn.es && gn.es[c]; if (f && f.length >= 3 && !tagFor.has(f) && !skip.has(f.toLowerCase())) tagFor.set(f, '{' + e.cat + e.n + 'g:' + c + '}'); }
      }
    }
    G = tagFor.size ? { tagFor, re: new RegExp('(?<![\\p{L}\\p{N}{])(?:' + Array.from(tagFor.keys()).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}}])', 'gu') } : null;
    dirty = false;
  }
  /** Replaces any real form of an entity of this document that is still in the text by its tag. */
  function guard(text) {
    if (dirty) buildGuard();
    const s = String(text || '');
    if (!G || !s) return s;
    G.re.lastIndex = 0;
    return s.replace(G.re, m => G.tagFor.get(m) || m);
  }
  function mask(text, lang) {
    lang = lang === 'es' ? 'es' : srcLang;
    const t = String(text || '');
    if (!t) return t;
    let out = '', pos = 0;
    for (const s of detect(t, lang)) {
      if (s.start < pos) continue;
      const e = note(s, lang);
      out += t.slice(pos, s.start) + tagOf(e, s.surface, s);
      pos = s.end;
    }
    return guard(out + t.slice(pos));
  }
  function form(e, short, lang) {
    if (lang !== 'es') return _main(e.src, f => isAcronymForm(f) === short) || _main(e.src) || (e.g && (e.g[srcLang] || [])[0]) || _main(e.tgt);
    const ov = Object.keys(e.src).map(f => OVR[f.toLowerCase()]).find(Boolean);
    if (ov) return ov;
    if (e.key.startsWith('t:') && e.g && (e.g.es || [])[0]) return e.g.es[0];
    if (e.cat === 'NUM') return _main(e.tgt) || esNum(_main(e.src), srcLang);
    if (e.cat === 'FECHA') return _main(e.tgt) || esDate(e.key) || _main(e.src);
    if (e.cat === 'SIMB' || e.cat === 'URL' || e.cat === 'PER') return _main(e.src) || _main(e.tgt);
    let f = _main(e.tgt, x => isAcronymForm(x) === short);
    if (f) return f;
    if (e.g) {
      const sm = _main(e.src, x => isAcronymForm(x) === short), i = sm ? (e.g[srcLang] || []).indexOf(sm) : -1;
      if (i > -1 && (e.g.es || [])[i] && isAcronymForm(e.g.es[i]) === short) return e.g.es[i];
      const es = (e.g.es || []).filter(x => isAcronymForm(x) === short);
      if (es.length) return es[0];
      if ((e.g.es || []).length) return e.g.es[0];
    }
    return _main(e.src, x => isAcronymForm(x) === short) || _main(e.src) || _main(e.tgt);
  }
  /** El gentilicio de un pa\u00eds: en espa\u00f1ol con la concordancia pedida; en el original, la forma que ten\u00eda. */
  function gentForm(e, cod, lang) {
    const gn = e.g && e.g.gent;
    if (lang !== 'es') return _main(e.gsrc || {}) || (gn && (gn.en || [])[0]) || '';
    return gn && gn.es ? (gn.es[cod] || gn.es.ms) : _main(e.gtgt || {}) || '';
  }
  /** Tags back to real forms: Spanish forms (lang 'es') or the source forms. */
  function unmask(text, lang) {
    return String(text == null ? '' : text).replace(tagRe(), (all, cat, n, s) => {
      const e = byTag.get(cat + n);
      if (!e) return all;
      if (s && s[0] === 'g') return gentForm(e, s.slice(2) || 'ms', lang || 'es') || all;
      if (s === 'a') { if ((lang || 'es') !== 'es' && e.asrc) return _main(e.asrc); const f = form(e, false, lang || 'es') || ''; return f.split(/\s+/).pop() || all; }
      return form(e, s === 's', lang || 'es') || all;
    });
  }
  function tags(text) { return String(text || '').match(tagRe()) || []; }
  /* Leyenda compacta: una l\u00ednea por etiqueta de nombre (\u00ab{ORG1}: organismo; las, f. pl.\u00bb) y una por tipo para cifras,
     fechas, signaturas y direcciones. Lo que significa cada clave lo explican las instrucciones fijas. */
  function legend(text) {
    const used = Array.from(new Set(tags(text).filter(t => !/g(?::[mf][sp])?\}$/.test(t) && !/a\}$/.test(t)).map(t => tagBase(t).slice(1, -1)))).map(k => byTag.get(k)).filter(Boolean);
    used.sort((a, b) => (a.cat < b.cat ? -1 : a.cat > b.cat ? 1 : a.n - b.n));
    const out = [], grupos = { NUM: 'cifras', FECHA: 'fechas', SIMB: 'signaturas o s\u00edmbolos (se dejan igual)', URL: 'direcciones (se dejan igual)' };
    const rango = L => { const n = L.map(e => e.n), seguidos = n.every((x, i) => !i || x === n[i - 1] + 1); return L.length > 3 && seguidos ? '{' + L[0].cat + n[0] + '} a {' + L[0].cat + n[n.length - 1] + '}' : L.map(e => '{' + e.cat + e.n + '}').join(', '); };
    for (const c of Object.keys(grupos)) { const L = used.filter(e => e.cat === c); if (L.length) out.push(rango(L) + ': ' + grupos[c]); }
    for (const e of used) {
      if (grupos[e.cat]) continue;
      let d = CAT_1[e.cat] || 't\u00e9rmino';
      if (e.cat === 'PER') d += e.art === 'la' ? ' (mujer)' : e.art === 'el' ? ' (hombre)' : '';
      else {
        const x = gram(e), GN = x ? (x.g ? x.g + '. ' : '') + (x.n === 'p' ? 'pl.' : 'sg.') : '';
        d += x && x.a ? '; ' + x.a + ', ' + GN : x ? '; sin art., ' + GN : '; art. ?';
      }
      out.push('{' + e.cat + e.n + '}: ' + d + (hasBoth(e) ? ' (s)' : ''));
    }
    return out.join('\n');
  }

  function list() {
    return order.map(e => ({ tag: '{' + e.cat + e.n + '}', cat: e.cat, catTxt: CAT_ES[e.cat] || e.cat,
      orig: _main(e.src) || _main(e.tgt) || (e.g && (e.g[srcLang] || [])[0]) || _main(e.gsrc || {}), todas: Object.keys(e.src).concat(Object.keys(e.tgt), Object.keys(e.gsrc || {}), Object.keys(e.gtgt || {}), Object.keys(e.asrc || {})), gforms: Object.keys(e.gsrc || {}), forms: Object.keys(e.src).length ? Object.keys(e.src) : Object.keys(e.tgt).length ? Object.keys(e.tgt) : Object.keys(e.gsrc || {}), user: e.key.startsWith('t:'), soloEs: !Object.keys(e.src).length && Object.keys(e.tgt).length > 0, auto: /^(cap|capes|acr):/.test(e.key), ovr: Object.keys(e.src).some(f => OVR[f.toLowerCase()]), unk: (/^(cap|capes):/.test(e.key) || !!(e.g && e.g.sinEs)) && !Object.keys(e.src).some(f => OVR[f.toLowerCase()]) && !['PER', 'NUM', 'FECHA', 'SIMB', 'URL'].includes(e.cat) && !isAcronymForm(_main(e.src) || '') && (form(e, false, 'es') || '').toLowerCase().replace(/\u2019/g, "'") === (_main(e.src) || '').toLowerCase().replace(/\u2019/g, "'"), es: form(e, false, 'es'), gram: gram(e), n: Object.values(e.src).reduce((a, b) => a + b, 0) + Object.values(e.tgt).reduce((a, b) => a + b, 0) }));
  }
  /* Palabras propias de un nombre de varias palabras (\u00abAudit\u00bb de \u00abNorthern Audit Bureau\u00bb, \u00abZarnov\u00bb): si aparecen
     sueltas en lo que se va a enviar, delatan el nombre aunque este est\u00e9 enmascarado. */
  const NO_FUGA = new Set('January February March April May June July August September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday General President Minister Secretary Chair Panel Council Committee State States Member Government National International United Nations Republic Office Group Mission Special Representative Deputy Head Director Commander Prime Senior Acting Interim Annex Article Resolution Paragraph Section Report Enero Febrero Marzo Abril Mayo Junio Julio Agosto Septiembre Octubre Noviembre Diciembre Presidente Presidenta Ministro Ministra Secretario Secretaria Gobierno Nacional Estado Estados Grupo Consejo Comit\u00e9 Rep\u00fablica Oficina Misi\u00f3n Anexo Art\u00edculo Informe'.split(' '));
  function palabrasPropias() {
    const W = new Map();
    for (const e of order) {
      if (!/^(NP|ORG|ORGANO|PER|LUGAR|CARGO|X)$/.test(e.cat)) continue;
      for (const f of Object.keys(e.src).concat(Object.keys(e.tgt))) {
        const w = f.split(/\s+/);
        if (w.length < 2) continue;
        for (const x0 of w) {
          const x = x0.replace(/[\u2019']s$/, '').replace(/[.,;:()]+$/, ''), xl = x.toLowerCase();
          if (x.length < 4 || !/^\p{Lu}/u.test(x) || INST.has(xl) || CONN_W.has(xl) || CAP_STOP.has(xl) || NO_FUGA.has(x) || isAcronymForm(x) || skip.has(xl) || isOrdinaryWord(x, lower) || W.has(x)) continue;
          W.set(x, '{' + e.cat + e.n + '}');
        }
      }
    }
    return W;
  }
  /** Lo que a\u00fan delata un nombre oculto en un texto ya enmascarado: [{ forma, pos, tag }]. No mira el principio de frase. */
  function fugas(text) {
    const s = String(text || ''), out = [];
    if (!s) return out;
    if (dirty) buildGuard();
    if (G) { G.re.lastIndex = 0; for (const m of s.matchAll(G.re)) out.push({ forma: m[0], pos: m.index, tag: G.tagFor.get(m[0]) }); }
    const W = palabrasPropias();
    if (W.size) {
      const re = new RegExp('(?<![\\p{L}\\p{N}{\\-])(?:' + Array.from(W.keys()).sort((a, b) => b.length - a.length).map(_rx).join('|') + ')(?![\\p{L}\\p{N}}])', 'gu');
      for (const m of s.matchAll(re)) {
        const antes = s.slice(Math.max(0, m.index - 4), m.index);
        if (m.index === 0 || /(?:^|[.!?:;\n]|>>>|\t)\s*["\u201c\u2018(\u00ab]?\s*$/.test(s.slice(Math.max(0, m.index - 8), m.index)) || out.some(x => x.pos <= m.index && m.index < x.pos + x.forma.length)) continue;
        if (/[\u00ab\u201c"]$/.test(antes)) continue;
        out.push({ forma: m[0], pos: m.index, tag: W.get(m[0]) });
      }
    }
    return out.sort((a, b) => a.pos - b.pos);
  }
  /** Para corregir el art\u00edculo que escriba la IA delante de cada etiqueta: { '{NP1}': { a, fuerte } }. */
  function arts() { const o = {}; for (const e of order) { const x = gram(e); if (x) o['{' + e.cat + e.n + '}'] = { a: x.a, fuerte: !!x.fuerte }; } return o; }
  return { prepare, mask, guard, unmask, tags, legend, list, arts, fugas, size: () => order.length };
}

/** L\u00e9xico de una memoria de traducci\u00f3n: las palabras que aparecen alguna vez en min\u00fascula, en cada lado.
    trozos: llamadas sucesivas para no bloquear la p\u00e1gina (devuelve una promesa si se pide). */
function construirLexico(en, es) {
  const hacer = (L) => { const S = new Set(), re = /(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{M}\u2019'\-]{2,}/gu; for (const t of L || []) for (const m of String(t).matchAll(re)) S.add(m[0].replace(/[\u2019']s$/, '')); return S; };
  return { en: hacer(en), es: hacer(es) };
}
/* La IA escribe a veces otro art\u00edculo delante de una etiqueta: se pone el que corresponde (\u00abdel\u00bb \u2192 \u00abde las\u00bb). Sin art\u00edculo, solo se quita si se sabe con certeza. */
function arreglaArticulos(text, arts) {
  if (!arts) return String(text || '');
  return String(text || '').replace(/(^|[^\p{L}])(el|la|los|las|del|al)(\s+)(\{[A-Z]+\d+\})/giu, (all, b, w, sp, tag) => {
    const x = arts[tag];
    if (!x || (!x.a && !x.fuerte)) return all;
    const lw = w.toLowerCase(), cap = w[0] !== lw[0];
    let r = !x.a ? (lw === 'del' ? 'de' : lw === 'al' ? 'a' : '') : lw === 'del' ? (x.a === 'el' ? 'del' : 'de ' + x.a) : lw === 'al' ? (x.a === 'el' ? 'al' : 'a ' + x.a) : x.a;
    if (r === lw) return all;
    if (!r) return b + (cap ? tag : tag);
    if (cap) r = r[0].toUpperCase() + r.slice(1);
    return b + r + sp + tag;
  });
}

export const Masker = Object.freeze({ create, CATS, DEFAULT_CATS, CAT_ES, guessLang, esNum, esDate, GRAM_CODES, gramCodigo, arreglaArticulos, TAG_SRC, tagRe, tagsDe, sinEtiquetas, tagBase, NO_NOMBRE, construirLexico });
export default Masker;
