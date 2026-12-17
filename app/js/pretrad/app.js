/**
 * app.js - Pretraducir: pretranslations with the translator's own style (manual, learned rules, revised part,
 * references, Legacy), batch by batch, with the names hidden from the AI, and learning from each revision.
 *
 * Runs in app/pretrad.html, which UMBRA shows in its "Pretraducir" screen (main.js) in a frame of the same
 * address. Everything UMBRA already has, it uses: the providers, keys and model of each module (ai/registry.js,
 * modules.js), every AI call through the gateway (ai/gateway.js: masked text; the translator's Legacy and
 * references as they are, the owner's third exception; the names table), the record of AI use (ai/usage.js),
 * the browser's storage (store/idb.js, through db.js) and the detectors (redact/detect.js, through masker.js).
 * What needs UMBRA's own screens (the model menu, the contextual help, Ajustes, opening a project for review) is
 * asked of the page around the frame with a message (aUmbra; main.js answers): no UMBRA styles in this page.
 *
 * Origin: Pretraducciones con tu estilo (the claude.ai artifact of the same author), index.html (adapted:
 * an ES module; the artifact's own storage, Anthropic client, batches and providers replaced by UMBRA's).
 * Most comments are still in Spanish, as in the original.
 */

import { Masker } from './masker.js';
import * as BS from './borrador-sync.js';
import { openDB, loadLegacyText, saveLegacyText, saveFile } from './db.js';
import { sample, parseJSON, onAIChanged, onRecorded } from './ai.js';
import { PRETRAD_MODULES } from './modules.js';
import { priceFor } from '../ai/usage.js';
import { onSent } from '../ai/leak-guard.js';


/* Each cell of a .stack table knows the title of its column (shown on narrow screens). */
new MutationObserver(()=>{for(const c of document.querySelectorAll('.stack td:not([data-l])')){let i=0,p=c;while(p=p.previousElementSibling)i+=p.colSpan;c.dataset.l=c.closest('table').rows[0].cells[i]?.textContent||''}}).observe(document,{childList:true,subtree:true});
const $=(s,r=document)=>r.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const md=s=>esc(s).replace(/\*\*(.+?)\*\*/g,'<strong>$1</strong>');
const norm=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');
const bytes=s=>new TextEncoder().encode(s).length;
const cut=(s,n)=>s.length>n?s.slice(0,n)+'\u2026':s;
const fN=n=>Number(n).toLocaleString('es-ES');
const clean=s=>String(s||'').replace(/\s+/g,' ').trim();
const fname=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^\w.-]+/g,'_').slice(0,80);

/* Four tabs (the owner's choice, 2026-12-10); each holds one or more views, shown as a row of sub-tabs.
   S.view stays the name of the view (doc, normas, manual...), so every link to a view keeps working. */
const TABS=[['doc','Documento',[['doc','Documento']]],['normas','Normas',[['normas','Normas'],['manual','Manual']]],['refs','Referencias',[['refs','Referencias'],['legacy','Legacy']]],['ajustes','Ajustes',[['gasto','Gasto'],['calidad','Calidad'],['datos','Datos']]]];
const tabDe=v=>TABS.find(x=>x[2].some(y=>y[0]===v))||TABS[0];
const ECO=()=>S.ajustes.contexto!=='full';
const S={aiInfo:{},ajOpen:false,grpOpen:false,provOpen:null,uso:[],addSeg:false,selR:new Set(),enviado:{},mkOpen:false,mkPrev:null,ajustes:{modelo:'opus',esfuerzo:'high',contexto:'eco',aprender:'sonnet',envio:'inmediato'},refs:[],refCache:new Map(),verRef:null,docs:[],docId:null,tandas:[],reglas:[],manualBase:null,manualMeta:null,dpl:null,dplErr:false,manualFile:'',legacy:null,legacyMsg:'Legacy no est\u00e1 cargado: c\u00e1rgalo desde la pesta\u00f1a Legacy',view:'doc',sel:null,run:null,drafts:{},flash:{},creating:false,editRule:null,confirm:null,editMan:false,dbMsg:'Conectando con tus datos\u2026',loaded:false,filtro:'propuesta',pending:false,glosEtq:{},tx:null};
let db=null,unT=null;
const downloads={save:saveFile};
const ESFUERZOS=[['high','Alto'],['medium','Medio'],['low','Bajo'],['auto','El habitual del modelo']];
/* The provider and model of each Pretraducir module are chosen in UMBRA (Ajustes > Modulos, or the button
   of each one here): registry.js keeps them. What this screen needs to know of them, without waiting, is in
   S.aiInfo (refreshAI): { pretrad:{ ok, providerName, modelId, label, adapter, tools, price }, pretradLearn, pretradNames, defer }. */
const MOD_DE={'':'pretrad',apr:'pretradLearn',nom:'pretradNames'};
function modelOpts(uso){
  const module=MOD_DE[uso||'']||'pretrad',inf=S.aiInfo[module]||{};
  const eff=uso==='nom'?'low':uso==='apr'?'medium':S.ajustes.esfuerzo;
  const d=curDoc();
  return{module,effort:eff&&eff!=='auto'?eff:'',model:inf.modelId||'',prov:inf.providerId||'',unmaskedDoc:!!(d&&!mkCfg(d).on)};
}
const aiTools=()=>!!(S.aiInfo.pretrad&&S.aiInfo.pretrad.tools);
const aiDefer=()=>!!(S.aiInfo.defer&&S.aiInfo.defer.ok);
async function refreshAI(){
  const out={};
  for(const m of PRETRAD_MODULES){const inf=await sample.info(m.id);if(inf.ok){try{inf.price=await priceFor(inf.providerId,inf.modelId)}catch{inf.price=null}}out[m.id]=inf}
  out.defer=await sample.deferOk('pretrad');
  S.aiInfo=out;render();
}
const nomIA=m=>{const i=S.aiInfo[m]||{};return !i.ok?'sin proveedor':i.label&&i.label!==i.providerName?`${i.label} (${i.providerName})`:(i.label||i.providerName)};
function vAjustes(){
  const fila=(m,tit)=>`<label class="field" style="margin:0"><span>${tit}</span><button class="sm" data-act="pickModel" data-v="${m}" title="Cambiar el proveedor y el modelo (se guarda en UMBRA \u203a Ajustes \u203a M\u00f3dulos)">${esc(nomIA(m))} \u25be</button></label>`;
  return`${fila('pretrad','Pretraducir con')}${fila('pretradLearn','Aprender con')}${fila('pretradNames','Traducir nombres con')}<label class="field" style="margin:0"><span>Esfuerzo</span><select id="aj-esf">${ESFUERZOS.map(([k,l])=>`<option value="${k}"${S.ajustes.esfuerzo===k?' selected':''}>${l}</option>`).join('')}</select></label><label class="field" style="margin:0"><span>Contexto</span><select id="aj-ctx" title="Cu\u00e1nto material de referencia se env\u00eda en cada tanda"><option value="eco"${ECO()?' selected':''}>Econ\u00f3mico \u00b7 solo lo relevante para la tanda</option><option value="full"${ECO()?'':' selected'}${aiTools()?'':' disabled'}>Completo \u00b7 todo, con b\u00fasquedas de la IA${aiTools()?'':' (solo con Claude)'}</option></select></label><label class="field" style="margin:0"><span>Notas de la pretraducci\u00f3n</span><select id="aj-notas" title="Las notas son buena parte de la salida, que cuesta varias veces m\u00e1s que la entrada">${Object.entries(NOTAS_TXT).map(([k,l])=>`<option value="${k}"${(S.ajustes.notas||'breves')===k?' selected':''}>${l}${k==='breves'?' \u00b7 6 vi\u00f1etas como mucho':k==='ninguna'?' \u00b7 m\u00e1s barato':''}</option>`).join('')}</select></label><label class="field" style="margin:0"><span>Env\u00edo</span><select id="aj-env"${aiDefer()?'':' disabled title="El proveedor de Pretraducir no admite env\u00edos diferidos desde el navegador (Claude no los acepta desde una p\u00e1gina web): se env\u00eda de forma inmediata"'}><option value="inmediato"${S.ajustes.envio!=='diferido'?' selected':''}>Inmediato</option><option value="diferido"${S.ajustes.envio==='diferido'?' selected':''}>Diferido \u00b7 \u221250 %, tarda m\u00e1s</option></select></label>${(S.ajustes.silencio||[]).length?`<p class="note" style="flex-basis:100%;margin:4px 0 0">Avisos autom\u00e1ticos que no se comprueban: ${S.ajustes.silencio.map(k=>esc(CONTROLES[k])).join(', ')}. <button class="ghost sm" data-act="silenciar" data-v="">Volver a comprobarlo todo</button></p>`:''}`;
}
/* ---------- Env\u00edo diferido (\u221250 %): UMBRA's deferred batches, through the gateway ---------- */
/* Returns null while it is queued; when it has ended, { text, stop, usage, model } or { error }. */
async function loteMirar(lote){
  if(!lote.job)return{error:'Este env\u00edo diferido se hizo con la versi\u00f3n anterior de la app y no se puede recoger aqu\u00ed: vuelve a pretraducir la tanda.'};
  const st=await sample.poll(lote.job);
  if(st.state==='running')return null;
  if(st.state!=='done')return{error:st.state==='expired'?'El lote caduc\u00f3: el proveedor no lo proces\u00f3 en 24 horas.':st.state==='cancelled'?'El env\u00edo se cancel\u00f3.':(st.message||'El proveedor no ha podido procesarlo.')};
  const r=await sample.fetch(lote.job,st,{project:(curDoc()||{}).nombre||''});
  if(r.error)return{error:r.error};
  return{text:r.text,stop:r.truncated?'max_tokens':'end_turn',usage:r.usage,model:r.model||lote.modelo};
}
let loteTimer=null;
async function lotesRevisar(manual){
  for(const t of S.tandas.filter(x=>x.lote)){
    if(S.run&&S.run.tid===t.id)continue;
    try{
      const r=await loteMirar(t.lote);
      if(!r){if(manual)flash(t.id,'Sigue en cola. La app lo comprueba cada minuto mientras est\u00e1 abierta.');await db.doc(tp(t)).update({lote:{...t.lote,visto:Date.now()}});continue}
      if(r.error){await db.doc(tp(t)).update({lote:null});flash(t.id,'El env\u00edo diferido ha fallado: '+r.error+' Puedes volver a enviarlo.');continue}
      const L=t.lote;
      await aplicarRespuesta(t,L.idxs,r.text,{srcTags:L.tags,map:L.map,arts:L.arts||null,ent:L.ent||null,soloFaltan:L.solo,truncated:r.stop==='max_tokens',usage:r.usage,mo:L.mo,q:{pedido:L.modelo,resp:r.model||L.modelo,conf:true},dur:Date.now()-L.creado,durPrim:Date.now()-L.creado,lote:true});
    }catch(e){if(manual)flash(t.id,errMsg(e))}
  }
}
function loteArrancar(){if(!loteTimer)loteTimer=setInterval(()=>{if(S.tandas.some(t=>t.lote))lotesRevisar(false)},60000)}
function resumenIA(d){
  // One short line: who translates, who learns (each a menu) and whether the document goes masked. Effort, context and
  // sending are in "Ajustes de IA".
  const mk=mkCfg(d),dif=S.ajustes.envio==='diferido'&&aiDefer();
  return[`Pretraduce ${btnModelo('pretrad')}`,`aprende ${btnModelo('pretradLearn')}`,mk.on?'<span style="color:var(--s3);font-weight:600">enmascarado</span> <span class="note" title="Tu memoria de traducci\u00f3n y tus referencias van a la IA tal cual, para que imite tu estilo (excepci\u00f3n elegida por ti)">(salvo Legacy y referencias sin enmascarar)</span>':'<span class="unmask-badge">Sin enmascarar</span>',dif?'env\u00edo diferido':''].filter(Boolean).join(' \u00b7 ');
}
const btnModelo=(id,pre='')=>`<button class="lnk mdl" data-act="pickModel" data-v="${id}" title="Elegir el modelo">${pre}${esc(nomIA(id))} \u25be</button>`;

/* ---------- Instrucciones fijas que se env\u00edan a la IA ---------- */
const INSTR=`Eres traductor de las Naciones Unidas del ingl\u00e9s (y, a veces, del franc\u00e9s) al espa\u00f1ol. Tu trabajo es darme una traducci\u00f3n inicial que parezca hecha por m\u00ed: con mi terminolog\u00eda, mis giros, mi forma de construir las frases y las normas que he ido fijando al revisar tus borradores. Despu\u00e9s yo la reviso.

JERARQU\u00cdA, cuando dos fuentes no coinciden:
1. Mi parte ya traducida y revisada de este documento: la coherencia interna manda.
2. Mis otras traducciones marcadas como \u00abmodelo de estilo\u00bb: imita su manera de traducir (construcciones, registro, giros, puntuaci\u00f3n), nunca su contenido.
3. Mis referencias adjuntas para este encargo (bitextos y textos): mandan en terminolog\u00eda, nombres oficiales y citas. Si el original cita un texto que figura en ellas, reproduce literalmente su versi\u00f3n espa\u00f1ola; si no la encuentras, dilo en las notas.
4. El manual de estilo, incluidas las normas y los t\u00e9rminos aprendidos en mis revisiones (apartados \u00abNormas aprendidas\u00bb y \u00abT\u00e9rminos aprendidos\u00bb, al final). Las \u00abpreferencias posibles\u00bb son orientativas.
5. Las coincidencias de Legacy, mi memoria de traducci\u00f3n. Si hay varias soluciones, la m\u00e1s frecuente y la que coincida con el manual.
6. La terminolog\u00eda oficial de las Naciones Unidas que conozcas. Si no puedes confirmar un nombre, \u00fasalo y m\u00e1rcalo como dudoso en las notas.
De los modelos y de Legacy copias la manera, nunca el contenido: no reutilices frases enteras que no correspondan al original.

ANTES DE TRADUCIR: lee todos los segmentos para entender qui\u00e9n habla, de qu\u00e9 y con qu\u00e9 tono. Localiza nombres propios, organismos, iniciativas, documentos, t\u00edtulos y t\u00e9rminos t\u00e9cnicos y comprueba c\u00f3mo los he traducido en mi parte revisada, en el manual y en las coincidencias de Legacy.

PRIORIDADES:
1. Fidelidad: todo lo que dice el original y nada m\u00e1s (cifras, fechas, nombres, tiempos verbales, negaciones y modalidad: shall, should, may). No suavices ni refuerces. No omitas, no fusiones ni dividas segmentos.
2. Espa\u00f1ol natural en registro de las Naciones Unidas, con las normas del manual.
3. Mis giros: los de formato, t\u00e9rminos y f\u00f3rmulas son obligatorios; los conectores son preferencias.

REVISI\u00d3N PROPIA antes de entregar:
- Ning\u00fan segmento omitido, fusionado ni partido.
- Cifras, fechas, signaturas y nombres, id\u00e9nticos al original.
- Ning\u00fan calco N1 (\u00abapoyar\u2026 en la respuesta / en la lucha / en la aplicaci\u00f3n\u2026\u00bb).
- Nombres oficiales seg\u00fan el manual o Legacy.
- Ninguna palabra llamativa repetida en segmentos seguidos.
- Sustantivos abstractos encadenados convertidos en verbos donde se pueda.
- T\u00e9rminos coherentes en todo el texto y con mi parte traducida.
- Evita los gerundios de consecuencia: no \u00abgarantizando as\u00ed\u00bb, sino \u00abpara garantizar as\u00ed\u00bb, \u00abcon lo cual se garantiza\u00bb o una f\u00f3rmula similar. Esta indicaci\u00f3n prevalece sobre lo que diga el manual del gerundio.
- Cuando antepongas una subordinada, sep\u00e1rala de la oraci\u00f3n principal con coma: \u00abPara conseguir este objetivo, hay que\u2026\u00bb.`;

/* \u00abNotas de la pretraducci\u00f3n\u00bb: breves (por defecto), completas o ninguna. La salida cuesta varias veces m\u00e1s que la entrada. */
const NOTAS_TXT={breves:'Breves (por defecto)',completas:'Completas',ninguna:'Ninguna'};
function formato(){
  const n=S.ajustes.notas||'breves';
  const cab=`# FORMATO DE LA RESPUESTA (obligatorio)
Una l\u00ednea por segmento, en el mismo orden, con su marcador exacto y la traducci\u00f3n a continuaci\u00f3n, sin el original:
<<<72>>> Traducci\u00f3n del segmento 72
<<<73>>> Traducci\u00f3n del segmento 73
Sin l\u00edneas en blanco entre segmentos, sin tabuladores y sin comentarios. Cada segmento, en una sola l\u00ednea.
Despu\u00e9s del \u00faltimo segmento, una l\u00ednea que diga exactamente === NOTAS ===`;
  if(n==='ninguna')return cab+' y, debajo, solo la palabra \u00abNinguno\u00bb. Sin pre\u00e1mbulo.';
  if(n==='completas')return cab+` y, debajo, en vi\u00f1etas breves:
1. Segmentos dudosos (n\u00famero y motivo: ambig\u00fcedad o error del original).
2. Nombres o t\u00e9rminos que no hayas podido confirmar, con la alternativa.
3. Decisiones que se aparten de mi parte revisada o del manual, con el motivo.
4. Normas candidatas, si las hay.
Escribe \u00abNinguno\u00bb en el apartado que no tenga nada. Sin pre\u00e1mbulo.`;
  return cab+` y, debajo, como mucho 6 vi\u00f1etas de 20 palabras como m\u00e1ximo, solo con lo que pueda cambiar la traducci\u00f3n: segmentos dudosos (n\u00famero y motivo), nombres o t\u00e9rminos que no hayas podido confirmar (con la alternativa) y decisiones que se aparten de mi parte revisada o del manual. Si no hay nada, escribe \u00abNinguno\u00bb. Sin pre\u00e1mbulo.`;
}

/* ---------- Legacy: carga, \u00edndice y b\u00fasquedas ---------- */
function buildLegacy(t,origen){
  const en=[],es=[];
  for(const line of t.split('\n')){const i=line.indexOf('\t');if(i<1)continue;const a=line.slice(0,i).trim(),b=line.slice(i+1).split('\t')[0].replace(/\r$/,'').trim();if(a&&b){en.push(a);es.push(b)}}
  S.legacy=mkTM(en,es);
  S.legacyMsg=`Legacy: ${fN(en.length)} segmentos${origen?' ('+origen+')':''}`;
  render();
  setTimeout(()=>construirLexico(S.legacy),50);
}
/* L\u00e9xico de Legacy para el enmascaramiento: las palabras que all\u00ed aparecen en min\u00fascula (una palabra con may\u00fascula
   que nunca va en min\u00fascula es casi seguro un nombre propio) y cu\u00e1ntas veces aparece una frase. Por trozos, sin bloquear. */
async function construirLexico(L){
  if(!L||!Masker||S.lexico)return;
  const lex={en:new Set(),es:new Set()},re=/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{M}\u2019'\-]{2,}/gu,paso=4000;
  for(let i=0;i<L.en.length;i+=paso){
    for(let k=i;k<Math.min(L.en.length,i+paso);k++){for(const m of L.en[k].matchAll(re))lex.en.add(m[0].replace(/[\u2019']s$/,''));for(const m of String(L.es[k]||'').matchAll(re))lex.es.add(m[0].replace(/[\u2019']s$/,''))}
    await new Promise(r=>setTimeout(r,0));
  }
  const cache=new Map();
  lex.frecuente=f=>{const k=String(f).toLowerCase();if(cache.has(k))return cache.get(k);const n=buscarIdx(f,3,'en',L).length;cache.set(k,n);return n};
  S.lexico=lex;
  // la detecci\u00f3n cambia: se rehace el enmascarador de la pantalla abierta
  if(S.mkRev||S.mkPrev){try{const M=await getMasker(true);if(S.mkRev)S.mkRevM=M;if(S.mkPrev){S.mkPrevM=M;S.mkPrev={doc:S.docId,list:M.list()}}}catch{}render()}
}
async function loadLegacy(){
  try{const t=await loadLegacyText();if(t){setTimeout(()=>buildLegacy(t,'guardado en este navegador'),30);return}}catch{}
  S.legacyMsg='Legacy no est\u00e1 cargado: c\u00e1rgalo desde la pesta\u00f1a Legacy';render();
}
function mkTM(en,es){const enN=en.map(norm),idx=new Map();enN.forEach((s,i)=>{for(const w of new Set(s.match(/[a-z0-9]{4,}/g)||[])){let a=idx.get(w);if(!a)idx.set(w,a=[]);a.push(i)}});return{en,es,enN,esN:null,idx,n:en.length}}
function buscarIdx(q,max,lado,L=S.legacy){
  if(!L)return[];
  const nq=norm(q).trim();if(nq.length<2)return[];
  const arr=lado==='es'?(L.esN||(L.esN=L.es.map(norm))):L.enN;
  let cand=null;
  if(lado!=='es'){const ws=[...new Set(nq.match(/[a-z0-9]{4,}/g)||[])];if(ws.length){ws.sort((a,b)=>(L.idx.get(a)?.length||0)-(L.idx.get(b)?.length||0));cand=L.idx.get(ws[0])||[]}}
  const res=[];
  if(cand){for(const i of cand){if(arr[i].includes(nq))res.push(i);if(res.length>500)break}}
  else{for(let i=0;i<arr.length;i++){if(arr[i].includes(nq))res.push(i);if(res.length>500)break}}
  res.sort((a,b)=>L.en[a].length-L.en[b].length);
  return res.slice(0,max);
}
function similares(seg,max,L=S.legacy){return similaresSc(seg,max,L).map(x=>x[0])}
function similaresSc(seg,max,L=S.legacy){
  if(!L)return[];
  const ws=[...new Set(norm(seg).match(/[a-z0-9]{4,}/g)||[])];if(ws.length<3)return[];
  const lim=Math.max(3,L.n*0.06),sc=new Map();let tot=0;
  for(const w of ws){const p=L.idx.get(w);if(!p||p.length>lim)continue;const idf=Math.log(L.n/p.length);tot+=idf;for(const i of p)sc.set(i,(sc.get(i)||0)+idf)}
  if(!tot)return[];
  return[...sc].filter(([i,v])=>v/tot>=0.5).sort((a,b)=>b[1]-a[1]).slice(0,max).map(([i,v])=>[i,v/tot]);
}
function terminos(t){
  const s=new Set();
  const re=/\b[A-Z][A-Za-z\u2019'-]+(?:\s+(?:(?:of|the|for|and|on|to|in|against|with)\s+)*[A-Z][A-Za-z\u2019'-]+)+/g;
  for(const m of t.matchAll(re)){const x=m[0].replace(/^(The|A|An|This|These|Its|In|At|On|For|To|Upon|When|After|Each|Any|Since|While|Given|Such|Following)\s+/,'');if(x.includes(' '))s.add(x)}
  for(const m of t.matchAll(/\b[A-Z][A-Z0-9]{1,}(?:\/[A-Z0-9.]+)*/g))s.add(m[0]);
  return[...s];
}
const memorias=()=>refsActivas().filter(r=>r.uso==='memoria'&&r.tipo==='bitexto').map(r=>({nom:r.nombre,tm:refData(r).tm})).filter(x=>x.tm);
const memTMs=()=>[...memorias(),...(S.legacy?[{nom:'Legacy',tm:S.legacy}]:[])];
function refsLegacy(srcs,op={}){
  const TMs=memTMs();if(!TMs.length)return'(Legacy no est\u00e1 disponible en esta sesi\u00f3n.)';
  const out=[],seen=new Set();let size=0;const eco=ECO(),MAX=eco?10000:TMs.length>1?55000:40000,PT=eco?2:3;
  const add=x=>{const b=bytes(x);if(size+b>MAX)return false;out.push(x);size+=b;return true};
  // Sin repeticiones: una traducci\u00f3n casi igual a otra ya incluida no aporta nada.
  const vistos=[],palabras=x=>new Set(norm(x).match(/[a-z0-9]{3,}/g)||[]);
  const repetida=es=>{const w=palabras(es);if(!w.size)return false;for(const v of vistos){let c=0;for(const x of w)if(v.has(x))c++;if(c/Math.max(w.size,v.size)>=0.85)return true}vistos.push(w);return false};
  const k=(m,i)=>m.nom+':'+i,lab=m=>m.nom==='Legacy'?'':' \u00b7 '+m.nom;
  for(const i of op.ya||[])seen.add('Legacy:'+i);
  let lleno=false;
  for(const term of terminos(srcs.join('\n')).slice(0,30)){
    if(op.evitar&&op.evitar.includes(norm(term)))continue;
    const hits=[];for(const m of TMs){for(const i of buscarIdx(term,PT,'en',m.tm)){if(hits.length>=PT)break;if(!seen.has(k(m,i))){seen.add(k(m,i));if(!repetida(m.tm.es[i]))hits.push([m,i])}}}
    if(!hits.length)continue;
    if(!add(`[t\u00e9rmino] ${term}\n`+hits.map(([m,i])=>`  EN${lab(m)}: ${cut(m.tm.en[i],240)}\n  ES: ${cut(m.tm.es[i],240)}`).join('\n'))){lleno=true;break}
  }
  if(!lleno)for(const x of srcs){for(const m of TMs){for(const i of similares(x,2,m.tm)){if(seen.has(k(m,i)))continue;seen.add(k(m,i));if(repetida(m.tm.es[i]))continue;if(!add(`[segmento parecido${lab(m)}]\n  EN: ${cut(m.tm.en[i],600)}\n  ES: ${cut(m.tm.es[i],600)}`)){lleno=true;break}}if(lleno)break}if(lleno)break}
  return out.join('\n')||'(Sin coincidencias.)';
}
/* Legacy as a style model (the owner's choice, 2026-12-12): where a Legacy segment is very like one of this batch, the
   lines around it (Legacy keeps the order of its documents), so that the AI sees how the translator writes a whole
   passage, not one sentence. The best non-overlapping passages, within a fixed budget. -> { txt, n, ya: Set of indices } */
function pasajesLegacy(srcs){
  const L=S.legacy,ya=new Set();if(!L||L.n<5)return{txt:'',n:0,ya};
  const eco=ECO(),MAX=eco?6000:15000,NP=eco?2:4,V=2,cand=[];
  // Very like: a sentence of some length (5 words or more) and most of its rarer words in that Legacy segment.
  for(const x of srcs){if((norm(x).match(/[a-z0-9]{4,}/g)||[]).length<5)continue;for(const[i,r]of similaresSc(x,3,L))if(r>=0.7)cand.push([i,r])}
  cand.sort((a,b)=>b[1]-a[1]);
  const out=[];let b=0;
  for(const[i]of cand){
    if(out.length>=NP)break;
    if(ya.has(i))continue;
    // The lines around it not already in another passage.
    let a=i,z=i;while(a>0&&i-a<V&&!ya.has(a-1))a--;while(z<L.n-1&&z-i<V&&!ya.has(z+1))z++;
    const l=`### Pasaje ${out.length+1}\n`+Array.from({length:z-a+1},(_,j)=>a+j).map(k=>`${k===i?'\u00bb ':''}EN: ${cut(L.en[k],500)}\n${k===i?'\u00bb ':''}ES: ${cut(L.es[k],500)}`).join('\n');
    if(b+l.length>MAX)continue;
    out.push(l);b+=l.length+2;for(let k=a;k<=z;k++)ya.add(k);
  }
  return{txt:out.join('\n\n'),n:out.length,ya};
}
const toolLegacy=(M=mkIdent)=>({
  name:'buscar_legacy',
  description:'Busca en mis memorias de traducci\u00f3n (Legacy y las memorias adicionales, ingl\u00e9s\u2192espa\u00f1ol) cada consulta como frase exacta, sin distinguir may\u00fasculas ni tildes. Devuelve hasta 4 pares {en, es} por consulta, los m\u00e1s cortos primero. Pasa todas las consultas en una sola llamada.',
  inputSchema:{type:'object',properties:{consultas:{type:'array',items:{type:'string'},description:'T\u00e9rminos o frases que buscar (m\u00e1ximo 12)'},idioma:{type:'string',enum:['en','es'],description:'Lado en el que buscar; por defecto, en'}},required:['consultas']},
  execute:inp=>{
    const qs=(Array.isArray(inp.consultas)?inp.consultas:[inp.consultas]).map(String).slice(0,12);
    const lado=inp.idioma==='es'?'es':'en',r={},TMs=memTMs();
    if(!TMs.length)throw new Error('Legacy no est\u00e1 cargado');
    for(const q of qs){const o=[];for(const m of TMs){const qq=Masker.sinEtiquetas(q).trim();if(qq.length>1)for(const i of buscarIdx(qq,4,lado,m.tm)){if(o.length>=5)break;o.push({en:cut(m.tm.en[i],200),es:cut(m.tm.es[i],200)})}}r[q]=o}
    if(S.run){S.run.msg='Consultando Legacy: '+qs.slice(0,3).join(', ')+'\u2026';updRun()}
    return r;
  }
});

/* ---------- Referencias adjuntas ---------- */
const refsActivas=()=>S.refs.filter(r=>r.activo!==false&&(r.ambito==='global'||r.ambito===S.docId));
const tipoRef=r=>r.tipo==='bitexto'?'Bitexto':'Texto en '+({es:'espa\u00f1ol',en:'ingl\u00e9s'}[r.idioma]||'otro idioma');
function refData(r){
  const k=r.id+':'+(r.fecha||0);let c=S.refCache.get(r.id);
  if(c&&c.k===k)return c;
  const txt=String(r.contenido||'').replace(/\r/g,'');
  if(r.tipo==='bitexto'){const p=parseModelo(txt);c={k,tm:mkTM(p.map(x=>x[0]),p.map(x=>x[1])),bytes:bytes(txt),n:p.length}}
  else{const lines=txt.split('\n').map(s=>s.trim()).filter(Boolean);c={k,lines,linesN:lines.map(norm),bytes:bytes(txt),n:lines.length}}
  S.refCache.set(r.id,c);return c;
}
function detectar(txt,sel){
  if(sel&&sel!=='auto')return sel;
  const ls=String(txt||'').split('\n').filter(l=>l.trim());if(!ls.length)return'';
  if(ls.filter(l=>l.includes('\t')).length/ls.length>0.6)return'bitexto';
  const t=' '+norm(ls.slice(0,200).join(' '))+' ';
  const es=(t.match(/ (de la|que|los|las|del|para|una) /g)||[]).length,en=(t.match(/ (the|of|and|that|to|for|with) /g)||[]).length;
  return es>=en?'es':'en';
}
function buscarRefs(q,max,lado){
  const out=[],nq=norm(q).trim();if(nq.length<2)return out;
  for(const r of refsActivas()){
    const c=refData(r);
    if(c.tm){for(const i of buscarIdx(q,max,lado,c.tm))out.push({ref:r.nombre,en:c.tm.en[i],es:c.tm.es[i]})}
    else{let k=0;for(let i=0;i<c.lines.length&&k<max;i++)if(c.linesN[i].includes(nq)){out.push({ref:r.nombre,texto:c.lines[i]});k++}}
  }
  return out;
}
function estiloPrompt(srcs){
  const A=refsActivas().filter(r=>r.uso==='estilo');if(!A.length)return'';
  const MAX=ECO()?20000:60000,out=[];let size=0;
  const add=x=>{const b=bytes(x);if(size+b>MAX)return false;out.push(x);size+=b;return true};
  A.forEach((r,k)=>{
    const c=refData(r),cab=`### ${r.nombre}${r.nota?' \u2014 '+r.nota:''}`,share=Math.max(6000,(MAX-size)/(A.length-k))-200;
    if(c.tm){
      if(add(cab+'\n'+c.tm.en.map((e,i)=>`EN: ${e}\nES: ${c.tm.es[i]}`).join('\n')))return;
      const seen=new Set(),sel=[];
      for(const x of srcs)for(const i of similares(x,2,c.tm))if(!seen.has(i)){seen.add(i);sel.push(i)}
      for(let i=0;i<c.tm.n&&sel.length<600;i++)if(!seen.has(i)){seen.add(i);sel.push(i)}
      let body=cab+` \u2014 selecci\u00f3n de sus ${fN(c.n)} segmentos (primero los m\u00e1s parecidos a esta tanda)\n`,b=bytes(body);
      for(const i of sel){const l=`EN: ${cut(c.tm.en[i],600)}\nES: ${cut(c.tm.es[i],600)}\n`,x=bytes(l);if(b+x>share)break;body+=l;b+=x}
      add(body);
    }else{
      if(add(cab+' (texto m\u00edo)\n'+c.lines.join('\n')))return;
      let body=cab+' (fragmento de un texto m\u00edo)\n',b=bytes(body);
      for(const l of c.lines){const x=bytes(l)+1;if(b+x>share)break;body+=l+'\n';b+=x}
      add(body);
    }
  });
  return out.join('\n\n');
}
function refsPrompt(srcs){
  const A=refsActivas().filter(r=>r.uso!=='estilo'&&r.uso!=='memoria');if(!A.length)return'';
  const MAX=ECO()?30000:80000,out=[];let size=0;
  const add=s=>{const b=bytes(s);if(size+b>MAX)return false;out.push(s);size+=b;return true};
  const all=srcs.join('\n'),qs=[...terminos(all).slice(0,30),...[...all.matchAll(/[\u201c"\u2018]([^\u201d"\u2019]{12,200})[\u201d"\u2019]/g)].map(m=>m[1])];
  for(const r of A){
    const c=refData(r),cab=`### ${r.nombre} (${tipoRef(r)})${r.nota?' \u2014 para qu\u00e9 sirve: '+r.nota:''}`;
    if(c.tm){
      if(c.bytes<=15000&&add(cab+' \u2014 completo\n'+c.tm.en.map((e,i)=>`EN: ${e}\nES: ${c.tm.es[i]}`).join('\n')))continue;
      const seen=new Set(),hits=[];
      for(const q of qs)for(const i of buscarIdx(q,2,'en',c.tm))if(!seen.has(i)){seen.add(i);hits.push(i)}
      for(const s of srcs)for(const i of similares(s,2,c.tm))if(!seen.has(i)){seen.add(i);hits.push(i)}
      if(!add(cab+` \u2014 ${hits.length} coincidencias entre sus ${fN(c.n)} segmentos\n`+(hits.map(i=>`EN: ${cut(c.tm.en[i],600)}\nES: ${cut(c.tm.es[i],600)}`).join('\n')||'(Sin coincidencias directas con esta tanda: cons\u00faltalo con buscar_referencias si hace falta.)')))add(cab+'\n(Demasiadas coincidencias para incluirlas aqu\u00ed: cons\u00faltalo con buscar_referencias.)');
    }else{
      if(add(cab+' \u2014 texto completo\n'+c.lines.join('\n')))continue;
      const hit=[];const nqs=qs.map(norm);
      c.linesN.forEach((l,i)=>{if(hit.length<25&&nqs.some(q=>l.includes(q)))hit.push(c.lines[i])});
      add(cab+`\n(Texto largo de ${fN(c.n)} l\u00edneas: b\u00fascalo con buscar_referencias.)`+(hit.length?'\nL\u00edneas que coinciden con t\u00e9rminos de esta tanda:\n'+hit.map(l=>cut(l,600)).join('\n'):''));
    }
  }
  return out.join('\n\n');
}
const toolRefs=(M=mkIdent)=>({
  name:'buscar_referencias',
  description:'Busca en las referencias que he adjuntado para este encargo (bitextos y textos oficiales) y, si est\u00e1 enlazado, en mis bitextos de DeepL Assistant. Cada consulta es una frase exacta, sin distinguir may\u00fasculas ni tildes. Devuelve hasta 6 resultados por consulta: pares {ref, en, es} o l\u00edneas {ref, texto}. \u00dasala para nombres oficiales, t\u00e9rminos y citas literales. Pasa todas las consultas en una sola llamada.',
  inputSchema:{type:'object',properties:{consultas:{type:'array',items:{type:'string'},description:'T\u00e9rminos, nombres o fragmentos de cita (m\u00e1ximo 10)'},idioma:{type:'string',enum:['en','es'],description:'En los bitextos, lado en el que buscar; por defecto, en. Los textos se buscan siempre.'}},required:['consultas']},
  execute:async inp=>{
    const qs=(Array.isArray(inp.consultas)?inp.consultas:[inp.consultas]).map(String).slice(0,10),lado=inp.idioma==='es'?'es':'en',r={};
    for(const q of qs){const qq=Masker.sinEtiquetas(q).trim();r[q]=qq.length>1?buscarRefs(qq,4,lado).slice(0,6).map(x=>x.texto?{ref:x.ref,texto:cut(x.texto,400)}:{ref:x.ref,en:cut(x.en,220),es:cut(x.es,220)}):[]}
    if(S.run){S.run.msg='Consultando tus referencias: '+qs.slice(0,3).join(', ')+'\u2026';updRun()}
    // 7.29.0: also DeepL Assistant's bitexts, live (English side only).
    if(lado==='en'&&daPuede('lookup'))try{const d=await daPedir({type:'lookup',token:S.ajustes.daToken,queries:qs.map(q=>Masker.sinEtiquetas(q).trim())},15000);
      if(d.ok)for(const x of d.results||[]){const q=qs.find(y=>Masker.sinEtiquetas(y).trim()===x.q);if(q)r[q]=[...r[q],...(x.hits||[]).map(h=>({ref:h.name+' (DeepL Assistant)',en:cut(h.s,220),es:cut(h.t,220)}))].slice(0,8)}}catch{}
    return r;
  }
});

/* ---------- Enmascaramiento (adaptado de UMBRA) ---------- */
let gazP=null;
const loadGaz=()=>gazP||(gazP=fetch('data/gazetteer.json').then(r=>r.ok?r.json():{entries:[]}).then(j=>j.entries||[]).catch(()=>[]));
const MK_DEF=()=>({on:false,cats:(Masker?Masker.DEFAULT_CATS:[]).slice(),terms:'OCHA = OCHA',skip:'',review:true,extra:[],over:[],auto:[]});
/* Un documento nuevo empieza con \u00abSolo nombres\u00bb y la revisi\u00f3n \u00absolo si hay algo nuevo\u00bb. */
const MK_NUEVO=()=>({...MK_DEF(),cats:['PER','ORG','ORGANO','PAIS','LUGAR','NP'],preset:'nombres',revisar:'nuevo',npSet:true});
const mkCfg=d=>{const c=Object.assign(MK_DEF(),(d&&d.mask)||{});if(!c.npSet&&Array.isArray(c.cats)&&!c.cats.includes('NP'))c.cats=[...c.cats,'NP'];return c};
function parseTerms(t){return String(t||'').split('\n').map(l=>l.trim()).filter(Boolean).map(l=>{const i=l.indexOf('=');return i<0?{en:l.trim(),es:l.trim()}:{en:l.slice(0,i).trim(),es:l.slice(i+1).trim()}}).filter(x=>x.en)}
/* Las etiquetas que marcas en DeepL Assistant (petici\u00f3n \u00abtags\u00bb, 7.23.0 o posterior). Es la lista viva: se pide antes de
   cada tanda y, si borras una entrada all\u00ed, deja de llegar. Cada \u00abterm\u00bb se enmascara siempre (como palabra entera, sin
   distinguir may\u00fasculas y con cualquier ap\u00f3strofo); su \u00abes\u00bb, si la trae, manda al reponerla; si no, queda por decidir. */
const apN=x=>String(x||'').replace(/\u2019/g,"'").trim().toLowerCase();
const daDeForma=f=>{const k=apN(f);return k?(S.daTags||[]).find(x=>apN(x.term)===k)||null:null};
const daDe=e=>{for(const f of (e.todas||e.forms||[]))if(daDeForma(f))return daDeForma(f);return null};
function daTermsMk(c){
  const ya=new Set([...parseTerms(c.terms),...(c.extra||[])].flatMap(t=>[t.en,...(t.alt||[])]).map(apN));
  return(S.daTags||[]).filter(x=>!ya.has(apN(x.term))).map(x=>({en:x.term,es:x.es,cat:'X',nocase:true}));
}
function daOverMk(){
  const o={};for(const x of S.daTags||[])if(x.es){const k=x.term.toLowerCase();for(const v of new Set([k,k.replace(/\u2019/g,"'"),k.replace(/'/g,'\u2019')]))o[v]=x.es}
  return o;
}
function daEtiquetas(){if(!S.daTagsP)S.daTagsP=daEtiquetas0().finally(()=>{S.daTagsP=null});return S.daTagsP}
async function daEtiquetas0(){
  const tok=S.ajustes.daToken;if(!tok)return;
  if(!S.da||S.da.estado!=='ok')await daComprobar().catch(()=>{});
  if(!daPuede('tags')){if(S.da&&S.da.estado==='ok')S.daTags=null;return}
  const r=await daPedir({type:'tags',token:tok},5000);
  if(r.ok){S.daTags=(Array.isArray(r.tags)?r.tags:[]).filter(x=>x&&String(x.term||'').trim()).map(x=>({term:String(x.term).trim(),es:String(x.es||'').trim(),marked:!!x.marked}));S.daTagsErr=''}
  else S.daTagsErr=r.reason==='perm'?'Para usar las etiquetas que marcas en DeepL Assistant, activa en sus Ajustes la casilla \u00abUn glosario propio de la app\u00bb.':'No he podido leer tus etiquetas de DeepL Assistant: '+(DA_ERR[r.reason]||(()=>'no ha respondido.'))()+(S.daTags&&S.daTags.length?' Uso las que le\u00ed la \u00faltima vez.':'');
}
async function getMasker(force,cfg){
  const d=curDoc(),c=cfg||mkCfg(d);
  if((!c.on&&!force)||!Masker)return null;
  const gaz=await loadGaz();
  const srcs=S.tandas.flatMap(t=>t.origen);
  const M=Masker.create({gazetteer:gaz,cats:c.cats,terms:[...parseTerms(c.terms),...(c.extra||[]),...daTermsMk(c)],override:{...glosOver(),...mapaDe(c.auto),...(Array.isArray(c.over)?Object.fromEntries(c.over.map(x=>[x.f,x.v])):(c.over||{})),...daOverMk()},gram:Object.fromEntries((Array.isArray(c.gram)?c.gram:[]).map(x=>[x.f,x.v])),gramGlos:glosGram(),cortos:Array.isArray(c.cortos)?c.cortos:[],lexicon:S.lexico||null,conocidos:[...Object.keys(S.glosEtq||{}),...(S.nombresDA||[])],skip:String(c.skip||'').split('\n').filter(x=>!daDeForma(x)),srcLang:Masker.guessLang(srcs.slice(0,200).join(' '))});
  const items=[];
  for(const t of S.tandas){for(const o of t.origen)items.push({text:o,lang:'en'});const es=t.revisada||t.borrador;if(es)for(const x of es)items.push({text:x||'',lang:'es',rev:!!t.revisada});if(Array.isArray(t.existente)&&!t.revisada)for(const x of t.existente)items.push({text:x||'',lang:'es'})}
  M.prepare(items);
  return M;
}
const mkIdent={mask:x=>x,guard:x=>x,unmask:x=>x,tags:()=>[],legend:()=>''};
function unmaskRes(res,M){
  if(!M||!res||typeof res!=='object')return res;
  const u=x=>typeof x==='string'?M.unmask(x,'es'):x;
  const out={...res,resumen:u(res.resumen)};
  if(Array.isArray(res.propuestas))out.propuestas=res.propuestas.map(p=>p&&typeof p==='object'?{...p,titulo:u(p.titulo),calco:u(p.calco),correccion:u(p.correccion),ejemplo:u(p.ejemplo),resolucion:u(p.resolucion),excepciones:u(p.excepciones),nota:u(p.nota),es:u(p.es),en:typeof p.en==='string'?M.unmask(p.en,'en'):p.en}:p);
  if(Array.isArray(res.contradicciones))out.contradicciones=res.contradicciones.map(c=>c&&typeof c==='object'?{entrada:u(c.entrada),titulo:u(c.titulo),id:c.id,motivo:u(c.motivo)}:c);
  return out;
}
const MK_REGLAS=`# ENMASCARAMIENTO
Algunos datos se han sustituido por etiquetas entre llaves, como {PAIS1} o {PER2}, en el original y en mi parte revisada de este documento (no en el manual, Legacy ni las referencias, que van sin enmascarar). Reglas:
- Copia cada etiqueta tal cual: no la traduzcas, no la cambies, no quites ni a\u00f1adas ninguna. Cada segmento traducido debe llevar exactamente las mismas etiquetas que su original. La \u00fanica excepci\u00f3n son los gentilicios ({PAIS1g}), a los que a\u00f1ades la concordancia ({PAIS1g:fp}).
- No comentes las etiquetas en las notas salvo que te falte un dato para concordar.
- La aplicaci\u00f3n cambiar\u00e1 despu\u00e9s cada etiqueta por su forma espa\u00f1ola. Escribe a su alrededor lo que pida el espa\u00f1ol (art\u00edculos, preposiciones, concordancia). No intentes adivinar qu\u00e9 hay detr\u00e1s.
- La \u00abLeyenda de las etiquetas\u00bb de cada env\u00edo dice c\u00f3mo va cada una en espa\u00f1ol:
  \u00b7 \u00ab{ORG1}: organismo; las, f. pl.\u00bb: lleva el art\u00edculo \u00ablas\u00bb y concuerda en femenino plural. Escribe t\u00fa el art\u00edculo delante (\u00abde las {ORG1}\u00bb; con \u00abel\u00bb: \u00abdel {ORG1}\u00bb, \u00abal {ORG1}\u00bb).
  \u00b7 \u00absin art., m. sg.\u00bb: va sin art\u00edculo y concuerda en masculino singular.
  \u00b7 \u00abart. ?\u00bb: no hay datos; si en espa\u00f1ol lleva art\u00edculo, escr\u00edbelo t\u00fa delante, y el g\u00e9nero y el n\u00famero, seg\u00fan el contexto.
  \u00b7 \u00ab(s)\u00bb: con \u00abs\u00bb final ({ORG1s}) es su sigla.
  \u00b7 Cifras y fechas: la aplicaci\u00f3n las escribe en espa\u00f1ol (las cifras, con su palabra de magnitud: \u00abmillones\u00bb). Signaturas, s\u00edmbolos y direcciones se dejan igual.
  \u00b7 {PER1a}: solo el apellido de esa persona. C\u00f3piala tal cual.
  \u00b7 {PAIS1g}: el gentilicio de ese pa\u00eds. Escr\u00edbela con la concordancia que pida la frase: {PAIS1g:ms}, {PAIS1g:fs}, {PAIS1g:mp} o {PAIS1g:fp} (\u00ablas autoridades {PAIS1g:fp}\u00bb). La aplicaci\u00f3n pondr\u00e1 la palabra.`;
const MK_LEYENDA=leg=>`## Leyenda de las etiquetas de los segmentos que traduces\n\n${leg||'(Ninguna etiqueta en estos segmentos.)'}`;
const MK_INSTR=leg=>MK_REGLAS+'\n\n'+MK_LEYENDA(leg);

/* ---------- Manual ---------- */
function codigoSig(){
  let m=4;const base=S.manualBase??S.manualFile;
  for(const x of base.matchAll(/\bN(\d+)\b/g))m=Math.max(m,+x[1]);
  for(const r of S.reglas)if(r.codigo){const k=+String(r.codigo).replace(/\D/g,'');if(k)m=Math.max(m,k)}
  return'N'+(m+1);
}
function origenTxt(r){const o=r.origen||{};const sg=(r.segmentos||[]).length?' \u00b7 seg. '+r.segmentos.join(', '):'';return`${o.doc||''}${o.tanda?' \u00b7 '+o.tanda:''}${sg}`}
function celdaCoincide(cell,srcN){
  return String(cell).split(/\s[\/\u00b7]\s|;/).some(a=>{
    a=a.replace(/\(.*?\)/g,'').replace(/[\u00ab\u00bb\u201c\u201d"]/g,'').trim().toLowerCase();if(a.length<2)return false;
    try{return new RegExp('(?<![a-z])'+a.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,m=>m==='*'?'[a-z-]*':'\\'+m)).join('[\\s-]+'),'i').test(srcN)}catch{return true}
  });
}
/* ---------- Manual por partes (fase 4) ----------
   prosa: lo que no cambia de una tanda a otra (va al principio del env\u00edo, id\u00e9ntico, y se aprovecha la cach\u00e9).
   tablas: solo las filas que vienen al caso, agrupadas bajo su secci\u00f3n.
   ctx: {en: original normalizado, es: borrador y revisi\u00f3n normalizados (al aprender), doc: todo el original del documento}. */
const GENEROS={
  acta:/\((?:spoke|speaking) in\b|\bThe (?:President|Chair|Acting President)(?: \([^)]*\))?:|\b(?:give|gave) the floor\b|\bthe meeting (?:rose|was called to order|is adjourned)/i,
  presupuesto:/\bbudget|\bappropriation|\bresource requirements?\b|\bposts?\b.*\b(?:P-\d|D-\d|General Service)|\bprogramme of work\b|\bproposed programme\b/i,
  ppb:/\bproposed programme budget\b|\bperformance measures?\b|\bplanned results?\b|\bdeliverables?\b/i,
  financiero:/\bIPSAS\b|\bfinancial statements?\b|\bBoard of Auditors\b|\bsurplus\b|\bdeficit\b/i,
  consejo:/\bSecurity Council\b|\bsanctions?\b/i,
  ejecucion:/\bperformance report\b/i,
  resolucion:/\bresolution \d+/i,
};
const NOTA_GEN=[[/actas? resumidas?|actas? literal|\bactas?\b/i,'acta'],[/presupuesto por programas/i,'ppb'],[/presupuest/i,'presupuesto'],[/ipsas|estados financieros/i,'financiero'],[/consejo de seguridad/i,'consejo'],[/informes? de ejecuci/i,'ejecucion'],[/t[i\u00ed]tulos de resoluciones/i,'resolucion']];
const SUB_GEN=[[/f[o\u00f3]rmulas de acta|^actas?$/i,'acta']];
function generosDe(txt){const s=new Set();for(const k in GENEROS)if(GENEROS[k].test(txt))s.add(k);if(s.has('ppb'))s.add('presupuesto');if(s.has('ejecucion'))s.add('presupuesto');return s}
/* Una pista inglesa entre par\u00e9ntesis en una celda espa\u00f1ola: \u00abla seguridad y la protecci\u00f3n (safety and security)\u00bb. */
function pistaIngles(cell){
  const m=/\(([a-z][a-z ,'-]{2,})\)/.exec(cell);if(!m||!S.lexico)return null;
  const ws=m[1].split(/[\s,]+/).filter(Boolean);
  return ws.every(w=>S.lexico.en.has(w))&&ws.some(w=>!S.lexico.es.has(w))?m[1]:null;
}
/* Palabras inglesas que, seg\u00fan Legacy, acompa\u00f1an a una forma espa\u00f1ola: si en tu memoria \u00abgesti\u00f3n de la seguridad\u00bb va
   casi siempre con \u00absecurity management\u00bb, esa fila solo hace falta cuando la tanda dice \u00absecurity\u00bb y \u00abmanagement\u00bb.
   Sin datos suficientes (menos de 3 coincidencias), null: la fila se env\u00eda siempre. */
function disparadores(cells){
  const L=S.legacy;if(!L)return null;
  const c=disparadores.cache||(disparadores.cache=new Map()),key=cells.join('|');
  if(c.has(key)&&c.get(key).L===L)return c.get(key).w;
  const formas=[...new Set(cells.flatMap(x=>String(x||'').replace(/\(.*?\)/g,'').split(/\s[\/\u00b7]\s|;|,\s/)).map(x=>x.replace(/[\u00ab\u00bb\u201c\u201d"\u2026]/g,'').replace(/\.\.\./g,'').trim()).filter(x=>x.length>=4))];
  const hits=new Set();for(const f of formas)for(const i of buscarIdx(f,60,'es',L))hits.add(i);
  let w=null;
  if(hits.size>=3){
    const df=new Map();for(const i of hits)for(const x of new Set(L.enN[i].match(/[a-z]{4,}/g)||[]))df.set(x,(df.get(x)||0)+1);
    const cand=[...df].filter(([x,n])=>n/hits.size>=0.4&&(L.idx.get(x)||[]).length/L.n<0.03).map(([x,n])=>[x,(n/hits.size)/((L.idx.get(x)||[1]).length/L.n)]).sort((a,b)=>b[1]-a[1]).slice(0,4).map(x=>x[0]);
    if(cand.length)w=cand;
  }
  c.set(key,{L,w});return w;
}
function partirManual(t,ctx){
  const L=t.split('\n'),prosa=[],tablas=[];let sec='',sub='',tipo=null,fila=0,head=[],kept=[],quitadas=0;
  const gen=ctx&&ctx.generos||new Set(),subN=()=>sub.replace(/^#+\s*/,'');
  const cerrar=()=>{if(tipo&&tipo!=='fija'&&kept.length)tablas.push(`${sec}${sub?'\n'+sub:''}\n\n${head.join('\n')}\n${kept.join('\n')}`);tipo=null;head=[];kept=[];fila=0};
  for(const l of L){
    if(/^#{2,3} /.test(l)){cerrar();if(/^## /.test(l)){sec=l;sub=''}else sub=l;prosa.push(l);continue}
    if(l.startsWith('|')){
      if(!tipo){const h=l.split('|').map(x=>x.trim().toLowerCase());
        tipo=!ctx?'fija':/^formato$/i.test(subN())?'fija':h[1]==='ingl\u00e9s'?'en':'es';fila=0}
      fila++;
      if(tipo==='fija'){prosa.push(l);continue}
      if(fila<=2){head.push(l);
        // Las filas que no dependen del texto se quedan en la prosa (fija); las que s\u00ed, m\u00e1s abajo.
        if(fila===2){if(tipo==='es'&&!ctx.es)prosa.push(head[0],head[1]);prosa.push(tipo==='es'&&!ctx.es?'(Adem\u00e1s, m\u00e1s abajo, en \u00abEntradas del manual para este env\u00edo\u00bb, van las entradas de esta tabla que dependen del texto.)':'(Las entradas de esta tabla que vienen al caso van en \u00abEntradas del manual para este env\u00edo\u00bb, m\u00e1s abajo.)')}
        continue}
      const c=l.split('|').map(x=>x.trim());let ok;
      if(tipo==='en')ok=celdaCoincide(c[1]||'',ctx.en)||(ctx.es&&[c[2],c[3]].some(x=>x&&celdaCoincide(x,ctx.es)));
      else if(ctx.es)ok=[c[1],c[2]].some(x=>x&&celdaCoincide(x,ctx.es));
      else{
        const nota=(c[4]||'')+' '+(c[1]||''),gs=NOTA_GEN.filter(([re])=>re.test(nota)).map(x=>x[1]).concat(SUB_GEN.filter(([re])=>re.test(subN())).map(x=>x[1]));
        const pista=pistaIngles(c[1]||''),w=pista||gs.length?null:disparadores([c[1],c[2]]);
        if(!gs.length&&!pista&&!w){prosa.push(l);continue}
        ok=(!gs.length||gs.some(g=>gen.has(g)))&&(!pista||celdaCoincide(pista,ctx.en));
        // Con datos de Legacy: la fila va si la tanda trae su palabra m\u00e1s caracter\u00edstica o dos de las otras.
        if(ok&&w){const est=w.map(x=>new RegExp('(?<![a-z])'+x+'(?![a-z])').test(ctx.en));ok=est[0]||est.filter(Boolean).length>=2}
      }
      if(ok)kept.push(l);else quitadas++;
      continue;
    }
    if(tipo)cerrar();
    prosa.push(l);
  }
  cerrar();
  return{prosa:prosa.join('\n').replace(/\n{3,}/g,'\n\n'),tablas:tablas.join('\n\n'),quitadas};
}

/* El manual que se env\u00eda, por partes. ctx null: entero (modo completo y vista del manual). */
function manualPartes(ctx,M){
  const base=(S.manualBase??S.manualFile).replace(/\r/g,'').trimEnd(),P=partirManual(base,ctx);
  const act=r=>r.estado==='activa',srcN=ctx&&ctx.en||'',esN=ctx&&ctx.es||'';
  const N=S.reglas.filter(r=>act(r)&&r.tipo==='norma'),T=S.reglas.filter(r=>act(r)&&r.tipo==='termino'&&(!ctx||celdaCoincide(r.en||'',srcN)||(esN&&celdaCoincide(r.es||'',esN)))),Pr=S.reglas.filter(r=>act(r)&&r.tipo==='preferencia');
  let ns=0;for(const m of base.matchAll(/^## (\d+)\./gm))ns=Math.max(ns,+m[1]);
  let a='';
  if(N.length)a+='\n\n---\n\n## '+(++ns)+'. Normas aprendidas en mis revisiones\n\n'+N.map(r=>`### ${r.codigo?r.codigo+'. ':''}${r.titulo}\n\n${r.texto}\n\n_Origen: ${origenTxt(r)}${(r.apariciones||1)>1?' \u00b7 vista '+r.apariciones+' veces':''}_`).join('\n\n');
  if(T.length)a+='\n\n---\n\n## '+(++ns)+'. T\u00e9rminos aprendidos en mis revisiones\n\n| Ingl\u00e9s | Espa\u00f1ol | Nota |\n|---|---|---|\n'+T.map(r=>`| ${r.en||''} | ${r.es||''} | ${(r.nota||'').replace(/\n/g,' ')} |`).join('\n');
  if(Pr.length)a+='\n\n---\n\n## '+(++ns)+'. Preferencias posibles (a\u00fan no son norma: apl\u00edcalas con flexibilidad)\n\n'+Pr.map(r=>`- **${r.titulo}** (vista ${r.apariciones||1} ${(r.apariciones||1)>1?'veces':'vez'}). ${(r.texto||'').replace(/\n+/g,' ')}`).join('\n');
  if(M&&a)a=M.guard(a);
  return{prosa:P.prosa+'\n',tablas:P.tablas,aprendido:a.trim(),quitadas:P.quitadas};
}
/* Contexto para filtrar el manual: el original de lo que se env\u00eda (y, al aprender, el borrador y la revisi\u00f3n). */
const ctxManual=(en,es)=>({en:norm(en),es:es?norm(es):'',generos:generosDe((S.tandas||[]).map(t=>t.origen.join('\n')).join('\n')+'\n'+en)});

/* ---------- Control sin IA de cada pretraducci\u00f3n (fase 6) ----------
   controlar(original, traducci\u00f3n, ctx) \u2192 [{cod, msg}]. ctx: {lex: filas del manual (l\u00e9xico), prev: traducci\u00f3n del
   segmento anterior, origPrev: su original, frec: palabras frecuentes en la tanda}. Pura: las pruebas la cargan sola. */
const CONTROLES={CIF:'Cifras',SIG:'Signaturas y resoluciones',FEC:'Fechas e intervalos',N1:'Calco N1',GER:'Gerundio de consecuencia',COMA:'Coma tras subordinada antepuesta',REP:'Repeticiones',LEX:'L\u00e9xico del manual',COM:'Comillas y rayas',ACT:'F\u00f3rmulas de acta',INT:'Integridad',CIT:'Cita oficial'};
const MES_EN=['january','february','march','april','may','june','july','august','september','october','november','december'];
const MES_ES=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
/* Gerundios que suelen expresar consecuencia (\u00ab, aumentando los precios\u00bb); los de modo o simultaneidad no avisan. */
const GER_CONS=/(?:^|\s)(aument|reduc|dej|provoc|caus|gener|permit|garantiz|contribuy|cre|ocasion|llev|elev|agrav|oblig|imped|facilit|asegur|convirt|situ|alcanz|pon|dand|haci|increment|disminuy|mejor|empeor|favorec|propici)(?:ando|iendo|yendo)/i;
const NUM_ES=['cero','una?|uno|primer[oa]?','dos|segund[oa]','tres|tercer[oa]?','cuatro|cuart[oa]','cinco|quint[oa]','seis|sext[oa]','siete|s\u00e9ptim[oa]|septim[oa]','ocho|octav[oa]','nueve|noven[oa]','diez|d\u00e9cim[oa]|decim[oa]','once','doce','trece','catorce','quince','diecis\u00e9is|dieciseis','diecisiete','dieciocho','diecinueve','veinte'];
const IDIOMA={english:'ingl\u00e9s',french:'franc\u00e9s',spanish:'espa\u00f1ol',arabic:'\u00e1rabe',chinese:'chino',russian:'ruso'};
const sinTildes=s=>String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
/* Cifras del original (ingl\u00e9s) como n\u00fameros: \u00ab47,000\u00bb 47000; \u00ab2.5\u00bb 2.5; los a\u00f1os y las signaturas, aparte. */
function cifrasEn(o){
  const s=o.replace(/\b[A-Z]{1,4}(?:\/[A-Z0-9.\-]+)+/g,' ').replace(/\b\d+\/\d+(?:\/\d+)*\b/g,' ').replace(/\b(?:resolution|decision)s?\s+\d+\s*\(\d{4}\)/gi,' ');
  const out=[];for(const m of s.matchAll(/(?<![\d.,])\d{1,3}(?:[,\u00a0\u202f ]\d{3})+(?:\.\d+)?(?![\d,])|(?<![\d.,])\d+(?:\.\d+)*(?![\d])/g)){const x=m[0];if((x.match(/\./g)||[]).length>1){out.push({v:NaN,txt:x});continue}const v=parseFloat(x.replace(/[,\u00a0\u202f ]/g,''));if(!isNaN(v))out.push({v,txt:x})}
  return out;
}
function cifrasEs(t){const out=[];for(const m of t.matchAll(/(?<![\d.,])\d{1,3}(?:[.\u00a0\u202f ]\d{3})+(?:,\d+)?(?![\d.])|(?<![\d.,])\d+(?:,\d+)?(?![\d])/g)){const v=parseFloat(m[0].replace(/[.\u00a0\u202f ]/g,'').replace(',','.'));if(!isNaN(v))out.push(v)}return out}
/* Una forma espa\u00f1ola del manual dentro de un texto, con su flexi\u00f3n: \u00abadministrada\u00bb casa con \u00abadministrar\u00bb. */
function formaRe(f){
  const ws=sinTildes(f).replace(/\(.*?\)/g,'').replace(/[\u00ab\u00bb\u201c\u201d"\u2026]/g,'').replace(/\.\.\./g,'').trim().split(/\s+/).filter(Boolean);
  if(!ws.length||ws.join('').replace(/[^a-z\u00f1]/g,'').length<3)return null;
  const w=ws.map(x=>{const pal=/^[a-z\u00f1]+$/.test(x);x=x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');return!pal?x:x.length>6?x.slice(0,-2)+'[a-z\u00f1]{0,3}':x.length===6?x.slice(0,-1)+'[a-z\u00f1]{0,2}':x+'[a-z\u00f1]{0,2}'});
  try{return new RegExp('(?<![a-z\u00f10-9])'+w.join('\\s+')+'(?![a-z\u00f10-9])','g')}catch{return null}
}
const alternativas=c=>String(c||'').split(/\s[\/\u00b7]\s|;|\s\u2192\s|,\s(?=[a-z\u00e1\u00e9\u00ed\u00f3\u00fa])/).map(x=>x.replace(/\(.*?\)/g,'').trim()).filter(x=>x.length>=3&&!/^[\u00ab\u201c"]?(la primera vez|solo|sin art\u00edculo)/i.test(x));
/* Las filas del manual que sirven para el control: \u00abIngl\u00e9s | Espa\u00f1ol | Evitar\u00bb y \u00abNo | S\u00ed\u00bb de los giros obligatorios. */
function filasLexico(manual){
  const out=[];let sec='',sub='',tipo=null;
  for(const l of String(manual||'').split('\n')){
    if(/^## /.test(l)){sec=l;sub='';tipo=null;continue}if(/^### /.test(l)){sub=l;tipo=null;continue}
    if(!l.startsWith('|')){tipo=null;continue}
    const c=l.split('|').map(x=>x.trim());
    if(!tipo){tipo=/^ingl\u00e9s$/i.test(c[1])?'en':/^no$/i.test(c[1])&&/^## 4\./.test(sec)?'es':'otra';continue}
    if(/^-+$/.test(c[1].replace(/:/g,'')))continue;
    if(tipo==='en')out.push({tipo,en:c[1],si:alternativas(c[2]),evitar:alternativas(c[3])});
    else if(tipo==='es'&&!/formato/i.test(sub)&&!/tendencia/i.test(c[3]||'')){const pm=/\(([a-z][a-z ]{1,40})\)/.exec(c[1]);out.push({tipo,no:alternativas(c[1]),si:alternativas(c[2]),pista:pm?pm[1].trim():''})}
  }
  return out;
}
/* \u00bfEs inglesa la pista entre par\u00e9ntesis de una fila (\u00absupervisar (monitor)\u00bb)? Sin Legacy, una lista corta. */
const ingles0=x=>x.split(/\s+/).every(w=>/^(and|or|the|of|including|are|is|monitor|monitoring|children|shocks?|safety|security|recorded|vote|staff|workers?|personnel)$/.test(w));
function controlar(o,t,ctx={}){
  const A=[],add=(cod,msg)=>A.push({cod,msg});
  o=String(o||'');t=String(t||'');if(!t.trim())return A;
  const tN=sinTildes(t);
  // Integridad
  if(t.trim()===o.trim()&&/[a-z]{3,}\s+[a-z]{3,}/i.test(o)&&o.length>20)add('INT','El segmento est\u00e1 sin traducir: es igual al original.');
  else if(o.length>40&&!/https?:\/\//.test(o+t)&&(t.length/o.length<0.6||t.length/o.length>2.2))add('INT',`Longitud desproporcionada respecto al original (${Math.round(t.length/o.length*100)} %).`);
  if(/\S {2,}\S/.test(t))add('INT','Espacios dobles.');
  // Cifras
  const ce=cifrasEs(t);
  for(const c of cifrasEn(o)){if(t.includes(c.txt)||isNaN(c.v))continue;if(ce.some(v=>Math.abs(v-c.v)<1e-9))continue;
    if(Number.isInteger(c.v)&&c.v<=20&&new RegExp('\\b(?:'+NUM_ES[c.v]+')\\b').test(tN))continue;
    if(c.v>=1900&&c.v<=2100&&Number.isInteger(c.v)){add('CIF',`Falta el a\u00f1o ${c.v}.`);continue}
    if(!ce.some(v=>Math.abs(v-c.v)<1e-9)&&!(/million|billion/i.test(o)&&ce.some(v=>Math.abs(v-c.v)<1e-9)))add('CIF',`Falta la cifra ${c.txt} (en espa\u00f1ol: ${c.v.toLocaleString('es-ES',{maximumFractionDigits:6}).replace(/\u00a0/g,'.')}).`)}
  if(/\d,\d{3}(?!\d)/.test(t)&&!/\d\.\d{3}/.test(t)&&/\d{1,3},\d{3}/.test(o))add('CIF','Cifra con coma de millares a la inglesa: en espa\u00f1ol, \u00ab47.000\u00bb.');
  if(/\d(?:,\d+)?%/.test(t))add('CIF','El signo de porcentaje va con espacio: \u00ab50 %\u00bb.');
  if(/(?<![\d.])\d+\.\d{1,2}\s*(?:%|por ciento|millones|mil millones|d\u00f3lares|euros|francos|a\u00f1os|kil\u00f3metros|toneladas|hect\u00e1reas)/.test(t))add('CIF','Decimal con punto: en espa\u00f1ol, con coma (\u00ab2,5\u00bb).');
  // Signaturas y resoluciones
  for(const m of o.matchAll(/\b[A-Z]{1,4}(?:\/[A-Z0-9.\-]+)+/g))if(!t.includes(m[0].replace(/[.\-]$/,'')))add('SIG',`Falta la signatura ${m[0]}, id\u00e9ntica.`);
  for(const m of o.matchAll(/\bresolutions?\s+(\d+)\s*\((\d{4})\)/gi))if(!new RegExp(m[1]+'\\s*\\('+m[2]+'\\)').test(t))add('SIG',`\u00abresoluci\u00f3n ${m[1]} (${m[2]})\u00bb, con el a\u00f1o entre par\u00e9ntesis.`);
  // Fechas e intervalos
  for(const m of o.matchAll(/\b(\d{1,2})\s+(January|February|March|April|May|June|July|August|September|October|November|December)(?:\s+(\d{4}))?|\b(January|February|March|April|May|June|July|August|September|October|November|December)\s+(\d{1,2})(?!\d)(?:,\s*(\d{4}))?/g)){
    const dia=m[1]||m[5],mes=MES_ES[MES_EN.indexOf((m[2]||m[4]).toLowerCase())],an=m[3]||m[6];
    if(!new RegExp('\\b'+dia+'\\b').test(t)||!tN.includes(mes)||(an&&!t.includes(an)))add('FEC',`La fecha \u00ab${m[0]}\u00bb no coincide: \u00ab${dia} de ${mes}${an?' de '+an:''}\u00bb.`)}
  if(/\b\d{1,2}\s*[-\u2013]\s*\d{1,2}\s+de\s+[a-z]/i.test(t))add('FEC','Intervalo de d\u00edas con guion: \u00ab8 a 11 de febrero\u00bb.');
  if(/\b(pp?\.|p\u00e1gs?\.)\s*\d+\s*[-\u2013]\s*\d+/.test(t))add('FEC','Intervalo de p\u00e1ginas: \u00abp\u00e1gs. 378 a 381\u00bb.');
  if(/\bpp?\.\s*\d/.test(t))add('FEC','P\u00e1ginas: \u00abp\u00e1g.\u00bb y \u00abp\u00e1gs.\u00bb, no \u00abp.\u00bb ni \u00abpp.\u00bb.');
  // Calco N1
  if(/\b(apoy|ayud|colabor|asist)[a-z\u00e1]*\b(?:\s+(?:a|al|a\s+los|a\s+las|con)\b[^.;:,]{0,60}?)?\s+en\s+(?:la|el|los|las)\s+(?:[a-z\u00e1\u00e9\u00ed\u00f3\u00fa]+(?:ci\u00f3n|ciones|miento|mientos|si\u00f3n|siones|ncia|ncias|aje)|respuesta|lucha|mejora|b\u00fasqueda|defensa|reforma|consecuci\u00f3n|preparaci\u00f3n|protecci\u00f3n|recuperaci\u00f3n|prestaci\u00f3n)\b/i.test(t))add('N1','Calco N1: \u00abapoyar/ayudar a X en + sustantivo\u00bb; mejor \u00abayudar a X a + infinitivo\u00bb o \u00abapoyar la labor que realiza X para\u2026\u00bb.');
  // Gerundio de consecuencia
  for(const fr of t.split(/(?<=[.;:!?])\s+/)){const m=/,\s+((?:[a-z\u00e1\u00e9\u00ed\u00f3\u00fa]+\s+)?[a-z\u00e1\u00e9\u00ed\u00f3\u00fa]+(?:ando|iendo|yendo)(?:se|lo|la|los|las|le|les)?)\b(\s+as\u00ed)?[^,;]*[.;]?\s*$/i.exec(fr);if(m&&(m[2]||GER_CONS.test(m[1])))add('GER',`Gerundio de consecuencia (\u00ab, ${m[1]}\u2026\u00bb): mejor \u00abpara + infinitivo\u00bb o \u00abcon lo cual\u2026\u00bb.`)}
  // Coma tras subordinada antepuesta
  for(const fr of t.split(/(?<=[.;!?])\s+/)){const m=/^(Para|A fin de|Con el fin de|Si|Cuando|Aunque|Dado que|Puesto que|Ya que|Al|Tras|Mientras)\s/.exec(fr.trim());if(m&&fr.split(/\s+/).length>8){const pre=fr.split(/\s+/).slice(0,16).join(' ');if(!pre.includes(','))add('COMA',`Subordinada antepuesta (\u00ab${m[1]}\u2026\u00bb) sin coma antes de la oraci\u00f3n principal.`)}}
  // Repeticiones (palabras llamativas: 8 letras o m\u00e1s, que no se repiten en la tanda; salvo que el original repita)
  const frec=ctx.frec||new Set(),com=ctx.comunes||new Set(),llam=s=>(String(s).match(/(?<![\p{L}])\p{Ll}[\p{L}]{7,}/gu)||[]).map(sinTildes).filter(w=>!frec.has(w)&&!com.has(w));
  const ws=llam(t),visto=new Set(),rep=new Set();for(const w of ws){if(visto.has(w))rep.add(w);visto.add(w)}
  const repO=(()=>{const x=(sinTildes(o).match(/[a-z]{5,}/g)||[]),v=new Set();for(const w of x){if(v.has(w))return true;v.add(w)}return false})();
  if(rep.size&&!repO)add('REP',`Palabra repetida en el segmento: \u00ab${[...rep][0]}\u00bb.`);
  if(ctx.prev){const p=new Set(llam(ctx.prev)),comun=[...new Set(ws)].filter(w=>p.has(w));const repOP=ctx.origPrev&&(()=>{const a=new Set(sinTildes(ctx.origPrev).match(/[a-z]{7,}/g)||[]);return(sinTildes(o).match(/[a-z]{7,}/g)||[]).some(w=>a.has(w))})();if(comun.length&&!repOP)add('REP',`\u00ab${comun[0]}\u00bb tambi\u00e9n est\u00e1 en el segmento anterior.`)}
  // L\u00e9xico del manual
  const oN=sinTildes(o),yaLex=new Set();
  for(const f of ctx.lex||[]){
    if(f.tipo==='en'){
      if(!f.en||!celdaCoincideCtl(f.en,oN))continue;
      for(const e of f.evitar){const re=formaRe(e);if(re&&re.test(tN)&&!yaLex.has(sinTildes(e))){yaLex.add(sinTildes(e));add('LEX',`\u00ab${f.en}\u00bb: evita \u00ab${e}\u00bb; usa \u00ab${f.si[0]||''}\u00bb.`);break}}
    }else{
      if(f.pista&&!(ctx.ingles||ingles0)(f.pista)){}else if(f.pista&&!new RegExp('(?<![a-z])'+f.pista.replace(/\s+/g,'\\s+')+'(?![a-z])').test(oN))continue;
      for(const n of f.no){const re=formaRe(n);if(!re)continue;const hits=[...tN.matchAll(re)].filter(h=>!/\p{Lu}/u.test(t[h.index]||''));if(!hits.length)continue;
        const siR=f.si.map(formaRe).filter(Boolean),ok=hits.every(h=>siR.some(r=>{r.lastIndex=0;return[...tN.matchAll(r)].some(x=>x.index<=h.index&&x.index+x[0].length>=h.index+h[0].length)}));
        if(!ok&&!yaLex.has(sinTildes(n))){yaLex.add(sinTildes(n));add('LEX',`Manual: \u00ab${n}\u00bb \u2192 \u00ab${f.si.join(' / ')}\u00bb.`);break}}
    }
  }
  // Comillas y rayas
  if(/["\u00ab\u00bb]/.test(t))add('COM','Comillas: \u201c \u201d.');
  if(/\s[\u2013-]\s/.test(t))add('COM','Inciso con guion o semirraya entre espacios: raya pegada (\u2014as\u00ed\u2014).');
  // F\u00f3rmulas de acta
  for(const m of o.matchAll(/\((?:spoke|speaking) in (\w+)\)/gi)){const l=IDIOMA[m[1].toLowerCase()];if(l&&!t.includes('(habla en '+l+')'))add('ACT',`\u00ab${m[0]}\u00bb \u2192 \u00ab(habla en ${l})\u00bb.`)}
  if(/\(habl\u00f3 en /.test(t))add('ACT','En el acta, \u00ab(habla en \u2026)\u00bb, en presente.');
  return A;
}
function celdaCoincideCtl(cell,oN){
  return String(cell).split(/\s[\/\u00b7]\s|;/).some(a=>{a=sinTildes(a.replace(/\(.*?\)/g,'').replace(/[\u00ab\u00bb\u201c\u201d"]/g,'').trim());if(a.length<2)return false;
    try{return new RegExp('(?<![a-z])'+a.split(/\s+/).map(w=>w.replace(/[.*+?^${}()|[\]\\]/g,m=>m==='*'?'[a-z-]*':'\\'+m)).join('[\\s-]+'),'i').test(oN)}catch{return false}});
}
/* Los avisos de una tanda: por segmento, sin los controles silenciados. */
function controlTanda(t,silencio,manual,extra={}){
  if(!t.borrador)return[];
  const lex=controlTanda.lexCache&&controlTanda.lexCache.m===manual?controlTanda.lexCache.l:(controlTanda.lexCache={m:manual,l:filasLexico(manual)}).l;
  const cnt=new Map();for(const b of t.borrador)for(const w of new Set(sinTildes(b||'').match(/[a-z\u00f1]{8,}/g)||[]))cnt.set(w,(cnt.get(w)||0)+1);
  const frec=new Set([...cnt].filter(([w,n])=>n>=Math.max(3,t.borrador.length*0.3)).map(x=>x[0]));
  const sil=new Set(silencio||[]);
  return t.origen.map((o,i)=>controlar(o,t.borrador[i]||'',{...extra,lex,prev:i?t.borrador[i-1]:'',origPrev:i?t.origen[i-1]:'',frec}).filter(a=>!sil.has(a.cod)));
}

/* Palabras largas corrientes en tus traducciones (Legacy, lado espa\u00f1ol): no cuentan como repetici\u00f3n llamativa. */
function comunesDe(es){const c=new Map(),n=es.length;for(const x of es)for(const w of new Set((String(x).match(/(?<![\p{L}])\p{Ll}[\p{L}]{7,}/gu)||[]).map(sinTildes)))c.set(w,(c.get(w)||0)+1);return new Set([...c].filter(([w,k])=>k/n>0.002).map(x=>x[0]))}

/* A quotation the draft does not reproduce (no AI): a passage that is most of its bitext segment (share 60 % or more) whose
   official translation shares less than half of its runs of three words with the draft. */
const trigr=x=>{const w=sinTildes(String(x||'')).match(/[\p{L}\p{N}]+/gu)||[],g=new Set();for(let i=0;i+2<w.length;i++)g.add(w[i]+' '+w[i+1]+' '+w[i+2]);return g};
function citaAvisos(t,i){
  const b=t.borrador&&t.borrador[i];if(!b)return[];const out=[],gb=trigr(b);
  for(const q of (t.citas||{})[i]||[]){if(q.sh<60)continue;const g=trigr(q.t);if(g.size<3)continue;let n=0;for(const x of g)if(gb.has(x))n++;
    if(n/g.size<0.5*q.sh/100)out.push({cod:'CIT',msg:`No reproduce la traducci\u00f3n oficial de la cita (\u00ab${q.b}\u00bb): \u00ab${q.t.length>160?q.t.slice(0,160)+'\u2026':q.t}\u00bb.`})}
  return out;
}
/* Los avisos de una tanda en la app: con el manual vigente, las palabras corrientes de Legacy y lo silenciado. */
function avisosDe(t){
  if(!t||!t.borrador||t.modelo)return null;
  const man=manualEfectivo(),sil=S.ajustes.silencio||[],k=t.id+'|'+t.borrador.join('\u0001').length+'|'+(t.fBorrador||0)+'|'+sil.join()+'|'+man.length+'|'+(S.lexico?1:0)+'|'+Object.keys(t.citas||{}).length;
  const c=avisosDe.cache||(avisosDe.cache=new Map());if(c.has(k))return c.get(k);
  if(S.legacy&&!S.comunes)S.comunes=comunesDe(S.legacy.es);
  const ingles=S.lexico?(x=>x.split(/\s+/).every(w=>S.lexico.en.has(w))&&x.split(/\s+/).some(w=>!S.lexico.es.has(w))):null;
  const A=controlTanda(t,sil,man,{comunes:S.comunes||new Set(),...(ingles?{ingles}:{})});
  if(!sil.includes('CIT')&&t.citas)A.forEach((a,i)=>{for(const m of citaAvisos(t,i))a.push(m)});
  c.set(k,A);if(c.size>60)c.delete(c.keys().next().value);return A;
}

/* ---------- La medida de cada tanda (fase 6.2): cu\u00e1nto cambiaste la pretraducci\u00f3n. Las mismas cuentas que el medidor
   de DeepL Assistant (core/improve/metrics.js: chrF, frases id\u00e9nticas y palabras cambiadas), para que se puedan comparar. ---------- */
const MED={
  ngr(s,n){const m=new Map();for(let i=0;i+n<=s.length;i++){const g=s.slice(i,i+n);m.set(g,(m.get(g)||0)+1)}return m},
  stats(h,r){h=String(h||'').replace(/\s+/g,'');r=String(r||'').replace(/\s+/g,'');const o=[];for(let n=1;n<=6;n++){const hg=MED.ngr(h,n),rg=MED.ngr(r,n);let m=0,ht=0,rt=0;for(const v of hg.values())ht+=v;for(const v of rg.values())rt+=v;for(const[g,v]of hg){const w=rg.get(g);if(w)m+=Math.min(v,w)}o.push([m,ht,rt])}return o},
  chrf(st){let p=0,r=0,k=0;for(const[m,ht,rt]of st){if(!ht&&!rt)continue;p+=ht?m/ht:0;r+=rt?m/rt:0;k++}if(!k)return 100;p/=k;r/=k;if(!p&&!r)return 0;return 100*5*p*r/(4*p+r)},
  corpus(pares){let acc=null;for(const[h,r]of pares){const s=MED.stats(h,r);if(!acc)acc=s.map(x=>x.slice());else s.forEach((x,i)=>{acc[i][0]+=x[0];acc[i][1]+=x[1];acc[i][2]+=x[2]})}return acc?MED.chrf(acc):0},
  pal:s=>String(s||'').replace(/\s+/g,' ').trim().split(' ').filter(Boolean),
  edit(h,r){const a=MED.pal(h),b=MED.pal(r);if(!b.length)return a.length?1:0;let prev=Array.from({length:b.length+1},(_,j)=>j);for(let i=1;i<=a.length;i++){const cur=[i];for(let j=1;j<=b.length;j++)cur[j]=Math.min(prev[j]+1,cur[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));prev=cur}return prev[b.length]/b.length}
};
function medirTanda(t,rev){
  const P=t.origen.map((_,i)=>[String(t.borrador?.[i]||''),String(rev[i]||'')]).filter(([b,r])=>b&&r);
  if(!P.length)return null;
  const same=P.filter(([b,r])=>b.replace(/\s+/g,' ').trim()===r.replace(/\s+/g,' ').trim()).length;
  const words=P.reduce((n,[,r])=>n+MED.pal(r).length,0),ed=P.reduce((n,[b,r])=>n+MED.edit(b,r)*MED.pal(r).length,0);
  const A=avisosDe(t)||[],conAv=A.map((a,i)=>a.length?i:-1).filter(i=>i>=0),camb=new Set(t.origen.map((_,i)=>i).filter(i=>clean(t.borrador?.[i]||'')!==clean(rev[i]||'')));
  return{n:P.length,sin:same,pal:words?+(100*ed/words).toFixed(1):0,parecido:+MED.corpus(P).toFixed(1),avisos:A.flat().length,segAvisos:conAv.length,avisosCambiados:conAv.filter(i=>camb.has(i)).length,
    porControl:Object.fromEntries(Object.keys(CONTROLES).map(k=>[k,[A.filter(a=>a.some(x=>x.cod===k)).length,A.map((a,i)=>a.some(x=>x.cod===k)&&camb.has(i)).filter(Boolean).length]]).filter(([,v])=>v[0])),
    ...(t.pre||{}),fecha:Date.now()};
}
const medTxt=m=>m?`Has cambiado ${String(Math.round(m.pal)).replace('.',',')} de cada 100 palabras \u00b7 ${m.sin} de ${m.n} segmentos sin tocar`:'';

/* El manual entero (con lo aprendido), para verlo, descargarlo o copiarlo. */
function manualEfectivo(src,M){
  const P=manualPartes(src?ctxManual(src):null,M);
  manualEfectivo.aprendido=P.aprendido;
  return(P.prosa.trimEnd()+(P.tablas?'\n\n'+P.tablas:'')+(P.aprendido?'\n\n'+P.aprendido:''))+'\n';
}

/* Copiado de DeepL Assistant 7.16.4 (core/claude-export.js, core/ai/ai-rules.js, core/improve/output-check.js turnClass,
   core/comet/style-lessons.js DOC_TYPES) para que el manual salga igual que en \u00abExportar para proyecto de Claude\u00bb.
   Si cambia all\u00ed c\u00f3mo se monta el manual, hay que copiarlo de nuevo aqu\u00ed. */
const DPL=(()=>{
const DOC_TYPES = Object.freeze([
  Object.freeze({ id: 'sr', label: 'Actas resumidas' }),
  Object.freeze({ id: 'ppb', label: 'Presupuesto por programas' }),
  Object.freeze({ id: 'acabq', label: 'Comisi\u00f3n Consultiva (CCAAP)' }),
  Object.freeze({ id: 'fin', label: 'Estados financieros y Junta de Auditores' }),
  Object.freeze({ id: 'sc', label: 'Consejo de Seguridad' }),
  Object.freeze({ id: 'unicef', label: 'Junta Ejecutiva del UNICEF' }),
  Object.freeze({ id: 'treaty', label: '\u00d3rganos de tratados' }),
  Object.freeze({ id: 'pv', label: 'Actas literales' }),
  Object.freeze({ id: 'other', label: 'Otros documentos' })
]);
function docTypeLabel(id) {
  const t = DOC_TYPES.find(x => x.id === id);
  return t ? t.label : '';
}

const GERUND_TURN_ID = 'gir-gerundio-consecuencia';
const MANDATORY_CATS = new Set(['Formato', 'T\u00e9rminos', 'Actas', 'F\u00f3rmulas de acta', 'F\u00f3rmulas de documento']);
const PREF_FREQ = /^(?:tendencia|muy a menudo)\b/i;
function turnClass(turn) {
  if (!turn) return 'pref';
  if (turn.id === GERUND_TURN_ID) return 'gerund';
  const freq = String(turn.freq || '').trim();
  if (MANDATORY_CATS.has(String(turn.cat || '').trim()) && !PREF_FREQ.test(freq)) return 'mandatory';
  return 'pref';
}

const RULE_LIMITS = { src: 120, es: 160, avoid: 160, note: 300 };
const RULE_TYPES_MAX = 8;   // as DeepL Assistant (core/ai/ai-rules.js): it was missing in the artifact
const _TYPE_IDS = new Set(DOC_TYPES.map(t => t.id));
function ruleTypes(list) {
  const out = [];
  for (const x of (Array.isArray(list) ? list : [])) {
    const id = String(x == null ? '' : x).trim();
    if (_TYPE_IDS.has(id) && !out.includes(id)) out.push(id);
    if (out.length >= RULE_TYPES_MAX) break;
  }
  return out;
}

function _clip(s, n) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, n);
}

function _newId() {
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function normalizeRule(r) {
  if (!r || typeof r !== 'object') return null;
  const out = {
    id: _clip(r.id, 40) || _newId(),
    on: r.on !== false,
    kind: r.kind === 'style' ? 'style' : 'expr',
    src: _clip(r.src, RULE_LIMITS.src),
    es: _clip(r.es, RULE_LIMITS.es),
    avoid: _clip(r.avoid, RULE_LIMITS.avoid),
    note: _clip(r.note, RULE_LIMITS.note),
    always: r.always === true,
    fuzzy: r.fuzzy !== false,
    speech: r.speech !== false
  };
  if (out.kind === 'expr' && !out.src) out.kind = 'style';
  if (out.kind === 'style') out.src = '';
  if (!out.es && !out.avoid && !out.note) return null;
  const types = ruleTypes(r.types);
  if (types.length) out.types = types;
  return out;
}

function normalizeRules(list) {
  const out = [];
  const seen = new Set();
  for (const r of (Array.isArray(list) ? list : [])) {
    const n = normalizeRule(r);
    if (!n) continue;
    if (seen.has(n.id)) n.id = _newId();
    seen.add(n.id);
    out.push(n);
  }
  return out;
}


const _plain = (s) => String(s == null ? '' : s).replace(/[\s\u00a0\u202f]+/g, ' ').trim();
const _cell = (s) => _plain(s).replace(/\|/g, '\\|');
const _end = (s) => { const t = _plain(s); return t && !/[.!?:\u00bb\u201d)]$/.test(t) ? t + '.' : t; };
const _types = (x) => (Array.isArray(x.types) && x.types.length ? 'Solo en: ' + x.types.map(docTypeLabel).filter(Boolean).join(', ') + '.' : '');

// The order of the categories of obligatory turns (others after them, in the order they come).
const CAT_ORDER = ['Formato', 'T\u00e9rminos', 'F\u00f3rmulas de acta', 'Actas', 'F\u00f3rmulas de documento', 'Construcciones'];

/** The turns of the file in use: switched on, not those turned off one by one. */
function activeTurns(turns, offIds) {
  const off = offIds instanceof Set ? offIds : new Set(offIds || []);
  return (Array.isArray(turns) ? turns : []).filter(t => t && !off.has(t.id) && (_plain(t.from) || _plain(t.to) || (t.options && t.options[0])));
}

/** The manual, as Markdown (no BOM: bitextFile and the caller add it to what they write). */
function buildManual(opts) {
  const o = opts || {};
  const rules = (Array.isArray(o.rules) ? o.rules : []).filter(r => r && r.on !== false);
  const style = rules.filter(r => r.kind === 'style'), expr = rules.filter(r => r.kind === 'expr');
  const turns = activeTurns(o.turns, o.offIds);
  const must = turns.filter(t => turnClass(t) !== 'pref'), pref = turns.filter(t => turnClass(t) === 'pref');
  const norms = String(o.norms || '').trim();
  const sections = [];
  if (norms) sections.push('Normas con ejemplos');
  sections.push('Reglas de estilo', 'Expressions', 'Giros obligatorios', 'Giros preferenciales');
  const titles = { 'Normas con ejemplos': 'Normas con ejemplos.', 'Reglas de estilo': 'Reglas de estilo.', Expressions: 'Expresiones: ingl\u00e9s \u2192 espa\u00f1ol.',
    'Giros obligatorios': 'Giros obligatorios: formato, t\u00e9rminos y f\u00f3rmulas.', 'Giros preferenciales': 'Giros preferenciales: conectores y construcciones.' };
  const out = [];
  out.push('# Manual de estilo y terminolog\u00eda', '');
  out.push('Archivo de conocimiento del proyecto. Re\u00fane todo lo destilado de mis traducciones y de mis revisiones de los borradores. **Cuando algo de aqu\u00ed contradiga a LEGACY SEGMENTS.txt, manda este manual**: procede de revisiones m\u00e1s recientes.', '');
  out.push('Generado por DeepL Assistant' + (o.date ? ' el ' + o.date : '') + ' con mis reglas y mis giros.', '');
  out.push('Contenido:', '');
  sections.forEach((s, k) => out.push((k + 1) + '. ' + titles[s]));
  out.push('', '---', '');
  let n = 0;
  const head = (s) => { n++; out.push('## ' + n + '. ' + titles[s].replace(/\.$/, ''), ''); };

  if (norms) { head('Normas con ejemplos'); out.push(norms.replace(/^#\s+[^\n]*\n+/, ''), '', '---', ''); }

  head('Reglas de estilo');
  out.push('Se aplican siempre.', '');
  if (!style.length) out.push('(Ninguna.)');
  for (const r of style) {
    const bits = [_end(r.es)];
    if (r.avoid) bits.push('*Evita:* ' + _end(r.avoid));
    if (r.note) bits.push('*Nota:* ' + _end(r.note));
    if (_types(r)) bits.push('*' + _types(r) + '*');
    out.push('- **' + r.id + '.** ' + bits.filter(Boolean).join(' '));
  }
  out.push('', '---', '');

  head('Expressions');
  out.push('Se aplican cuando la expresi\u00f3n inglesa aparece en el original (`*` = cualquier terminaci\u00f3n).', '');
  if (!expr.length) out.push('(Ninguna.)');
  else {
    out.push('| Ingl\u00e9s | Espa\u00f1ol | Evitar | Nota |', '|---|---|---|---|');
    for (const r of expr) out.push('| ' + [r.src.split('|').map(s => s.trim()).filter(Boolean).join(' / '), r.es, r.avoid, [r.note, _types(r)].filter(Boolean).join(' ')].map(_cell).join(' | ') + ' |');
  }
  out.push('', '---', '');

  head('Giros obligatorios');
  out.push('En espa\u00f1ol: forma que **no** se usa \u2192 forma que se usa. Si una l\u00ednea dice \u00abtendencia\u00bb, es la forma habitual, pero admite excepciones razonadas.', '');
  const groups = new Map();
  for (const t of must) {
    const cat = turnClass(t) === 'gerund' ? 'Construcciones' : (_plain(t.cat) || 'Otros');
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(t);
  }
  const cats = [...groups.keys()].sort((a, b) => (CAT_ORDER.indexOf(a) < 0 ? 99 : CAT_ORDER.indexOf(a)) - (CAT_ORDER.indexOf(b) < 0 ? 99 : CAT_ORDER.indexOf(b)));
  if (!cats.length) out.push('(Ninguno.)');
  for (const cat of cats) {
    out.push('### ' + cat, '', '| No | S\u00ed | Frecuencia | Nota |', '|---|---|---|---|');
    for (const t of groups.get(cat)) out.push('| ' + [t.from, t.to || (t.options && t.options[0]), t.freq, [t.note, _types(t)].filter(Boolean).join(' ')].map(_cell).join(' | ') + ' |');
    out.push('');
  }
  out.push('---', '');

  head('Giros preferenciales');
  out.push('**No son reglas.** Son la forma que sueles preferir. \u00dasalos por defecto, pero s\u00e1ltatelos cuando el original busque un \u00e9nfasis, para evitar una repetici\u00f3n o cuando la frase pida otra cosa.', '');
  if (!pref.length) out.push('(Ninguno.)');
  else {
    out.push('| Menos habitual en mis textos | Preferido | Frecuencia | Nota |', '|---|---|---|---|');
    for (const t of pref) out.push('| ' + [t.from, t.to || (t.options && t.options[0]), t.freq, [t.note, _types(t)].filter(Boolean).join(' ')].map(_cell).join(' | ') + ' |');
  }
  out.push('');
  return out.join('\n');
}

/** A bitext as the la IA project reads it: UTF-8 with BOM, CRLF, \u00aboriginal TAB translation\u00bb. */
function bitextFile(entries) {
  const lines = (entries || []).map(e => [_plain(e && e.source).replace(/\t/g, ' '), _plain(e && e.target).replace(/\t/g, ' ')])
    .filter(([s, t]) => s && t).map(([s, t]) => s + '\t' + t);
  return '\ufeff' + lines.join('\r\n') + (lines.length ? '\r\n' : '');
}

/** A file name from a bitext's name (no signs a file system refuses). */
function safeFileName(name) {
  return _plain(name).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/^\.+/, '').slice(0, 120) || 'bitexto';
}

/** Markdown with Windows line ends and a BOM, as the project's other files. */
const asWindowsText = (s) => '\ufeff' + String(s || '').replace(/\r?\n/g, '\r\n');

/** The section \u00abNormas con ejemplos\u00bb of a manual (the translator's own text, N1, N2\u2026), without its heading: '' when it has none. */
function normsFromManual(md) {
  const s = String(md || '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const m = /^##\s+\d+\.\s+Normas con ejemplos[^\n]*\n/m.exec(s);
  if (!m) return '';
  const rest = s.slice(m.index + m[0].length);
  const next = /^##\s+\d+\.\s/m.exec(rest);
  return (next ? rest.slice(0, next.index) : rest).replace(/\n-{3,}\s*$/, '').trim();
}

return { buildManual, normsFromManual, normalizeRules, activeTurns, turnClass };
})();

/* ---------- Importar de DeepL Assistant: la copia .json o el paquete .zip del proyecto de Claude ---------- */
const DPL_ORIGEN='DeepL Assistant';
const dplTxt=s=>String(s==null?'':s).replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
/* Los archivos de un .zip (guardados o comprimidos con deflate). */
async function dplUnzip(buf){
  const u=new Uint8Array(buf),dv=new DataView(buf),td=new TextDecoder();
  let e=-1;for(let i=u.length-22;i>=Math.max(0,u.length-65557);i--)if(dv.getUint32(i,true)===0x06054b50){e=i;break}
  if(e<0)throw new Error('zip');
  const n=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const out=[];
  for(let k=0;k<n&&p+46<=u.length;k++){
    if(dv.getUint32(p,true)!==0x02014b50)break;
    const met=dv.getUint16(p+10,true),csz=dv.getUint32(p+20,true),nl=dv.getUint16(p+28,true),xl=dv.getUint16(p+30,true),cl=dv.getUint16(p+32,true),off=dv.getUint32(p+42,true);
    const name=td.decode(u.subarray(p+46,p+46+nl));p+=46+nl+xl+cl;
    if(name.endsWith('/')||/(^|\/)(__MACOSX|\.)/.test(name))continue;
    const ini=off+30+dv.getUint16(off+26,true)+dv.getUint16(off+28,true);
    let data=u.subarray(ini,ini+csz);
    if(met===8)data=new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else if(met!==0)continue;
    out.push({name:name.split('/').pop(),text:dplTxt(td.decode(data))});
  }
  return out;
}
/* Cu\u00e1ntas reglas, expresiones y giros trae un manual con la estructura de DeepL Assistant. */
function dplContar(md){
  const r={normas:[],estilo:0,expr:0,oblig:0,pref:0};let sec='';
  for(const l of dplTxt(md).split('\n')){
    const h=/^## (?:\d+\. )?(.*)/.exec(l);
    if(h){const t=h[1];const m=/^(N\d+)\./.exec(t);if(m){r.normas.push(m[1]);continue}
      sec=/^Reglas de estilo/.test(t)?'estilo':/^Expresiones/.test(t)?'expr':/^Giros obligatorios/.test(t)?'oblig':/^Giros preferenciales/.test(t)?'pref':/^Normas con ejemplos/.test(t)?'normas':'';continue}
    if(sec==='estilo'&&/^- \*\*/.test(l))r.estilo++;
    else if(['expr','oblig','pref'].includes(sec)&&/^\|/.test(l)&&!/^\|\s*(Ingl\u00e9s|No|Menos habitual en mis textos)\s*\|/.test(l)&&!/^\|-/.test(l))r[sec]++;
  }
  return r;
}
const dplRango=a=>!a.length?'':a.length===1?a[0]:a[0]+'\u2013'+a[a.length-1];
const dplFecha=s=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(s||''));return m?`${+m[3]}/${+m[2]}/${m[1]}`:''};
const dplBitexto=entries=>(entries||[]).map(e=>[clean(e&&e.source).replace(/\t/g,' '),clean(e&&e.target).replace(/\t/g,' ')]).filter(([s,t])=>s&&t).map(([s,t])=>s+'\t'+t).join('\n');
/* Lee el archivo y prepara lo que se importar\u00eda, sin guardar nada. */
async function dplLeer(file){
  const nombre=file.name||'archivo',ext=(/\.([^.]+)$/.exec(nombre)||[])[1]?.toLowerCase()||'';
  const plan={archivo:nombre,tipo:'',manual:'',fechaOrigen:'',modelos:[],avisos:[],usarModelos:false};
  const base=S.manualBase??S.manualFile;
  if(ext==='zip'){
    let fs;try{fs=await dplUnzip(await file.arrayBuffer())}catch{throw new Error('No he podido abrir el .zip.')}
    const man=fs.find(f=>/^Manual_de_estilo.*\.md$/i.test(f.name))||fs.find(f=>/\.md$/i.test(f.name)&&!/^Instrucciones/i.test(f.name));
    if(!man)throw new Error('El .zip no trae ning\u00fan Manual_de_estilo_y_terminologia.md. \u00bfEs el paquete de \u00abExportar para proyecto de Claude\u00bb?');
    plan.tipo='paquete';plan.manual=man.text.trimEnd()+'\n';
    plan.fechaOrigen=(/Generado por DeepL Assistant el (\d{4}-\d{2}-\d{2})/.exec(man.text)||/(\d{4}-\d{2}-\d{2})/.exec(nombre)||[])[1]||'';
    plan.modelos=fs.filter(f=>/^MODELO - .*\.txt$/i.test(f.name)).map(f=>({nombre:f.name.replace(/^MODELO - /i,'').replace(/\.txt$/i,''),texto:f.text.trim()})).filter(m=>m.texto);
  }else if(ext==='md'){
    plan.tipo='manual';plan.manual=dplTxt(await file.text()).trimEnd()+'\n';
    plan.fechaOrigen=(/Generado por DeepL Assistant el (\d{4}-\d{2}-\d{2})/.exec(plan.manual)||[])[1]||'';
  }else{
    let j;try{j=JSON.parse(dplTxt(await file.text()))}catch{throw new Error('El archivo no es un .json v\u00e1lido.')}
    if(!j||typeof j!=='object'||!(Array.isArray(j.glossaries)||Array.isArray(j.bitexts))||!j.settings||typeof j.settings!=='object'){
      if(j&&Array.isArray(j.docs))throw new Error('Es una copia de esta app, no de DeepL Assistant: imp\u00f3rtala en la pesta\u00f1a Datos.');
      throw new Error('El archivo no es una copia de DeepL Assistant (Ajustes \u203a Copia de seguridad).');
    }
    const v=k=>{const s=j.settings[k];return s&&typeof s==='object'&&'v' in s?s.v:s};
    const rv=v('ai_translator_rules'),rules=DPL.normalizeRules(Array.isArray(rv)?rv:rv&&rv.rules);
    const st=v('style_turns'),turnsOn=v('style_turns_on')!==false&&st&&Array.isArray(st.turns);
    const off=Array.isArray(v('style_turns_off_ids'))?v('style_turns_off_ids'):[];
    let norms=String((j.local&&j.local.claude_export_norms)||'').trim();
    if(!norms){
      norms=DPL.normsFromManual(base);
      plan.avisos.push(norms?'La copia no trae tus normas con ejemplos (en DeepL Assistant: Ajustes \u203a IA \u203a Proyecto de Claude). Conservo las del manual que usas ahora.':'Ni la copia ni el manual actual traen normas con ejemplos: el manual saldr\u00e1 sin ese apartado.');
    }
    plan.tipo='copia';plan.fechaOrigen=String(j.exportedAt||(j.meta&&j.meta.date)||'').slice(0,10);
    plan.manual=DPL.buildManual({rules,turns:turnsOn?st.turns:[],offIds:off,norms,date:plan.fechaOrigen});
    if(!turnsOn)plan.avisos.push('En la copia los giros de estilo est\u00e1n desactivados o no hay archivo de giros: el manual saldr\u00e1 sin giros.');
    if(!rules.filter(r=>r.on!==false).length)plan.avisos.push('La copia no trae reglas de estilo activadas.');
    const ids=new Set(Array.isArray(v('model_bitexts'))?v('model_bitexts'):[]);
    plan.modelos=(j.bitexts||[]).filter(b=>b&&ids.has(b.id)&&!b.deleted&&Array.isArray(b.entries)).map(b=>({nombre:clean(b.name)||'Bitexto modelo',texto:dplBitexto(b.entries)})).filter(m=>m.texto);
  }
  plan.cuenta=dplContar(plan.manual);
  if(bytes(plan.manual)>250000)throw new Error('El manual que sale es demasiado largo para guardarlo aqu\u00ed ('+fN(Math.round(bytes(plan.manual)/1024))+' KB).');
  const nada=!plan.cuenta.estilo&&!plan.cuenta.expr&&!plan.cuenta.oblig&&!plan.cuenta.pref&&!plan.cuenta.normas.length;
  // A manual of one's own (.md) not made by DeepL Assistant: its text as it is (UMBRA carries no manual of its own).
  if(nada&&plan.tipo==='manual'&&plan.manual.trim().length>=40)plan.avisos.push('No reconozco en \u00e9l el formato de DeepL Assistant: se usar\u00e1 su texto tal cual.');
  else if(nada)throw new Error('No encuentro en el archivo reglas, giros ni normas que importar.');
  return plan;
}
function vDpl(){
  const P=S.dpl,meta=S.manualMeta||{};
  const intro=`<div class="card" style="margin:14px 0"><h3 style="font-size:17px">Importar de DeepL Assistant</h3>
   <div class="note">Carga la copia de seguridad de DeepL Assistant (Ajustes \u203a Copia de seguridad, archivo .json) o el paquete de \u00abExportar para proyecto de Claude\u00bb (.zip). De la copia solo se leen tus reglas, tus giros y tus normas: los glosarios, los bitextos y las notas se ignoran, y no se guardan ni se env\u00edan a ning\u00fan sitio. El manual que sale sustituye al manual base; lo que aceptes en esta app se sigue a\u00f1adiendo aparte.</div>
   ${S.flash.dpl?`<div class="msg${S.dplErr?' err':''}">${esc(S.flash.dpl)}</div>`:''}
   ${P?'':`<div class="row"><input type="file" accept=".json,.zip,.md,application/json,application/zip" data-file="dpl" aria-label="Archivo de DeepL Assistant">${S.ajustes.daToken?`<span class="note">o</span><button data-act="daAj" data-v="manual"${daPuede('manual')?'':` disabled title="${esc(daPorque('manual'))}"`}>Traer ahora de DeepL Assistant</button>`:''}</div>`}`;
  if(!P)return intro+'</div>';
  const c=P.cuenta,nb=S.reglas.filter(r=>r.estado==='activa'),cc=k=>nb.filter(r=>r.tipo===k).length;
  const prev=S.refs.filter(r=>r.dpl===true).length;
  const editado=S.manualBase!=null&&meta.origen!==DPL_ORIGEN;
  const que=P.tipo==='copia'?'de la copia de seguridad':P.tipo==='paquete'?'del paquete del proyecto de Claude':'del manual';
  return intro+`<div class="msg"><strong>Esto es lo que se importar\u00eda ${esc(que)}${P.fechaOrigen?' del '+esc(dplFecha(P.fechaOrigen)):''}:</strong><br>
   \u2022 Normas con ejemplos: ${c.normas.length?esc(dplRango(c.normas)):'ninguna'}<br>
   \u2022 ${fN(c.estilo)} reglas de estilo y ${fN(c.expr)} expresiones ingl\u00e9s \u2192 espa\u00f1ol<br>
   \u2022 ${fN(c.oblig)} giros obligatorios y ${fN(c.pref)} giros preferenciales<br>
   Sustituye al manual base que usas ahora${meta.origen===DPL_ORIGEN&&meta.fechaOrigen?' (importado de DeepL Assistant, del '+esc(dplFecha(meta.fechaOrigen))+')':''}. Lo aceptado en esta app (${cc('norma')} normas, ${cc('termino')} t\u00e9rminos y ${cc('preferencia')} preferencias) se sigue a\u00f1adiendo al final.</div>
   ${P.avisos.map(a=>`<div class="msg err">${esc(a)}</div>`).join('')}
   ${editado?'<div class="msg err">Has editado el manual base en esta app: esos cambios se perder\u00e1n. Si quieres conservarlos, descarga antes el manual.</div>':''}
   ${P.modelos.length?`<label class="row" style="gap:8px;margin:4px 0"><input type="checkbox" id="dpl-mod"${P.usarModelos?' checked':''}> Importar tambi\u00e9n ${P.modelos.length===1?'el bitexto marcado como modelo':'los '+P.modelos.length+' bitextos marcados como modelo'} (${esc(cut(P.modelos.map(m=>m.nombre).join(', '),160))}) como ${P.modelos.length===1?'modelo':'modelos'} de estilo para todos los documentos${prev?`. Sustituyen a ${prev===1?'la referencia importada':'las '+prev+' referencias importadas'} antes de DeepL Assistant`:''}</label>`:''}
   <details class="box"><summary>Ver el manual que saldr\u00eda</summary><pre class="man">${esc(P.manual)}</pre></details>
   <div class="row"><span class="sp"></span><button data-act="dplNo">Cancelar</button><button class="pri" data-act="dplSi">Importar</button></div></div>`;
}
async function dplAplicar(){
  const P=S.dpl;if(!P||!db)return;
  S.dpl=null;S.dplErr=false;
  try{
    await db.doc('config/manual').set({texto:P.manual,fecha:Date.now(),origen:DPL_ORIGEN,archivo:P.archivo,fechaOrigen:P.fechaOrigen||''});
    let nm=0;
    if(P.usarModelos&&P.modelos.length){
      for(const r of S.refs.filter(r=>r.dpl===true)){await db.doc('refs/'+r.id).delete();S.refCache.delete(r.id)}
      const f=Date.now();let k0=0;
      for(const m of P.modelos){
        const parts=[];let cur=[],b=0;
        for(const l of m.texto.split('\n')){const x=bytes(l)+1;if(b+x>200000&&cur.length){parts.push(cur.join('\n'));cur=[];b=0}cur.push(l);b+=x}
        if(cur.length)parts.push(cur.join('\n'));
        for(let k=0;k<parts.length;k++)await db.collection('refs').add({nombre:parts.length>1?`${m.nombre} (${k+1} de ${parts.length})`:m.nombre,nota:'Bitexto modelo importado de DeepL Assistant',tipo:'bitexto',idioma:'',uso:'estilo',ambito:'global',activo:true,contenido:parts[k],fecha:f+(k0++),dpl:true});
        nm++;
      }
    }
    const c=P.cuenta;
    flash('dpl',`Manual importado: ${c.normas.length?'normas '+dplRango(c.normas)+', ':''}${fN(c.estilo)} reglas de estilo, ${fN(c.expr)} expresiones y ${fN(c.oblig+c.pref)} giros.${nm?` ${nm===1?'Un bitexto modelo a\u00f1adido':nm+' bitextos modelo a\u00f1adidos'} en Referencias.`:''} Se usar\u00e1 desde la pr\u00f3xima tanda.`);
  }catch(e){S.dplErr=true;flash('dpl',e&&e.code==='quota_exceeded'?dbErr(e):'No se pudo importar ('+(e&&e.code||'error')+').')}
}

/* ---------- Ayudas de documento ---------- */
const curDoc=()=>S.docs.find(d=>d.id===S.docId);
const tp=t=>`docs/${S.docId}/tandas/${t.id}`;
const selT=()=>S.tandas.find(t=>t.id===S.sel);
const etq=t=>t.modelo?`Tu traducci\u00f3n modelo (seg. ${t.ini}\u2013${t.ini+t.origen.length-1})`:'Tanda '+t.etq;
const estadoTxt=t=>t.lote?'En cola (diferido)':t.modelo?(t.aprendida?'Tu traducci\u00f3n \u00b7 aprendida':'Tu traducci\u00f3n'):({pendiente:'Sin pretraducir',pretraducida:'Pretraducida',revisada:'Revisada \u00b7 en el modelo',destilada:'Revisada y aprendida'}[t.estado]||t.estado);
const pendCount=()=>S.reglas.filter(r=>r.estado==='propuesta').length;
function bitexto(t,col){return t.origen.map((o,i)=>o+'\t'+((col==='rev'?t.revisada?.[i]:t.borrador?.[i])||'')).join('\n')}
function flash(k,m){S.flash[k]=m;render()}
function updRun(){const el=$('#runmsg');if(el&&S.run)el.textContent=S.run.msg}
function errMsg(e){
  if(e&&e.umbraMsg)return e.umbraMsg;
  const c=e&&e.code;
  return({no_key:'Falta la clave de API'+(e&&e.prov?' de '+e.prov:'')+': a\u00f1\u00e1dela en \u00abAjustes de IA\u00bb \u203a Proveedores y claves.',bad_key:'La API ha rechazado la clave: comprueba que est\u00e9 bien copiada y que tenga saldo.',invalid_request:'La API ha rechazado la petici\u00f3n'+(e&&e.message?': '+e.message:'.'),upstream_error:'La conexi\u00f3n con la IA ha fallado'+(e&&e.message?' ('+e.message+')':'')+'. Vuelve a intentarlo.',not_granted:'No has permitido que esta p\u00e1gina use la IA. Vuelve a abrirla para que te lo pregunte otra vez.',rate_limited:e.reason==='usage_limit'?'Has llegado a tu l\u00edmite de uso de la IA. Int\u00e9ntalo m\u00e1s tarde.':'Demasiadas peticiones seguidas. Espera un momento y vuelve a intentarlo.',prompt_too_large:'Hay demasiado texto para una sola petici\u00f3n. Crea tandas m\u00e1s peque\u00f1as.',sampling_disabled:'La IA no est\u00e1 disponible para esta cuenta.',session_expired:'Tu sesi\u00f3n ha caducado: vuelve a iniciar sesi\u00f3n.',invalid_json:'La respuesta no lleg\u00f3 en el formato esperado. Vuelve a intentarlo.',refused:'La IA no ha querido procesar este texto.',empty_completion:'La IA no ha devuelto texto. Vuelve a intentarlo.'}[c])||'Algo ha fallado ('+(c||'error')+'). Vuelve a intentarlo.';
}
function dbErr(e){return e&&e.code==='quota_exceeded'?'La base de datos de la p\u00e1gina est\u00e1 llena: borra documentos antiguos.':'No se pueden leer tus datos ('+(e&&e.code||'error')+').'}

/* ---------- Render ---------- */
function render(){
  const a=document.activeElement;
  if(!S.forceRender&&a&&a.closest&&a.closest('#main')&&a.matches('textarea,input[type=text],input[type=search],input[type=password],input[type=number]')){S.pending=true;return}
  S.pending=false;S.forceRender=false;
  const tab=tabDe(S.view);
  $('#tabs').innerHTML=TABS.map(([k,l,V])=>`<button class="tab${tab[0]===k?' on':''}" data-act="view" data-v="${k===tab[0]?S.view:((S.ultVista||{})[k]||V[0][0])}" data-tab="${k}">${l}${k==='normas'&&pendCount()?`<span class="badge">${pendCount()}</span>`:''}</button>`).join('');
  (S.ultVista||(S.ultVista={}))[tab[0]]=S.view;
  $('#lgst').textContent=S.legacyMsg;
  const v={doc:vDoc,refs:vRefs,normas:vNormas,manual:vManual,legacy:vLegacy,gasto:vGasto,calidad:vCalidad,datos:vDatos}[S.view];
  // Al repintar se conserva d\u00f3nde estabas: el desplazamiento de la p\u00e1gina y el de cada recuadro con barra propia.
  const SCR=['.mksegs','.apars','.scroll','.grplist','pre.man','.txbox .scroll'],pos=[],wy=window.scrollY;
  for(const q of SCR)document.querySelectorAll('#main '+q).forEach((el,i)=>{if(el.scrollTop||el.scrollLeft)pos.push([q,i,el.scrollTop,el.scrollLeft])});
  // Si hay que repintar con el cursor en un recuadro (p. ej., al confirmar una etiqueta y pasar a la siguiente), vuelve a \u00e9l.
  let foco=null;if(a&&a.closest&&a.closest('#main')&&a.matches('input,textarea')){const at=['id','data-draft','data-etqes','data-etqorig','data-mkgram','data-keyfor'].find(x=>a.hasAttribute(x)),q=x=>CSS.escape(a.getAttribute(x));
    const sel=at?`[${at}="${q(at)}"]`:a.dataset.pv?`[data-pv="${q('data-pv')}"][data-pf="${q('data-pf')}"]`+(a.dataset.pm!=null?`[data-pm="${q('data-pm')}"]`:':not([data-pm])'):'';if(sel)foco={sel,ini:a.selectionStart,fin:a.selectionEnd,val:a.value}}
  const sub=tab[2].length>1?`<div class="subtabs" role="tablist">${tab[2].map(([k,l])=>`<button class="subtab${S.view===k?' on':''}" data-act="view" data-v="${k}" role="tab" aria-selected="${S.view===k}">${l}</button>`).join('')}</div>`:'';
  $('#main').innerHTML=sub+v();
  if(foco){const b=document.querySelector('#main '+foco.sel);if(b){try{if(b.value!==foco.val&&b.matches('input[type=text],input:not([type]),textarea'))b.value=foco.val;b.focus({preventScroll:true});if(foco.ini!=null)b.setSelectionRange(foco.ini,foco.fin)}catch{}}}
  for(const[q,i,t,l]of pos){const el=document.querySelectorAll('#main '+q)[i];if(el){el.scrollTop=t;el.scrollLeft=l}}
  if(Math.abs(window.scrollY-wy)>2)window.scrollTo(0,wy);
  for(const el of document.querySelectorAll('[data-draft]'))if(S.drafts[el.dataset.draft]!=null)el.value=S.drafts[el.dataset.draft];
  if(S.view==='legacy')pintarBusqueda();
  if(S.view==='refs')pintarRefs();
}

/* Everything the AI uses with each batch of this document, in one place, with a figure per source: the model translation
   (Ver, Anadir mas), the revisions, the manual, the accepted rules (and the proposals that do not count yet), DeepL
   Assistant's glossaries, the references and Legacy. */
function vUsa(d){
  const T=S.tandas,Mo=T.filter(x=>x.modelo),nMo=Mo.reduce((a,x)=>a+x.origen.length,0),Rv=T.filter(x=>!x.modelo&&x.revisada);
  const act=S.reglas.filter(r=>r.estado==='activa'),pend=S.reglas.filter(r=>r.estado==='propuesta'),R=refsActivas(),nEst=R.filter(r=>r.uso==='estilo').length;
  const da=S.nombresDAcfg,nDa=da&&da.L?da.L.length:0,man=S.manualBase??S.manualFile;
  const fila=(k,nom,val,acc,mal)=>`<div class="ufila" data-u="${k}"><span class="unom">${nom}</span><span class="uval${mal?' mal':''}">${val}</span><span class="uacc">${acc||''}</span></div>`;
  const B=(act,v,txt,x='')=>`<button class="sm ghost" data-act="${act}"${v!=null?` data-v="${esc(v)}"`:''}${x}>${txt}</button>`;
  const filas=[
    fila('mod','Tu traducci\u00f3n modelo',nMo?`${fN(nMo)} segmentos \u00b7 va entera`:'Ninguna',(nMo?B('sel',null,'Ver',` data-id="${esc(Mo[0].id)}"`):'')+B('addMod',null,S.addMod?'Cerrar':nMo?'A\u00f1adir m\u00e1s':'A\u00f1adirla'),!nMo),
    fila('rev','Tus revisiones de este documento',Rv.length?`${Rv.length} tanda${Rv.length>1?'s':''} (${fN(Rv.reduce((a,x)=>a+x.origen.length,0))} segmentos)`:'Todav\u00eda ninguna'),
    fila('man','Manual de estilo',man?esc(manOrigen()):'Falta',B('view','manual',man?'Abrir':'Cargarlo'),!man),
    fila('nor','Normas y t\u00e9rminos aceptados',`${fN(act.length)}`,B('view','normas','Ver')),
    fila('da','Glosarios de DeepL Assistant',nDa?`${fN(nDa)} t\u00e9rminos \u00b7 van los que aparecen en la tanda`:S.ajustes.daToken?'Sin leer todav\u00eda':'Sin conectar',S.ajustes.daToken&&daPuede('names')?B('daAj','nombres',nDa?'Actualizar':'Leerlos'):B('ajPanel',null,'Ajustes de IA'),!nDa),
    fila('cit','Tus bitextos (DeepL Assistant)',daPuede('quotes')?(daPuede('lookup')?'Se buscan en cada tanda: las citas, con su traducci\u00f3n oficial, y los segmentos con sus t\u00e9rminos':'Se buscan las citas en cada tanda, con su traducci\u00f3n oficial (la consulta de t\u00e9rminos pide DeepL Assistant 7.29.0)'):S.ajustes.daToken?esc(daPorque('quotes')):'Sin conectar',(S.ajustes.daToken?B('daAj','ping','Comprobar'):'')+(daPuede('quotes')?'':B('ajPanel',null,'Ajustes de IA')),!daPuede('quotes')),
    fila('ref','Referencias y modelos de estilo',R.length?`${R.length} activa${R.length>1?'s':''}${nEst?` (${nEst} de estilo)`:''}`:'Ninguna',B('view','refs',R.length?'Ver':'A\u00f1adir')),
    fila('leg','Legacy',S.legacy?`${fN(S.legacy.n)} segmentos \u00b7 van las coincidencias y, como modelo de estilo, los pasajes alrededor de los segmentos muy parecidos`:'Sin cargar',B('view','legacy',S.legacy?'Ver':'Cargarlo'),!S.legacy)
  ].join('');
  const aviso=pend.length?`<div class="upend">${pend.length===1?'1 propuesta aprendida a\u00fan no cuenta':pend.length+' propuestas aprendidas a\u00fan no cuentan'}: la IA solo usa las que aceptas. <button class="sm pri" data-act="bulk" data-v="tal" data-k="doc" data-ids="${esc(pend.map(r=>r.id).join(','))}">Aceptar todas</button><button class="sm ghost" data-act="view" data-v="normas">Verlas una a una</button></div>`:'';
  const add=S.addMod?`<div class="uadd"><p class="note" style="margin:0 0 6px">Pega m\u00e1s traducci\u00f3n tuya de este documento: el bitexto (original TAB traducci\u00f3n), un segmento por l\u00ednea. Se a\u00f1ade a tu traducci\u00f3n modelo, delante de las tandas por traducir.</p><textarea rows="5" data-draft="add-mod" aria-label="Traducci\u00f3n modelo que a\u00f1adir" placeholder="Original TAB traducci\u00f3n"></textarea><div class="row" style="margin-top:6px">${S.flash.addMod?`<span class="note" style="color:var(--bad)">${esc(S.flash.addMod)}</span>`:''}<span class="sp"></span><button class="sm" data-act="addMod">Cancelar</button><button class="sm pri" data-act="addModOk">A\u00f1adir</button></div></div>`:'';
  return`<details class="usa"${S.usaOpen||S.addMod?' open':''}><summary data-act="usaTog"><b>Lo que usa la IA en cada tanda</b><span class="note">${nMo?`traducci\u00f3n modelo entera (${fN(nMo)})`:'<span class="mal">sin traducci\u00f3n modelo</span>'} \u00b7 ${man?'manual':'<span class="mal">sin manual</span>'} \u00b7 ${fN(act.length)} normas \u00b7 ${nDa?'DeepL Assistant':'sin DeepL Assistant'} \u00b7 ${R.length} referencia${R.length===1?'':'s'} \u00b7 ${S.legacy?'Legacy':'sin Legacy'}</span>${hb('pretrad-uses')}</summary><div class="ubody">${filas}${add}</div></details>${aviso}`;
}
/* More of the translator's own translation of this document, after it was created: new model parts right after the last
   one (or at the start), and every later batch moves down, numbers included. */
async function addModelo(){
  const d=curDoc(),mod=parseModelo(S.drafts['add-mod']);
  if(!mod.length){S.flash.addMod='Pega el bitexto: original TAB traducci\u00f3n, un segmento por l\u00ednea.';render();return}
  const T=S.tandas.slice().sort((a,b)=>a.n-b.n),Mo=T.filter(x=>x.modelo),ult=Mo[Mo.length-1];
  const desde=ult?T.indexOf(ult)+1:0,resto=T.slice(desde),parts=[];
  for(let i=0;i<mod.length;i+=120)parts.push(mod.slice(i,i+120));
  let n=ult?ult.n:0,ini=ult?ult.ini+ult.origen.length:1;
  try{
    // Move the later batches first (from the last one), so no two share a number.
    for(const x of resto.slice().reverse())await db.doc(`docs/${d.id}/tandas/${x.id}`).update({n:x.n+parts.length,ini:x.ini+mod.length});
    for(const p of parts){n++;await db.doc(`docs/${d.id}/tandas/m${Date.now().toString(36)}${n}`).set({n,ini,modelo:true,etq:0,origen:p.map(x=>x[0]),revisada:p.map(x=>x[1]),estado:'revisada'});ini+=p.length}
    await db.doc('docs/'+d.id).update({total:(d.total||0)+mod.length});
    delete S.drafts['add-mod'];S.addMod=false;S.flash.addMod='';
    flash('doc',`A\u00f1adidos ${fN(mod.length)} segmentos a tu traducci\u00f3n modelo. La IA los recibe desde la pr\u00f3xima tanda.`);
  }catch(e){S.flash.addMod='No se pudo a\u00f1adir ('+(e&&e.code||'error')+').';render()}
}
function vDoc(){
  if(!db)return`<div class="empty">${esc(S.dbMsg)}</div>`;
  if(!S.loaded)return`<div class="empty"><span class="spin"></span>${esc(S.dbMsg)}</div>`;
  if(S.creating||!S.docs.length)return vNuevo();
  const d=curDoc();if(!d)return`<div class="empty">Elige un documento: <select id="docsel" aria-label="Elegir documento"><option value="">\u2014</option>${S.docs.map(x=>`<option value="${esc(x.id)}">${esc(x.nombre)}</option>`).join('')}</select></div>`;
  const T=S.tandas,tot=T.reduce((a,t)=>a+t.origen.length,0),rev=T.reduce((a,t)=>a+(t.revisada?t.origen.length:0),0),pc=tot?Math.round(rev/tot*100):0;
  const t=selT(),mk=mkCfg(d);
  const ia=S.aiInfo.pretrad,sinClave=ia&&!ia.ok,sinClaveA=!sinClave&&S.aiInfo.pretradLearn&&!S.aiInfo.pretradLearn.ok;
  return`<section class="panel">
   <div class="dhead"><div class="dtitle">${esc(d.nombre)}</div>
    <div class="row"><select id="docsel" aria-label="Cambiar de documento">${S.docs.map(x=>`<option value="${esc(x.id)}"${x.id===S.docId?' selected':''}>${esc(x.nombre)}</option>`).join('')}</select><button class="sm" data-act="nuevo">+ Nuevo</button></div></div>
   <div class="prog"><div class="bar" role="img" aria-label="${rev} de ${tot} segmentos revisados"><i style="width:${pc}%"></i></div><span class="note"><strong style="color:var(--ink)">${fN(rev)} de ${fN(tot)}</strong> segmentos revisados (${pc} %)</span>
    <span class="sp"></span><button class="ghost sm" data-act="revisarUmbra" title="Abre el documento en UMBRA como un proyecto de revisi\u00f3n (original y tu \u00faltima versi\u00f3n de cada segmento)">Revisar en UMBRA</button>${hb('pretrad-review')}<button class="ghost sm" data-act="bajarDoc">Descargar</button><button class="ghost sm dan" data-act="borrarDoc">Borrar</button></div>
   ${S.confirm==='doc'?`<div class="confirm">\u00bfBorrar \u00ab${esc(d.nombre)}\u00bb y todas sus tandas? Las normas aprendidas se conservan.<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="siBorrarDoc">Borrar</button></div>`:''}
   ${pendAskHtml('doc')}
   <div class="sumia"><span class="slabel" style="margin:0">IA</span><span class="sumtxt">${resumenIA(d)}</span><button class="sm${S.ajOpen?' pri':''}" data-act="ajPanel" aria-expanded="${S.ajOpen?'true':'false'}">${S.ajOpen?'Cerrar ajustes':'Ajustes de IA'}</button>${hb('pretrad-privacy')}</div>
   ${sinClave?`<div class="msg err" style="margin-bottom:0">No hay ning\u00fan proveedor de IA con clave. <button class="ghost sm" data-act="umbraAjustes">A\u00f1adirlo en Ajustes \u203a Proveedores y modelos</button></div>`:sinClaveA?`<div class="msg" style="margin-bottom:0">El modelo elegido para aprender de tus revisiones no tiene clave: se usar\u00e1 otro. El\u00edgelo en \u00abAjustes de IA\u00bb.</div>`:ia&&ia.fallback?`<div class="msg" style="margin-bottom:0">El modelo elegido para pretraducir no se puede usar (sin clave o sin proveedor): se usa ${esc(nomIA('pretrad'))}.</div>`:''}
   ${S.ajOpen?`<div class="ajpanel"><div class="ajsec"><h3>Modelo y env\u00edo${hb('pretrad-models')}</h3><div class="cfg">${vAjustes()}</div></div>
    <div class="ajsec">${vMascara(d)}</div>
    <div class="ajsec">${vDA()}</div>
    <div class="ajsec"><h3>Proveedores y claves</h3><p class="note">Son los de UMBRA: los mismos para revisar y para pretraducir. <button class="sm" data-act="umbraAjustes">Abrir Ajustes \u203a Proveedores y modelos</button></p></div></div>`:''}
   ${vUsa(d)}
  </section>
  ${S.flash.doc?`<div class="msg${/no se pudo|fall\u00f3/i.test(S.flash.doc)?' err':' ok'}">${esc(S.flash.doc)}</div>`:''}
  <div class="row" style="margin:4px 0 8px"><div class="slabel" style="margin:0">Tandas del documento</div><span class="sp"></span>${mkCfg(d).on&&Masker&&T.some(x=>!x.modelo)?`<button class="sm${S.mkRev&&S.mkRev.tid==='__doc'?' pri':''}" data-act="revEtq" data-v="doc"${S.run?' disabled':''}>Revisar las etiquetas de todo el documento</button>`:''}</div>
  ${(()=>{const pre=T.filter(x=>!x.modelo&&x.borrador&&!x.lote),resto=T.filter(x=>!x.modelo&&!(x.borrador&&!x.lote)),selPre=pre.find(x=>x.id===S.sel);
   const nRev=pre.filter(x=>x.revisada).length,c=!pre.length?'':nRev===pre.length?(pre.every(x=>x.estado==='destilada')?'destilada':'revisada'):'pretraducida';
   const grp=pre.length?`<button class="tchip grp c-${c}${selPre?' on':''}" data-act="grp" aria-expanded="${S.grpOpen?'true':'false'}"><b>Pretraducidas (${pre.length}) ${S.grpOpen?'\u25b4':'\u25be'}</b><small>seg. ${pre[0].ini}\u2013${pre[pre.length-1].ini+pre[pre.length-1].origen.length-1}</small><small>${selPre?'Abierta: '+esc(etq(selPre)):nRev===pre.length?'Todas revisadas':(pre.length-nRev)+' por revisar'}</small></button>`:'';
   return`<div class="tandas">${grp}${resto.map(x=>`<button class="tchip c-${esc(x.estado)}${x.lote?' c-pretraducida':''}${x.id===S.sel?' on':''}" data-act="sel" data-id="${esc(x.id)}"><b>${esc(etq(x))}</b><small>seg. ${x.ini}\u2013${x.ini+x.origen.length-1}</small><small>${esc(estadoTxt(x))}</small></button>`).join('')}<button class="tchip add" data-act="addSeg">${S.addSeg?'Cerrar':'+ A\u00f1adir segmentos'}</button></div>
   ${S.grpOpen&&pre.length?`<div class="grplist" role="list">${pre.map(x=>`<button role="listitem" class="grow${x.id===S.sel?' on':''}" data-act="selGrp" data-id="${esc(x.id)}"><span class="dot c-${esc(x.estado)}"></span><b>${esc(etq(x))}</b><span class="note">seg. ${x.ini}\u2013${x.ini+x.origen.length-1} \u00b7 ${x.origen.length} segmentos</span><span class="est e-${esc(x.estado)}">${esc(estadoTxt(x))}</span></button>`).join('')}</div>`:''}`})()}
  ${S.addSeg?`<section class="panel">${S.flash.addSeg?`<div class="msg err">${esc(S.flash.addSeg)}</div>`:''}<h3>A\u00f1adir segmentos pendientes</h3><p class="note">Pega la siguiente parte del original. Se a\u00f1adir\u00e1 al final del documento, en tandas nuevas.</p><textarea id="as-pen" rows="7" data-draft="as-pen" placeholder="Un segmento por l\u00ednea" aria-label="Segmentos que a\u00f1adir"></textarea>
   <div class="row" style="margin-top:8px"><input type="file" accept=".txt,.tsv,text/plain" data-file="as-pen" aria-label="Cargar archivo"><label for="as-tam" style="margin:0">Segmentos por tanda</label><input type="number" id="as-tam" data-draft="as-tam" min="1" placeholder="Todos" style="width:7em"><span class="note" id="as-res">${esc(planTxt([],parsePend(S.drafts['as-pen']),S.drafts['as-tam']).replace(/^0 segmentos tuyos \u00b7 /,''))}</span><span class="sp"></span><button class="pri" data-act="addSegOk">A\u00f1adir</button></div></section>`:''}
  ${S.mkRev&&S.mkRev.tid==='__doc'?`<section class="panel">${vEtiquetas(tandaRev())}</section>`:t?vTanda(t):''}`;
}

/* The original with its quoted passages in pink (DeepL Assistant's Citas) and, under it, where they come from. */
function celdaCita(t,i,o){
  const Q=(t.citas||{})[i];if(!Q||!Q.length)return esc(o);
  const f=new Uint8Array(o.length);for(const q of Q)for(const[a,z]of q.sp||[])for(let k=Math.max(0,a);k<Math.min(o.length,z);k++)f[k]=1;
  let h='',k=0;while(k<o.length){let e=k;while(e<o.length&&f[e]===f[k])e++;h+=f[k]?`<mark class="cita">${esc(o.slice(k,e))}</mark>`:esc(o.slice(k,e));k=e}
  return`${h}<details class="cita"><summary>Cita${Q.length>1?'s':''} de tus bitextos (${Q.length})</summary>${Q.map(q=>`<div class="citaq"><b>${esc(q.b)}</b> <span class="note">${q.sh} % reutilizado</span><div>${esc(q.t)}</div></div>`).join('')}</details>`;
}
function tabla(t,cols){
  const AV=cols.includes('bor')?avisosDe(t):null,solo=AV&&S.soloAv&&S.soloAv[t.id];
  const rows=t.origen.map((o,i)=>{
    const b=t.borrador?.[i]||'',r=t.revisada?.[i]||'',chg=t.revisada&&t.borrador&&clean(b)!==clean(r),av=AV&&AV[i]||[];
    if(solo&&!av.length)return'';
    const marca=av.length?`<details class="aviso"><summary title="${esc(av.map(a=>a.msg).join('\n'))}">\u26a0 ${av.length} aviso${av.length>1?'s':''}</summary><ul>${av.map(a=>`<li><b>${esc(CONTROLES[a.cod])}:</b> ${esc(a.msg)} <button class="ghost sm" data-act="silenciar" data-v="${a.cod}" title="Deja de comprobar \u00ab${esc(CONTROLES[a.cod])}\u00bb en todas las tandas">No avisar m\u00e1s de esto</button></li>`).join('')}</ul></details>`:'';
    return`<tr class="${chg?'chg':''}${t.borrador&&!b&&!t.modelo?' miss':''}${av.length?' av':''}"><td class="num">${t.ini+i}</td><td>${celdaCita(t,i,o)}</td>${cols.includes('bor')?`<td class="bor">${b?bordHtml(t,i,b):'<em>(falta)</em>'}${marca}</td>`:''}${cols.includes('rev')?`<td class="rev">${esc(r)}</td>`:''}</tr>`;
  }).join('');
  const nA=AV?AV.flat().length:0,nS=AV?AV.filter(a=>a.length).length:0;
  const cab=AV&&!t.modelo&&nA?`<div class="tools ctl"><span><b>\u26a0 ${nA} aviso${nA>1?'s':''}</b> en ${nS} segmento${nS>1?'s':''} <span class="note">(comprobaci\u00f3n autom\u00e1tica, sin IA)</span></span>${nA?`<label style="margin:0;font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" data-soloav="${esc(t.id)}"${solo?' checked':''}> Solo con avisos</label>${t.revisada?'':`<button class="sm" data-act="corregirAv" data-id="${esc(t.id)}"${S.run||!sample?' disabled':''} title="Env\u00eda solo esos segmentos y sus avisos; gasta tokens">Pedir a la IA que corrija solo los segmentos con avisos</button>`}`:''}</div>`:'';
  return`${cab}<div class="scroll"><table class="bt stack"><thead><tr><th>N\u00ba</th><th>Original</th>${cols.includes('bor')?'<th>Pretraducci\u00f3n</th>':''}${cols.includes('rev')?`<th>${t.modelo?'Tu traducci\u00f3n':'Tu revisi\u00f3n'}</th>`:''}</tr></thead><tbody>${rows}</tbody></table></div>`;
}

function paso(n,cls,titulo,estado,acts,cuerpo){
  return`<section class="step s${n} ${cls}"><div class="shead"><span class="n">${cls==='done'?'\u2713':n}</span><h3>${titulo}</h3>${estado?`<span class="st">${estado}</span>`:''}${acts?`<div class="acts">${acts}</div>`:''}</div>${cuerpo&&cls!=='fut'?`<div class="sbody">${cuerpo}</div>`:''}</section>`;
}
const runLine=t=>S.run&&S.run.tid===t?`<div class="running"><span><span class="spin"></span><span id="runmsg">${esc(S.run.msg)}</span></span><button class="sm" data-act="stop">Detener</button></div>`:'';

function vTanda(t){
  const fin=t.ini+t.origen.length-1,busy=!!S.run,idx=S.tandas.indexOf(t),sig=S.tandas[idx+1];
  const props0=reglasDeTanda(t),props=props0.filter(r=>r.estado==='propuesta'||r.estado==='activa'),pend=props.filter(r=>r.estado==='propuesta');
  const nDesc=props0.filter(r=>r.estado==='rechazada').length;
  const desc=nDesc?`<p class="note">${nDesc} propuesta${nDesc>1?'s':''} de esta tanda descartada${nDesc>1?'s':''}: ya no se muestra${nDesc>1?'n':''} aqu\u00ed. <button class="ghost sm" data-act="verDesc">Ver en Normas \u203a Descartadas</button></p>`:'';
  const vio=x=>x.resumenMk||S.enviado['apr-'+x.id]?`<p class="note" style="margin:4px 0">La IA solo vio las etiquetas ({NP1}, {PAIS2}\u2026); tu navegador las cambia por los nombres al mostrarte el resumen y las propuestas.</p><details class="box"><summary>Ver lo que vio la IA (enmascarado)</summary>${x.resumenMk?`<div class="notas">${esc(x.resumenMk)}</div>`:''}${S.enviado['apr-'+x.id]?`<pre class="man">${esc(S.enviado['apr-'+x.id])}</pre>`:'<p class="note">El texto completo enviado solo se conserva mientras no recargues la p\u00e1gina.</p>'}</details>`:'';
  const desp=S.tandas.slice(idx+1),nDesp=desp.reduce((a,x)=>a+x.origen.length,0),corriendo=S.run&&S.run.tid===t.id;
  const head=`<div class="thead"><h2>${esc(etq(t))}</h2><span class="rng">segmentos ${t.ini} a ${fin} \u00b7 ${t.origen.length} segmentos</span><span class="est e-${t.modelo?'modelo':esc(t.estado)}">${esc(estadoTxt(t))}</span><span class="sp"></span>${t.modelo?`<button class="ghost sm dan" data-act="borrarTanda" data-id="${esc(t.id)}"${corriendo?' disabled title="Espera a que termine o detenla"':''}>Borrar esta parte</button>`:barraTanda(t,busy,corriendo)}</div>
   ${S.confirm==='tanda:'+t.id?`<div style="padding:0 20px"><div class="confirm"><span>\u00bfBorrar ${t.modelo?'esta parte de tu traducci\u00f3n modelo':'\u00ab'+esc(etq(t))+'\u00bb'} (segmentos ${t.ini}\u2013${fin})?${t.borrador||t.revisada?' Se pierden tambi\u00e9n su pretraducci\u00f3n'+(t.revisada?' y tu revisi\u00f3n':'')+'.':''}${t.lote?' Su env\u00edo diferido se dejar\u00e1 de esperar.':''} Las normas que ya hayas aprendido de ella se conservan. Las tandas siguientes se renumeran.${reglasDeTanda(t).some(r=>r.estado==='propuesta')?'<label class="row" style="gap:8px;margin:6px 0 0;font-weight:400"><input type="checkbox" id="del-props"> Quitar tambi\u00e9n sus propuestas sin decidir</label>':''}</span><span class="sp"></span><button data-act="noConf">Cancelar</button>${desp.length?`<button class="dan" data-act="siBorrarTanda" data-id="${esc(t.id)}" data-v="todas">Borrar esta y ${desp.length>1?'las '+desp.length+' siguientes':'la siguiente'} (${fN(t.origen.length+nDesp)} segmentos)</button>`:''}<button class="pri" data-act="siBorrarTanda" data-id="${esc(t.id)}">Borrar solo esta</button></div></div>`:''}`;
  const fl=vFugas(t.id)+(S.flash[t.id]?`<div style="padding:0 20px"><div class="msg${/falt|revisa|no se|fall|rechaz|no encuentro|no coincide|desactivado|recarga/i.test(S.flash[t.id])?'':' ok'}">${esc(S.flash[t.id])}</div></div>`:'');
  const foot=sig?`<div class="tfoot"><button class="pri" data-act="sel" data-id="${esc(sig.id)}">Ir a ${esc(etq(sig))} \u2192</button></div>`:'';
  if(t.modelo){
    const body=`<p class="note" style="margin-top:0">Esta parte es tuya. La IA la imita como primer modelo de estilo y terminolog\u00eda en todas las tandas de este documento. Tambi\u00e9n puede analizarla para proponerte normas y t\u00e9rminos para el manual: es la operaci\u00f3n que m\u00e1s tokens gasta, as\u00ed que basta con hacerla una vez por documento, en una sola parte.</p>
     ${runLine(t.id)}
     ${t.aprendida?`${aprendido(t)}${vio(t)}${pend.length?barraSel(pend.map(r=>r.id),t.id):''}${props.length?`<div class="cards">${props.map(card).join('')}</div>`:''}${desc}`:''}
     <details class="box"><summary>Ver tu traducci\u00f3n (${t.origen.length} segmentos)</summary><div>${tabla(t,['rev'])}</div></details>`;
    const Mo=S.tandas.filter(x=>x.modelo),pag=Mo.length>1?`<div class="mpag"><span class="note">Tu traducci\u00f3n modelo est\u00e1 en ${Mo.length} partes:</span>${Mo.map(x=>`<button class="sm${x.id===t.id?' pri':''}" data-act="sel" data-id="${esc(x.id)}">${x.ini}\u2013${x.ini+x.origen.length-1}</button>`).join('')}</div>`:'';
    return`<section class="tanda">${head}${pag}${fl}${paso(1,t.aprendida?'done':'',t.aprendida?'Lo que la IA ha aprendido de tu traducci\u00f3n':'Aprender de tu traducci\u00f3n',t.aprendida?(pend.length?pend.length+' propuestas por decidir':'Analizada'):'Opcional',`<button class="${t.aprendida?'':'pri'}" data-act="aprModelo" data-id="${esc(t.id)}"${busy||!sample?' disabled':''}>${t.aprendida?'Volver a analizar':'Aprender de mi traducci\u00f3n'}</button><span class="note">con ${btnModelo('pretradLearn')}</span>`,body)}${foot}</section>`;
  }
  const previas=S.tandas.filter(x=>!x.modelo&&x.n<t.n&&!x.revisada);
  const falt=t.borrador?t.borrador.filter(x=>!x).length:0;
  const nCambios=t.revisada&&t.borrador?t.revisada.filter((r,i)=>clean(r)!==clean(t.borrador[i])).length:0;
  const nRefs=refsActivas().length,mkOn=mkCfg(curDoc()).on;
  // paso 1
  const c1=t.borrador?'done':'';
  const a1=t.lote?'':`${falt?`<button class="pri" data-act="faltan" data-id="${esc(t.id)}"${busy?' disabled':''}>Completar los ${falt} que faltan</button>`:''}<button class="${t.borrador?'':'pri'}" data-act="pretrad" data-id="${esc(t.id)}"${busy||!sample?' disabled':''}>${t.existente?(t.borrador?'Volver a adaptar':'Adaptar al estilo'):t.borrador?'Volver a pretraducir':'Pretraducir esta tanda'}</button>${!t.borrador&&!t.existente?`<button class="ghost" data-act="adpAbrir" data-id="${esc(t.id)}" aria-expanded="${S.adp===t.id?'true':'false'}">Adaptar una traducci\u00f3n existente\u2026</button>`:''}${mkCfg(curDoc()).on&&Masker?`<button data-act="revEtq" data-id="${esc(t.id)}"${busy?' disabled':''}>Revisar etiquetas</button>`:''}${!t.borrador&&siguientesLibres(t).length&&!S.cola?`<button class="ghost" data-act="serie" data-id="${esc(t.id)}" aria-expanded="${S.serie===t.id?'true':'false'}"${busy||!sample?' disabled':''}>Esta y las siguientes\u2026</button>`:''}`;
  const b1=`${vAdaptar(t)}${previas.length&&!t.borrador?`<div class="msg">${previas.map(etq).join(', ')} a\u00fan no ${previas.length>1?'tienen':'tiene'} tu revisi\u00f3n: esta tanda se pretraducir\u00e1 sin lo que aprendas de ${previas.length>1?'ellas':'ella'}.</div>`:''}

   ${S.serie===t.id&&!S.cola?(()=>{const L=siguientesLibres(t),mx=Math.min(10,L.length+1),v=Math.min(mx,+S.drafts['serie-n']||Math.min(3,mx));return`<div class="confirm neutro"><label for="serie-n" style="margin:0">Pretraducir seguidas</label><select id="serie-n" data-draft="serie-n">${Array.from({length:mx-1},(_,i)=>i+2).map(n=>`<option value="${n}"${n===v?' selected':''}>${n} tandas</option>`).join('')}</select><span class="note">Esta y las siguientes, una tras otra; el principio del env\u00edo, com\u00fan a todas, se aprovecha de la cach\u00e9 del proveedor. Estas tandas no aprovechar\u00e1n lo que aprendas al revisar las anteriores.</span><span class="sp"></span><button data-act="serie" data-v="no">Cancelar</button><button class="pri" data-act="serie" data-v="ok" data-id="${esc(t.id)}">Empezar</button></div>`})():''}
   ${S.cola&&S.cola.doc===S.docId?`<div class="msg">Serie en marcha: ${S.cola.ids.length?`despu\u00e9s de esta, ${S.cola.ids.length} tanda${S.cola.ids.length>1?'s':''} m\u00e1s`:'es la \u00faltima'}. <button class="sm" data-act="serie" data-v="parar">Parar la serie</button></div>`:''}
   ${S.confirm==='pre:'+t.id?`<div class="confirm">\u00bfVolver a pretraducir? Se sustituir\u00e1 el borrador actual${t.revisada?' (tu revisi\u00f3n se conserva)':''} y se gastar\u00e1n tokens otra vez${t.tokEnv?' (la vez anterior, unos '+fN(t.tokEnv)+' de entrada)':''}.<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="pretrad" data-id="${esc(t.id)}">Pretraducir de nuevo</button></div>`:''}
   ${t.lote?`<div class="running"><span><span class="spin"></span>En cola (env\u00edo diferido) desde las ${esc(new Date(t.lote.creado).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'}))}${t.lote.visto?' \u00b7 \u00faltima comprobaci\u00f3n, '+esc(new Date(t.lote.visto).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'})):''}</span><button class="sm" data-act="loteMirar">Comprobar ahora</button><button class="sm dan" data-act="loteOlvidar" data-id="${esc(t.id)}">Dejar de esperar</button></div>`:''}
   ${runLine(t.id)}
   ${t.borrador?`   ${S.daAsk===t.id?`<div class="card" style="margin:8px 0"><b>C\u00f3digo de enlace de DeepL Assistant</b><p class="note" style="margin:0">Est\u00e1 en DeepL Assistant \u203a Ajustes \u203a IA \u203a Pretraducciones de Claude (\u00abCopiar el c\u00f3digo\u00bb). Solo hay que pegarlo una vez.</p><div class="row"><input type="text" data-draft="da-token" placeholder="XXXX-XXXX-XXXX" aria-label="C\u00f3digo de enlace" style="flex:1;min-width:160px"><button class="pri sm" data-act="daToken" data-id="${esc(t.id)}">Guardar y enviar</button><button class="sm" data-act="daNo">Cancelar</button></div></div>`:''}
   ${pendAvisoHtml(t)}${pendAskHtml(t.id)}
   ${tabla(t,t.revisada?['bor','rev']:['bor'])}
   ${t.revisada&&nCambios?`<p class="note">Los segmentos que cambiaste est\u00e1n marcados en \u00e1mbar.</p>`:''}
   ${t.notas?`<details class="box" open><summary>Notas de la pretraducci\u00f3n</summary><div class="notas">${esc(t.notas)}</div>${t.notasMk?`<p class="note" style="margin:6px 0 0">La IA escribi\u00f3 estas notas con etiquetas; tu navegador las cambia por los nombres para que se puedan leer.</p><details class="box"><summary>Ver las notas tal como las escribi\u00f3 la IA</summary><div class="notas">${esc(t.notasMk)}</div></details>`:''}</details>`:''}
   ${S.enviado[t.id]?`<details class="box"${S.verEnv===t.id?' open':''}><summary>Ver lo que se envi\u00f3 a la IA${S.enviado[t.id].includes('# ENMASCARAMIENTO')?' (enmascarado)':''}${S.comprobado&&S.comprobado[t.id]?' \u00b7 comprobado: ning\u00fan nombre oculto a la vista':''}</summary>${desglose((S.enviadoPartes||{})[t.id])}<pre class="man">${esc(S.enviado[t.id])}</pre></details>`:''}`:''}`;
  const enRev=S.mkRev&&S.mkRev.tid===t.id;
  const e1=t.borrador?(falt?`Faltan ${falt}`:'Hecha'):t.lote?'En cola':'Pendiente';
  // paso 2
  const c2=t.revisada?'done':!t.borrador&&t.lote?'fut':'';
  const b2=`${t.revisada?`<p class="note" style="margin-top:0">Revisi\u00f3n guardada: cambiaste ${nCambios} de ${t.origen.length} segmentos. Ya cuenta como modelo para las tandas siguientes.</p><details class="box"${S.flash['rev:'+t.id]?' open':''}><summary>Pegar otra versi\u00f3n de tu revisi\u00f3n</summary><div>`:'<p class="note" style="margin-top:0">Pega aqu\u00ed tu versi\u00f3n revisada en DeepL: el bitexto (original TAB traducci\u00f3n) o solo la columna en espa\u00f1ol, una l\u00ednea por segmento. Al guardarla pasa a formar parte del modelo de este documento, sin gastar tokens.</p>'}
   ${S.ajustes.daToken?`<div class="tools"><button class="sm" data-act="daTraer" data-id="${esc(t.id)}"${daPuede('pull')&&!busy?'':` disabled title="${esc(daPorque('pull'))}"`}>Traer mi revisi\u00f3n de DeepL Assistant</button><span class="note">${daPuede('pull')?'DeepL Assistant guarda tu revisi\u00f3n cuando copias la traducci\u00f3n en DeepL.':esc(daPorque('pull'))}</span></div>`:''}
   <textarea rows="7" data-draft="rev-${esc(t.id)}" aria-label="Revisi\u00f3n de ${esc(etq(t))}" placeholder="Pega aqu\u00ed tu versi\u00f3n revisada\u2026"></textarea>
   ${S.flash['rev:'+t.id]?`<div class="msg err" style="margin:8px 0 0">${esc(S.flash['rev:'+t.id])}</div>`:''}
   <div class="row" style="margin-top:8px"><button class="pri" data-act="guardarRev" data-id="${esc(t.id)}"${busy?' disabled':''}>Guardar revisi\u00f3n</button></div>${t.revisada?'</div></details>':''}`;
  const b2x=()=>b2+(S.etqAviso&&S.etqAviso.tid===t.id?b2b:'');
  const av=S.etqAviso&&S.etqAviso.tid===t.id?S.etqAviso:null;
  const b2p=av&&av.prop&&av.prop.length?`<div class="msg" style="margin-top:8px"><strong>En tu traducci\u00f3n he encontrado ${av.prop.length===1?'la forma espa\u00f1ola de 1 etiqueta':`las formas espa\u00f1olas de ${av.prop.length} etiquetas`}</strong> (sin IA). Quedan por confirmar en la tabla de etiquetas:<br>${av.prop.map(x=>'\u2022 '+esc(x.tag+' '+x.orig+' \u2192 '+x.v)).join('<br>')}<div class="row" style="margin-top:6px"><button class="sm pri" data-act="revEtq" data-v="doc">Confirmarlas en la tabla</button><button class="sm ghost" data-act="etqAviso">Entendido</button></div></div>`:'';
  const b2b=!av||!av.hechos.length&&!av.dudas.length?b2p:b2p+`<div class="msg ok" style="margin-top:8px"><strong>De tu revisi\u00f3n he aprendido ${av.hechos.length} forma${av.hechos.length===1?'':'s'} espa\u00f1ola${av.hechos.length===1?'':'s'} de etiquetas</strong>${av.hechos.length?' (con su art\u00edculo, g\u00e9nero y n\u00famero), ya aplicadas a todo el documento y guardadas en tu glosario de etiquetas:<br>'+av.hechos.map(x=>'\u2022 '+esc(x)).join('<br>'):'.'}${av.dudas.length?`<br><span class="note">No lo tengo claro en: ${av.dudas.map(esc).join('; ')}. Corr\u00edgelas t\u00fa en la lista de etiquetas.</span>`:''}<div class="row" style="margin-top:6px">${S.etqDeshacer?'<button class="sm" data-act="etqAviso" data-v="deshacer">Deshacer</button>':''}<button class="sm ghost" data-act="etqAviso">Entendido</button></div>${mkFixBar()}</div>`;
  const e2=t.revisada?(t.borrador?`${nCambios} cambios`:'Guardada'):!t.borrador?'Opcional':'Pendiente';
  // paso 3
  const c3=!t.revisada?'fut':(t.estado==='destilada'&&!pend.length)?'done':'';
  const b3=`${runLine(t.id)}${t.resumen?`<div class="notas">${esc(t.resumen)}</div>${vio(t)}`:(t.estado==='destilada'?'':'<p class="note" style="margin-top:0">Opcional. La IA compara tu revisi\u00f3n con su borrador y te propone normas y t\u00e9rminos para el manual. Gasta tokens; tu revisi\u00f3n ya est\u00e1 guardada como modelo aunque no lo hagas.</p>')}
   ${t.revisada&&t.estado==='revisada'?(()=>{const n=cambiosDe(t,null).ch.length,V=sinAprender();return(n<3?`<p class="note">Solo has cambiado ${n} segmento${n===1?'':'s'}: quiz\u00e1 convenga esperar a la siguiente tanda y aprender de las dos juntas.</p>`:'')+(V.length>1&&V.includes(t)?`<p class="note">Hay ${V.length} tandas revisadas sin aprender: puedes aprender de todas en una sola llamada.</p>`:'')})():''}
   ${(t.contradicciones||[]).length?`<div class="msg"><strong>Entradas del manual que tu revisi\u00f3n contradice:</strong><br>${t.contradicciones.map((c,k)=>`\u2022 ${esc(c.entrada)}: ${esc(c.motivo)} <button class="ghost sm" data-act="abrirEntrada" data-id="${esc(t.id)}" data-v="${k}">Abrir en el manual</button>`).join('<br>')}</div>`:''}
   ${props.length?`<p class="note">Decide qu\u00e9 entra en el manual. Lo que aceptes se aplicar\u00e1 desde la pr\u00f3xima tanda.</p>${barraSel(pend.map(r=>r.id),t.id)}<div class="cards">${props.map(card).join('')}</div>`:''}${desc}`;
  const e3=!t.revisada?'Despu\u00e9s de tu revisi\u00f3n':t.estado!=='destilada'?'Opcional':pend.length?`${pend.length} por decidir`:'Hecho';
  const a3=t.revisada&&t.estado==='revisada'?`<div class="row" style="margin-bottom:8px"><button class="pri" data-act="destilar" data-id="${esc(t.id)}"${busy||!sample?' disabled':''}>Aprender de la revisi\u00f3n</button><span class="note">con ${btnModelo('pretradLearn')}</span>${(()=>{const V=sinAprender();return V.length>1&&V.includes(t)?`<button data-act="destilarVarias"${busy||!sample?' disabled':''}>Aprender de ${V.length===2?'las tandas '+V[0].n+' y '+V[1].n:'las tandas '+V[0].n+' a '+V[V.length-1].n}</button>`:''})()}</div>`:'';
  // The three steps of a batch are tabs: the one that comes next is open; what each holds is as before.
  const cur=+((S.tabT||{})[t.id])||(!t.borrador?(t.existente||S.adp===t.id||t.lote?1:1):!t.revisada?1:t.estado==='revisada'?3:3);
  const TT=[[1,'Pretraducci\u00f3n',e1,c1],[2,t.borrador?'Tu revisi\u00f3n':'Tu traducci\u00f3n',e2,c2],[3,'Aprender',e3,c3]];
  const cuerpo=enRev?vEtiquetas(t):cur===2?(c2==='fut'?'<p class="note">Primero, espera a que llegue la pretraducci\u00f3n.</p>':b2x()):cur===3?(c3==='fut'?`<div class="futmsg"><b>Primero guarda tu revisi\u00f3n.</b> Despu\u00e9s, la IA la compara con su borrador y te propone normas y t\u00e9rminos para el manual (opcional, gasta tokens). <button class="sm pri" data-act="tabT" data-id="${esc(t.id)}" data-v="2">Ir a Tu revisi\u00f3n</button></div>`:a3+b3):b1;
  const tabsT=enRev?'':`<div class="ttabs" role="tablist">${TT.map(([n,l,e,c])=>`<button class="ttab${cur===n?' on':''}${c==='done'?' done':''}${c==='fut'?' fut':''}" role="tab" aria-selected="${cur===n}" data-act="tabT" data-id="${esc(t.id)}" data-v="${n}"><span class="tn">${c==='done'?'\u2713':n}</span>${l}<small>${esc(e)}</small></button>`).join('')}</div>`;
  return`<section class="tanda">${head}${estadoEnvio(t)}${fl}${tabsT}<div class="tbody">${cuerpo}</div>${foot}</section>`;
}

function vNuevo(){
  const dr=k=>S.drafts[k]||'';
  const mod=parseModelo(dr('n-mod')),pen=parsePend(dr('n-pen'));
  return`<h2>Nuevo documento</h2><p class="sub">Pega lo que ya llevas traducido y el resto del original. La app lo divide en tandas y te acompa\u00f1a tanda a tanda.</p>
  ${S.flash.nuevo?`<div class="msg err">${esc(S.flash.nuevo)}</div>`:''}
  ${S.ajustes.daToken?`<div class="row" style="margin:0 0 8px"><button data-act="daEncargo"${daPuede('encargo')?'':` title="${esc(daPorque('encargo'))}"`}>Traer el encargo de DeepL Assistant</button><span class="note">${S.daCortes&&cortesDA(pen)?esc('Encargo \u00ab'+S.daCortes.name+'\u00bb: '+S.daCortes.cuts.length+(S.daCortes.cuts.length===1?' bloque':' bloques')+', con los mismos cortes que en DeepL Assistant.'):'Trae el nombre, el original y los bloques del encargo abierto en DeepL Assistant.'}</span></div>`:''}
  <label for="n-nom">Nombre del documento</label><input type="text" id="n-nom" data-draft="n-nom" style="width:100%" placeholder="Por ejemplo, signatura y t\u00edtulo del documento">
  <div class="grid2"><div><label for="n-mod">Tu traducci\u00f3n ya hecha (opcional)</label><textarea id="n-mod" rows="9" data-draft="n-mod" placeholder="Bitexto: original TAB traducci\u00f3n, un segmento por l\u00ednea"></textarea><div class="row"><input type="file" accept=".txt,.tsv,text/plain" data-file="n-mod" aria-label="Cargar archivo de tu traducci\u00f3n"></div></div>
  <div><label for="n-pen">Segmentos pendientes del original</label><textarea id="n-pen" rows="9" data-draft="n-pen" placeholder="Un segmento por l\u00ednea"></textarea><div class="row"><input type="file" accept=".txt,.tsv,text/plain" data-file="n-pen" aria-label="Cargar archivo del original"></div></div></div>
  <div class="row" style="margin-top:12px"><label for="n-tam" style="margin:0">Segmentos por tanda</label><input type="number" id="n-tam" data-draft="n-tam" min="1" placeholder="Todos" style="width:7em"${S.drafts['n-crec']?' disabled':''}>
  <label style="margin:0;font-weight:400;display:flex;gap:6px;align-items:center;min-height:36px"><input type="checkbox" id="n-crec"${S.drafts['n-crec']?' checked':''}> Tandas crecientes (dos de 15 y el resto de 40)</label>
  <span class="note" id="n-res">${esc(planTxt(mod,pen,tamNuevo()))}</span></div>
  <label style="display:flex;gap:8px;align-items:center;font-weight:400;min-height:44px"><input type="checkbox" id="n-mask"${S.drafts['n-mask']===false?'':' checked'}> Ocultar los nombres antes de enviarlos a la IA (podr\u00e1s cambiarlo despu\u00e9s)</label>${S.drafts['n-mask']===false?`<div class="msg err" style="margin:0 0 8px">Sin enmascarar: a la IA llegar\u00e1 el texto real de este documento. Hazlo solo con textos ya publicados.</div>`:''}
  ${S.confirm==='nomask-new'?`<div class="confirm">\u00bfCrear el documento sin enmascarar? A la IA llegar\u00e1 su texto real, con todos los nombres.<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="crearSinMascara">Crear sin enmascarar</button></div>`:''}
  <div class="row" style="margin-top:8px"><button class="pri" data-act="crear">Crear documento</button>${S.docs.length?'<button data-act="cancelNuevo">Cancelar</button>':''}</div>`;
}

function card(r){
  const tl={norma:'Norma',preferencia:'Preferencia posible',termino:'T\u00e9rmino'}[r.tipo]||r.tipo;
  if(S.editRule===r.id)return`<div class="card${S.avisoRegla&&S.avisoRegla.id===r.id?' hot':''}"><div class="t"><span class="tag ${esc(r.tipo)}">${tl}</span></div>${S.avisoRegla&&S.avisoRegla.id===r.id?`<div class="msg">${esc(S.avisoRegla.txt)}</div>`:''}
   ${r.tipo==='termino'?`<input type="text" data-draft="er-en" aria-label="Ingl\u00e9s" placeholder="Ingl\u00e9s"><input type="text" data-draft="er-es" aria-label="Espa\u00f1ol" placeholder="Espa\u00f1ol"><textarea rows="2" data-draft="er-nota" aria-label="Nota"></textarea>`:`<input type="text" data-draft="er-tit" aria-label="T\u00edtulo"><textarea rows="8" data-draft="er-txt" aria-label="Texto de la norma"></textarea>`}
   <div class="row"><button class="pri" data-act="guardarRegla" data-id="${esc(r.id)}">Guardar</button><button data-act="cancelRegla">Cancelar</button></div></div>`;
  const veces=(r.apariciones||1)>1?`<span class="tag">vista ${r.apariciones} veces</span>`:'';
  const body=r.tipo==='termino'?`<div class="txt"><strong>${esc(r.en)}</strong> \u2192 ${esc(r.es)}${r.nota?'\n'+esc(r.nota):''}</div>`:`<div class="txt">${md(r.texto)}</div>`;
  let acts='';
  if(r.estado==='propuesta')acts=r.tipo==='termino'?`<button class="pri" data-act="acTerm" data-id="${esc(r.id)}">A\u00f1adir al glosario</button>`:`<button class="pri" data-act="acNorma" data-id="${esc(r.id)}">A\u00f1adir como norma</button><button data-act="acPref" data-id="${esc(r.id)}">Solo como preferencia</button>`;
  else if(r.estado==='activa'&&r.tipo==='preferencia')acts=`<button class="${(r.apariciones||1)>=3?'pri':''}" data-act="acNorma" data-id="${esc(r.id)}">Convertir en norma</button>${(r.apariciones||1)>=3?'<span class="note">Vista 3 veces o m\u00e1s: conviene que sea norma.</span>':''}`;
  else if(r.estado==='rechazada')acts=`<button data-act="reabrir" data-id="${esc(r.id)}">Recuperar</button>`;
  if(r.estado==='rechazada')return`<div class="card"${S.selR.has(r.id)?' style="outline:2px solid var(--pri)"':''}><div class="t"><input type="checkbox" data-selr="${esc(r.id)}"${S.selR.has(r.id)?' checked':''} aria-label="Seleccionar" style="width:20px;height:20px;margin:0;align-self:center"><span class="tag ${esc(r.tipo)}">${tl}</span><h3 style="font-size:17px">${esc(r.titulo||r.en||'')}</h3></div>${body}
   <div class="note">${esc(origenTxt(r))}</div>
   <div class="row">${acts}<button class="dan" data-act="vetar" data-id="${esc(r.id)}" title="Desaparece de la lista y la IA no la vuelve a proponer">Borrar definitivamente</button></div></div>`;
  const sel=S.selR.has(r.id);
  return`<div class="card${r.estado==='propuesta'?' prop':''}"${sel?' style="outline:2px solid var(--pri)"':''}><div class="t"><input type="checkbox" data-selr="${esc(r.id)}"${sel?' checked':''} aria-label="Seleccionar" style="width:20px;height:20px;margin:0;align-self:center"><span class="tag ${esc(r.tipo)}">${r.codigo?esc(r.codigo):tl}</span><h3 style="font-size:17px">${esc(r.titulo||r.en||'')}</h3>${veces}</div>${body}
   <div class="note">${esc(origenTxt(r))}</div>
   <div class="row">${acts}<button data-act="editRegla" data-id="${esc(r.id)}">Editar</button>${r.estado!=='rechazada'?`<button class="dan" data-act="rechazar" data-id="${esc(r.id)}">${r.estado==='propuesta'?'Descartar':'Quitar del manual'}</button>`:`<button class="dan" data-act="borrarRegla" data-id="${esc(r.id)}">Borrar</button>`}</div></div>`;
}

function barraSel(ids,key,modo){
  const sel=ids.filter(id=>S.selR.has(id)),all=ids.length&&sel.length===ids.length;
  if(!ids.length)return'';
  const sj=esc(sel.join(','));
  if(modo==='rech')return`<div class="row" style="position:sticky;top:0;z-index:2;background:var(--surf);padding:8px 0;border-bottom:1px solid var(--line)">
   <button data-act="selTodo" data-ids="${esc(ids.join(','))}">${all?'Quitar la selecci\u00f3n':'Seleccionar todas ('+ids.length+')'}</button>
   ${sel.length?`<span class="note">${sel.length} seleccionada${sel.length>1?'s':''}</span><button data-act="bulk" data-v="reabrir" data-k="${esc(key)}" data-ids="${sj}">Recuperar</button><button class="dan" data-act="bulk" data-v="vetar" data-k="${esc(key)}" data-ids="${sj}">Borrar definitivamente</button>`:'<span class="note">Marca las casillas para recuperar o borrar varias a la vez.</span>'}
   <span class="sp"></span><button class="dan" data-act="vetarTodas">Borrar definitivamente todas (${ids.length})</button>
  </div>${S.confirm==='vetarTodas'?`<div class="confirm">\u00bfBorrar definitivamente las ${ids.length} descartadas? Dejar\u00e1s de verlas, pero la IA seguir\u00e1 sin volver a proponerlas.<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="dan" data-act="bulk" data-v="vetar" data-k="${esc(key)}" data-ids="${esc(ids.join(','))}">Borrarlas</button></div>`:''}`;
  return`<div class="row" style="position:sticky;top:0;z-index:2;background:var(--surf);padding:8px 0;border-bottom:1px solid var(--line)">
   <button data-act="selTodo" data-ids="${esc(ids.join(','))}">${all?'Quitar la selecci\u00f3n':'Seleccionar todas ('+ids.length+')'}</button>
   ${sel.length?`<span class="note">${sel.length} seleccionada${sel.length>1?'s':''}</span>
   <button class="pri" data-act="bulk" data-v="norma" data-k="${esc(key)}" data-ids="${esc(sel.join(','))}">A\u00f1adir como normas</button>
   <button data-act="bulk" data-v="pref" data-k="${esc(key)}" data-ids="${esc(sel.join(','))}">Solo como preferencias</button>
   <button class="dan" data-act="bulk" data-v="rechazar" data-k="${esc(key)}" data-ids="${esc(sel.join(','))}">Descartar</button>
   <button class="dan" data-act="bulk" data-v="vetar" data-k="${esc(key)}" data-ids="${esc(sel.join(','))}" title="No se guardan en Descartadas y la IA no las vuelve a proponer">Borrar definitivamente</button>
   <span class="note">Los t\u00e9rminos seleccionados van al glosario.</span>`:'<span class="note">Marca las casillas para decidir varias a la vez.</span>'}
  </div>`;
}
/* Borrar definitivamente: la propuesta deja de verse, pero su t\u00edtulo se sigue enviando como \u00abdescartada\u00bb para que la IA no la repita. */
const VETO={estado:'vetada',texto:'',segmentos:[],refuerzos:[],nota:''};
async function bulk(accion,ids,key){
  const L=ids.map(id=>S.reglas.find(r=>r.id===id)).filter(Boolean),now=Date.now();
  let base=+codigoSig().slice(1),n=0;
  try{
    for(const r of L){
      let data=null;
      if(accion==='norma'){
        if(r.tipo==='termino'){if(r.estado!=='activa')data={estado:'activa',fAcept:now}}
        else if(!(r.tipo==='norma'&&r.estado==='activa'))data={tipo:'norma',estado:'activa',codigo:r.codigo||('N'+(base++)),fAcept:now};
      }else if(accion==='tal'){if(r.estado!=='activa')data=r.tipo==='norma'?{estado:'activa',codigo:r.codigo||('N'+(base++)),fAcept:now}:{estado:'activa',fAcept:now}}
      else if(accion==='pref'){if(r.tipo!=='termino'&&r.estado!=='activa')data={tipo:'preferencia',estado:'activa',fAcept:now}}
      else if(accion==='rechazar'){if(r.estado!=='rechazada')data={estado:'rechazada'}}
      else if(accion==='reabrir'){if(r.estado==='rechazada')data={estado:'propuesta'}}
      else if(accion==='vetar')data=VETO;
      if(data){await db.doc('reglas/'+r.id).update(data);n++}
    }
    for(const id of ids)S.selR.delete(id);
    if(S.confirm==='vetarTodas')S.confirm=null;
    if(accion==='tal')flash(key,`Aceptada${n===1?'':'s'} ${n} propuesta${n===1?'':'s'}: la IA ${n===1?'la usa':'las usa'} desde la pr\u00f3xima tanda.`);else flash(key,n?`${n} cambio${n>1?'s':''} aplicado${n>1?'s':''}.`:'No hab\u00eda nada que cambiar en las seleccionadas.');
  }catch(e){flash(key,`Se aplicaron ${n} cambios y luego fall\u00f3 uno (${e&&e.code||'error'}). Vuelve a intentarlo con las que quedan.`)}
}

const nVet=()=>S.reglas.filter(r=>r.estado==='vetada').length;
function vNormas(){
  // Two piles, as an inbox: what is waiting for you and what you accepted (of one type or all); the discarded ones and
  // \u00abConsolidar\u00bb (it spends tokens) under M\u00e1s. The old filters (norma, termino, preferencia) still work as types.
  const TIPOS=[['','Todas'],['norma','Normas'],['termino','T\u00e9rminos'],['preferencia','Preferencias posibles']];
  const tipoF=['norma','termino','preferencia'].includes(S.filtro)?S.filtro:S.filtro==='aceptadas'?'':null;
  const filt=r=>S.filtro==='propuesta'?r.estado==='propuesta':S.filtro==='rechazada'?r.estado==='rechazada':r.estado==='activa'&&(!tipoF||r.tipo===tipoF);
  const n=k=>S.reglas.filter(r=>k==='propuesta'?r.estado==='propuesta':k==='rechazada'?r.estado==='rechazada':r.estado==='activa'&&(!k||k==='aceptadas'||r.tipo===k)).length;
  const F=[['propuesta','Por decidir'],['aceptadas','Aceptadas']];
  const onF=k=>k==='aceptadas'?tipoF!=null:S.filtro===k;
  const L=S.reglas.filter(filt).slice().reverse();
  return`<h2>Lo aprendido de tus revisiones</h2><p class="sub">Las normas, los t\u00e9rminos y las preferencias que aceptas se a\u00f1aden al manual que la IA usa en cada tanda. Las descartadas no se vuelven a proponer.</p>
  <div class="row">${F.map(([k,l])=>`<button class="${onF(k)?'pri':''}" data-act="filtro" data-v="${k}">${l} (${n(k)})</button>`).join('')}${tipoF!=null?`<span class="sp"></span><label class="field" style="margin:0"><span>Tipo</span><select id="nm-tipo" aria-label="Tipo">${TIPOS.map(([k,l])=>`<option value="${k||'aceptadas'}"${(tipoF||'')===k?' selected':''}>${l} (${n(k||'aceptadas')})</option>`).join('')}</select></label>`:''}</div>
  ${S.filtro==='rechazada'?`<p class="note">Puedes recuperarlas o borrarlas definitivamente. Las borradas definitivamente desaparecen de aqu\u00ed, pero la IA sigue sin volver a proponerlas${nVet()?` (llevas ${nVet()}; puedes olvidarlas en la pesta\u00f1a Datos)`:''}.</p>`:''}
  ${S.flash.normas?`<div class="msg">${esc(S.flash.normas)}</div>`:''}
  ${(()=>{const P3=S.reglas.filter(r=>r.estado==='activa'&&r.tipo==='preferencia'&&(r.apariciones||1)>=3);return P3.length?`<div class="msg">${P3.length===1?'Una preferencia se ha':P3.length+' preferencias se han'} visto 3 veces o m\u00e1s: conviene convertirla${P3.length>1?'s':''} en norma (${P3.map(r=>'\u00ab'+esc(r.titulo||'')+'\u00bb').join(', ')}). <button class="sm" data-act="filtro" data-v="preferencia">Verlas</button></div>`:''})()}
  <details class="box"${S.filtro==='rechazada'||S.run&&S.run.tid==='normas'?' open':''}><summary>M\u00e1s</summary><div class="row"><button class="sm${S.filtro==='rechazada'?' pri':''}" data-act="filtro" data-v="rechazada">Descartadas (${n('rechazada')})</button><button class="sm" data-act="consolidar"${S.run||!sample?' disabled':''} title="La IA busca duplicados y contradicciones entre tus normas y preferencias activas; gasta tokens">Consolidar normas</button><span class="note">Consolidar busca duplicados y contradicciones (con IA); t\u00fa decides cada cambio.</span></div></details>
  ${runLine('normas')}${vConsol()}
  ${barraSel(L.filter(r=>S.editRule!==r.id).map(r=>r.id),'normas',S.filtro==='rechazada'?'rech':'')}
  ${L.length?`<div class="cards">${L.map(card).join('')}</div>`:'<p class="empty">No hay nada en este apartado todav\u00eda.</p>'}`;
}

function manOrigen(){const m=S.manualMeta||{};return S.manualBase==null?'Sin manual todav\u00eda':m.origen===DPL_ORIGEN?'Manual importado de DeepL Assistant'+(m.fechaOrigen?' (del '+dplFecha(m.fechaOrigen)+')':''):'Manual del proyecto (editado aqu\u00ed)'}
function vManual(){
  const nb=S.reglas.filter(r=>r.estado==='activa');
  const c=k=>nb.filter(r=>r.tipo===k).length;
  if(S.editMan)return`<h2>Editar el manual base</h2><p class="sub">Es tu manual: el que cargaste o importaste de DeepL Assistant. Lo que aceptas en Pretraducir se a\u00f1ade aparte, al final.</p>
   ${S.flash.man?`<div class="msg">${esc(S.flash.man)}</div>`:''}<textarea rows="28" data-draft="man" aria-label="Manual base"></textarea>
   <div class="row" style="margin-top:8px"><button class="pri" data-act="guardarMan">Guardar</button><button data-act="cancelMan">Cancelar</button></div>`;
  return`<h2>El manual que usa la IA</h2>
  <p class="sub">${manOrigen()} + ${c('norma')} normas, ${c('termino')} t\u00e9rminos y ${c('preferencia')} preferencias aprendidas en tus revisiones.</p>
  ${S.flash.man?`<div class="msg">${esc(S.flash.man)}</div>`:''}
  <div class="row"><button class="pri" data-act="bajarMan">Descargar .md</button><button data-act="copiarMan">Copiar</button><button data-act="editMan">Editar el manual base</button></div>
  ${S.manualBase==null?'<div class="msg">Todav\u00eda no hay manual: carga aqu\u00ed abajo tu Manual_de_estilo_y_terminologia.md (o la copia o el paquete de DeepL Assistant), pega su texto con \u00abEditar el manual base\u00bb o importa en Datos una copia de Pretraducciones. Se guarda en este navegador; UMBRA no lo publica.</div>':''}
  <p class="note">Si quieres usarlo tambi\u00e9n en el chat del proyecto, desc\u00e1rgalo y sustituye all\u00ed Manual_de_estilo_y_terminologia.md.</p>
  ${vDpl()}
  <pre class="man">${esc(manualEfectivo())}</pre>`;
}

function vMascara(d){
  if(!Masker)return'<p class="note">El m\u00f3dulo de enmascaramiento no se ha podido cargar.</p>';
  const c=mkCfg(d),on=c.on,kt='mk-terms-'+d.id,ks='mk-skip-'+d.id,pr=presetDe(c),mr=modoRevisar(c);
  if(S.drafts[kt]==null)S.drafts[kt]=c.terms;
  if(S.drafts[ks]==null)S.drafts[ks]=c.skip;
  const P=S.mkPrev&&S.mkPrev.doc===d.id;
  const rad=(v,t,n)=>`<label style="margin:0;font-weight:400;display:flex;gap:8px;align-items:flex-start;min-height:36px"><input type="radio" name="mk-preset" data-mkpreset="${v}"${pr===v?' checked':''}><span>${t}${n?`<br><span class="note">${n}</span>`:''}</span></label>`;
  return`<div class="mkbox"><h3>Enmascaramiento</h3>
  <p class="note">Se ocultan los nombres del texto que traduces y de tus revisiones: La IA solo ve etiquetas como {PAIS1}, {PER2} o {PAIS1g} (un gentilicio), y al recibir la traducci\u00f3n la app repone las formas espa\u00f1olas. Tus referencias, tus modelos de estilo y las coincidencias de Legacy se env\u00edan tal cual. El enmascaramiento oculta nombres, no el contenido: La IA sigue leyendo de qu\u00e9 trata el texto.</p>
  ${S.confirm==='mkoff'?`<div class="confirm">\u00bfDesactivar el enmascaramiento de \u00ab${esc(d.nombre)}\u00bb? A partir de ahora la IA recibir\u00e1 el texto real de este documento y de tus revisiones, con todos los nombres. Hazlo solo con textos ya publicados.<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="mkOffOk">Desactivar</button></div>`:''}
  <div class="row"><button class="${on?'':'pri'}" data-act="mkTog">${on?'Desactivar':'Activar para este documento'}</button><button data-act="mkPrev">${P?'Cerrar las etiquetas':'Ver las etiquetas del documento'}</button></div>
  <label>Qu\u00e9 se oculta</label>
  <div style="display:grid;gap:4px">${rad('nombres','Solo nombres','Personas, organizaciones, pa\u00edses y sus gentilicios, lugares y otros nombres propios.')}${rad('cifras','Nombres y cifras','Adem\u00e1s, cifras, fechas, signaturas y direcciones.')}${rad('custom','Personalizado','')}</div>
  ${pr==='custom'?`<div class="row">${Masker.CATS.map(k=>`<label style="margin:0;font-weight:400;display:flex;gap:6px;align-items:center;min-height:36px;padding-right:8px"><input type="checkbox" data-mkcat="${k}"${c.cats.includes(k)?' checked':''}> ${esc(Masker.CAT_ES[k])}</label>`).join('')}</div>`:''}
  <label for="mk-revisar">Antes de enviar cada tanda, ense\u00f1arme las etiquetas</label>
  <select id="mk-revisar"><option value="nuevo"${mr==='nuevo'?' selected':''}>Solo si hay algo nuevo que decidir</option><option value="siempre"${mr==='siempre'?' selected':''}>Siempre</option><option value="nunca"${mr==='nunca'?' selected':''}>Nunca (la comprobaci\u00f3n final sigue)</option></select>
  <details class="box" style="margin-top:10px"><summary>Listas avanzadas</summary>
  <div class="grid2"><div><label for="mk-terms">T\u00e9rminos propios que enmascarar (ingl\u00e9s = espa\u00f1ol, uno por l\u00ednea)</label><textarea id="mk-terms" rows="4" data-draft="${kt}" placeholder="Project Phoenix = Proyecto F\u00e9nix"></textarea></div>
  <div><label for="mk-skip">No enmascarar nunca (una forma por l\u00ednea)</label><textarea id="mk-skip" rows="4" data-draft="${ks}" placeholder="General Assembly"></textarea></div></div>
  <div class="row" style="margin-top:8px"><button data-act="mkSave">Guardar las listas</button><span class="note">Lo normal es gestionarlo todo desde la tabla de etiquetas, que guarda sola.</span></div></details>
  ${P?'':mkFixBar()}
  ${P?vEtiquetas(null):''}
  </div>`;
}
/* ---------- Revisi\u00f3n del enmascaramiento antes de enviar ---------- */
const reForma=f=>new RegExp('(?<![\\p{L}\\p{N}])'+String(f).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','gu');
const cuentaEn=f=>S.tandas.filter(t=>t.borrador&&!t.revisada&&!t.borradorMk).reduce((a,t)=>a+t.borrador.reduce((b,x)=>b+((String(x).match(reForma(f))||[]).length),0),0);
function mkFixBar(){const x=S.mkFix;if(!x||!x.pares.length)return'';const n=x.pares.reduce((a,p)=>a+p.n,0);return`<div class="confirm" style="background:var(--s2t);border-color:var(--s2)"><span>${x.pares.length===1?`\u00ab${esc(x.pares[0].viejo)}\u00bb aparece ${n} ${n>1?'veces':'vez'}`:`Las formas antiguas de ${x.pares.length} etiquetas aparecen ${n} veces`} en pretraducciones que a\u00fan no has revisado. \u00bfLas cambio tambi\u00e9n ah\u00ed${x.pares.length===1?` por \u00ab${esc(x.pares[0].nuevo)}\u00bb`:''}?</span><span class="sp"></span><button class="sm" data-act="mkFix" data-v="no">No</button><button class="sm pri" data-act="mkFix" data-v="si">Corregirlas</button></div>`}
async function mkFixAplicar(){
  const x=S.mkFix;S.mkFix=null;if(!x)return;let n=0;
  try{for(const t of S.tandas.filter(t=>t.borrador&&!t.revisada&&!t.borradorMk)){let k=0;const b=t.borrador.map(s=>{let r=String(s);for(const p of x.pares)r=r.replace(reForma(p.viejo),()=>{k++;return p.nuevo});return r});if(k){await db.doc(tp(t)).update({borrador:b});n+=k}}
    flash('doc',`Corregidas ${n} apariciones en las pretraducciones.`)}catch(e){flash('doc','No se pudieron corregir las pretraducciones.')}
}
function mkFixDe(pares){const L=pares.filter(p=>p.viejo&&p.nuevo&&p.viejo!==p.nuevo).map(p=>({...p,n:cuentaEn(p.viejo)})).filter(p=>p.n);S.mkFix=L.length?{pares:L}:null;if(L.length)S.forceRender=true}
/* Tabla de etiquetas: tipo, original y forma espa\u00f1ola editables; eliminar. */
const TIPOS_ETQ=['NP','ORG','ORGANO','PAIS','LUGAR','PER','CARGO','NUM','FECHA','SIMB','URL','X'];
/* Con art\u00edculo, el art\u00edculo ya dice el g\u00e9nero y el n\u00famero; sin \u00e9l, se dicen. */
const GRAM_TXT={el:'el',la:'la',los:'los',las:'las','0ms':'sin art., m. sg.','0fs':'sin art., f. sg.','0mp':'sin art., m. pl.','0fp':'sin art., f. pl.','0s':'sin art., sg.','0p':'sin art., pl.'};
/* Art\u00edculo, g\u00e9nero y n\u00famero: lo deducido (y de d\u00f3nde) o lo que elijas t\u00fa. */
function selGram(e){
  if(['NUM','FECHA','SIMB','URL','PER'].includes(e.cat))return'<span class="note">\u2014</span>';
  const x=e.gram,mio=x&&x.src==='t\u00fa',auto=x&&!mio?Masker.gramCodigo(x):'';
  return`<select data-mkgram="${esc(JSON.stringify(e.forms))}" aria-label="Art\u00edculo, g\u00e9nero y n\u00famero de ${esc(e.orig)}" class="${x?'':'gram-no'}"><option value="">${x&&!mio?'Auto: '+esc(GRAM_TXT[auto]||auto):'Auto: sin datos'}</option>${Masker.GRAM_CODES.map(c=>`<option value="${c}"${mio&&Masker.gramCodigo(x)===c?' selected':''}>${esc(GRAM_TXT[c])}</option>`).join('')}</select>`;
}
/* Segmentos del documento en que aparece una etiqueta, con su texto real resaltado (en el original y en tu traducci\u00f3n). */
function apariciones(M,tag,max){
  const mia=x=>Masker.tagBase(x)===tag,hay=m=>(m.match(Masker.tagRe())||[]).some(mia),out=[];let n=0;
  const hl=(m,lang)=>esc(m).replace(Masker.tagRe(),all=>{const r=M.unmask(all,lang);return mia(all)?`<mark class="tkhl">${esc(r)}</mark>`:esc(r)});
  for(const t of S.tandas)t.origen.forEach((o,i)=>{const m=M.mask(o,'en');if(!hay(m))return;n++;if(out.length>=max)return;
    const es=(t.revisada&&t.revisada[i])||(t.borrador&&t.borrador[i])||'',me=es?M.mask(es,'es'):'';
    out.push(`<div class="apar"><span class="num">${t.ini+i}</span><div><div>${hl(m,'en')}</div>${es?`<div class="es">${hay(me)?hl(me,'es'):esc(es)}${t.revisada&&t.revisada[i]?'':' <span class="note">(pretraducci\u00f3n)</span>'}</div>`:''}</div></div>`)});
  return n?out.join('')+(n>out.length?`<p class="note">Y ${n-out.length} segmentos m\u00e1s.</p>`:''):'<p class="note">No aparece en los segmentos del documento (puede venir de tu revisi\u00f3n o de una referencia).</p>';
}
const NO_NOMBRE=Masker?Masker.NO_NOMBRE:new Set();
const CAT_COL={NP:'pri',PER:'s2',NUM:'s1',FECHA:'s1',SIMB:'mute',URL:'mute',PAIS:'s3',LUGAR:'s3',ORG:'pri',ORGANO:'pri',CARGO:'s2',X:'ink'};
/* ---------- Comprobaci\u00f3n final antes de enviar ----------
   Solo en lo que se oculta (los segmentos, el contexto, tu parte revisada, lo aprendido y las listas de normas):
   Legacy, las referencias y los modelos de estilo se env\u00edan siempre tal cual. */
const PARTE_TXT={segmentos:'los segmentos que se traducen',contexto:'el contexto que sigue',revisada:'tu parte revisada',aprendido:'lo aprendido del manual',listas:'la lista de normas',daTerminos:'los t\u00e9rminos de tus glosarios',comillas:'las frases entre comillas sin fuente'};
function fugasEnvio(partes,M){
  const out=[];if(!M||!partes)return out;
  for(const k of Object.keys(PARTE_TXT)){const txt=partes[k];if(!txt)continue;
    for(const f of M.fugas(txt)){const ini=txt.lastIndexOf('\n',f.pos)+1,lin=txt.slice(ini,ini+40),m=/^(?:<<<(\d+)>>>|(\d+)\t|\[(\d+)\])/.exec(lin);
      out.push({forma:f.forma,tag:f.tag,parte:k,seg:m?+(m[1]||m[2]||m[3]):null})}}
  return out;
}
/* Si algo se escapa, no se env\u00eda: se avisa con qu\u00e9 nombre, d\u00f3nde, y dos salidas. */
function pararPorFugas(key,F,seguir){S.run=null;S.fugas={key,lista:F,seguir};S.forceRender=true;render()}
function vFugas(key){
  const x=S.fugas;if(!x||x.key!==key)return'';
  const por=new Map();for(const f of x.lista){const k=f.forma;if(!por.has(k))por.set(k,[]);por.get(k).push(f)}
  return`<div style="padding:0 20px"><div class="msg"><strong>No he enviado nada: ${por.size===1?'un nombre oculto sigue':por.size+' nombres ocultos siguen'} a la vista.</strong><br>${[...por].map(([k,L])=>`\u2022 \u00ab${esc(k)}\u00bb en ${[...new Set(L.map(f=>PARTE_TXT[f.parte]+(f.seg?' (seg. '+f.seg+')':'')))].join(', ')}`).join('<br>')}<div class="row" style="margin-top:8px"><button class="pri sm" data-act="fugaMask">Enmascararlo${por.size>1?'s':''} y enviar</button><button class="sm" data-act="fugaEnviar">Enviar de todos modos</button><button class="sm ghost" data-act="fugaNo">Cancelar</button></div></div></div>`;
}
async function fugaMask(){
  const x=S.fugas;if(!x)return;S.fugas=null;
  // Se ocultan como formas cortas sueltas: as\u00ed no se rompe el nombre largo del que salen.
  const c=mkCfg(curDoc()),ya=new Set((c.cortos||[]).map(f=>f.toLowerCase())),nuevos=[...new Set(x.lista.map(f=>f.forma))].filter(f=>!ya.has(f.toLowerCase()));
  const skip=String(c.skip||'').split('\n').filter(l=>l.trim()&&!nuevos.some(f=>f.toLowerCase()===l.trim().toLowerCase())).join('\n');
  if(nuevos.length)await mkCambiar({cortos:[...(c.cortos||[]),...nuevos],skip});
  x.seguir(false);
}
/* La tanda de la pantalla de etiquetas: una de verdad o, para \u00abtodo el documento\u00bb, una hecha con todas (sin las partes
   que son tu propia traducci\u00f3n), con el n\u00famero real de cada segmento. */
function tandaRev(){
  if(!S.mkRev)return null;
  if(S.mkRev.tid!=='__doc')return S.tandas.find(x=>x.id===S.mkRev.tid)||null;
  const T=S.tandas.filter(x=>!x.modelo).sort((a,b)=>a.n-b.n);
  return{id:'__doc',n:0,todo:true,ini:T.length?T[0].ini:1,origen:T.flatMap(x=>x.origen),nums:T.flatMap(x=>x.origen.map((_,i)=>x.ini+i)),borrador:null};
}
/* Antes de ense\u00f1ar las etiquetas: lo que se pueda resolver con tus datos se resuelve solo. Dice si hay algo que decidir. */
async function prepararEtq(t,solo){
  await daEtiquetas().catch(()=>{});
  S.etq={};S.etqGrp={};S.etqBorr=new Set();S.etqMarca=null;S.etqOrden=new Map();S.mkRevM=await getMasker(true);
  const idxs=t.origen.map((_,i)=>i).filter(i=>!solo||!(t.borrador&&t.borrador[i]));
  const enT=M=>{const u=new Set();for(const i of idxs)for(const m of M.mask(t.origen[i],'en').matchAll(Masker.tagRe()))u.add(Masker.tagBase(m[0]));return M.list().filter(e=>u.has(e.tag))};
  try{await resolverLocal(S.mkRevM,enT(S.mkRevM))}catch(e){}
  glosCasos().catch(()=>{});
  const M=S.mkRevM,c2=mkCfg(curDoc()),low=new Set(idxs.flatMap(i=>t.origen[i].match(/\b\p{Ll}[\p{L}\u2019'\-]+/gu)||[]));
  return{pend:enT(M).some(e=>{const o=origenEtq(e,c2);return o.pend||o.baja}),pos:idxs.some(i=>posiblesDe(M.mask(t.origen[i],'en'),low).length),fug:idxs.some(i=>M.fugas(M.mask(t.origen[i],'en')).length)};
}
/* \u00abRevisar etiquetas\u00bb: la misma pantalla, sin enviar nada. Para una tanda o para todo el documento ('__doc'). */
async function revisarEtiquetas(tid){
  const c=mkCfg(curDoc());if(!c.on||!Masker)return;
  S.mkRev={tid,solo:false,revisar:true};S.mkSel='';
  const t=tandaRev();if(!t){S.mkRev=null;return}
  S.mkRev=null;render();
  await prepararEtq(t,false);
  S.mkRev={tid,solo:false,revisar:true};S.mkSel='';render();resolverDA().catch(()=>{});
}
async function iniciarPretrad(t,solo){
  const c=mkCfg(curDoc());
  if(!c.on||!Masker)return pretraducir(t,solo);
  const r=await prepararEtq(t,solo),modo=modoRevisar(mkCfg(curDoc()));
  if(modo==='siempre'||(modo==='nuevo'&&(r.pend||r.pos||r.fug))){S.mkRev={tid:t.id,solo};S.mkSel='';render();resolverDA().catch(()=>{});return}
  await consolidarAuto().catch(()=>{});
  if(modo==='nuevo')(S.notaEnvio||(S.notaEnvio={}))[t.id]='Sin etiquetas nuevas que decidir: enviada sin revisi\u00f3n (puedes verlas con \u00abRevisar etiquetas\u00bb).';
  pretraducir(t,solo);
}
/* ---------- Traducir las etiquetas sin forma espa\u00f1ola ----------
   Fuera de la app solo sale la lista de nombres sueltos, sin etiquetas ni frases y desordenada: qu\u00e9 etiqueta es
   cada nombre se queda aqu\u00ed. Orden: tu glosario de etiquetas y tus datos (sin IA), DeepL Assistant y, para lo
   que quede, una consulta aparte a la IA con nombres de relleno. */
const glosGram=()=>({...(S.glosGram||{})});
const glosOver=()=>{const o={};for(const[k,v]of Object.entries(S.glosEtq||{}))if(v)o[k]=v;return o};
/* El glosario se busca en min\u00fasculas, pero cada nombre se ense\u00f1a como aparece en el original (\u00abNorthern Coast Forces\u00bb):
   esa forma se guarda aparte (o) al a\u00f1adirlo y, para los que ya estaban, se recupera de los textos cuando aparecen. */
const glosO=()=>{const o={},e=S.glosEtq||{};for(const[k,v]of Object.entries(S.glosOrig||{}))if(e[k]&&v)o[k]=v;return o};
function casoDe(k){
  k=String(k||'').toLowerCase();if(!k)return'';const c=[],add=x=>{x=String(x||'');if(x&&x.toLowerCase()===k&&x!==k)c.push(x)};
  for(const M of[S.mkRevM,S.mkPrevM])if(M)try{for(const e of M.list())for(const f of(e.todas||e.forms||[]))add(f)}catch{}
  const enTxt=(txt,low=txt.toLowerCase())=>{if(low.length!==txt.length)return;
    for(let i=low.indexOf(k);i>=0&&c.length<6;i=low.indexOf(k,i+1))if(!/[\p{L}\p{N}]/u.test(txt[i-1]||'')&&!/[\p{L}\p{N}]/u.test(txt[i+k.length]||''))add(txt.slice(i,i+k.length))};
  // Si no est\u00e1 en el documento abierto: en tus referencias y en Legacy (solo se lee aqu\u00ed; no sale de la app).
  if(!c.length)enTxt(S.tandas.map(t=>t.origen.join('\n')).join('\n'));
  if(!c.length)for(const r of S.refs||[]){enTxt(String(r.contenido||''));if(c.length)break}
  if(!c.length&&S.legacy)try{for(const i of buscarIdx(k,8,'en'))enTxt(S.legacy.en[i])}catch{}
  // Tambi\u00e9n lo que marcas en DeepL Assistant y los nombres de tus glosarios de all\u00ed.
  if(!c.length)for(const x of S.daTags||[]){const t=String(x.term||'');add(t);add(t.replace(/\u2019/g,"'"));add(t.replace(/'/g,'\u2019'))}
  if(!c.length)for(const x of S.nombresDA||[])add(x);
  if(!c.length&&S.glosTodos)enTxt(S.glosTodos,S.glosTodosLow);
  // Mejor la forma de may\u00fasculas y min\u00fasculas que la escrita toda en may\u00fasculas (un titular); las siglas no tienen otra.
  return c.find(x=>x!==x.toUpperCase())||c[0]||'';
}
const glosVis=k=>(S.glosOrig||{})[k]||casoDe(k)||k;
/* Para los nombres que se guardaron solo en min\u00fasculas (antes de la 4 de diciembre) y no salen en el documento abierto:
   se buscan una vez en el original de todos tus documentos. Solo se lee aqu\u00ed; nada sale de la app. */
async function glosCasosTodos(){
  if(S.glosTodosP)return S.glosTodosP;
  return S.glosTodosP=(async()=>{
    const falta=()=>Object.keys(S.glosEtq||{}).filter(k=>!(S.glosOrig||{})[k]&&!casoDe(k));
    if(!falta().length)return;
    const T=[];for(const d of S.docs||[])try{const ts=await db.collection(`docs/${d.id}/tandas`).get();for(const x of ts.docs){const t=x.data();T.push((t.origen||[]).join('\n'))}}catch{}
    S.glosTodos=T.join('\n');S.glosTodosLow=S.glosTodos.toLowerCase();await glosCasos();render();
  })();
}
/* Los nombres del glosario que aparecen en el documento abierto y a\u00fan no tienen su forma original guardada. */
async function glosCasos(){
  const o={...(S.glosOrig||{})};let n=0;
  for(const k of Object.keys(S.glosEtq||{}))if(!o[k]){const x=casoDe(k);if(x){o[k]=x;n++}}
  if(!n)return;S.glosOrig=o;try{await db.doc('config/glosEtq').set({o:glosO(),e:S.glosEtq||{},g:S.glosGram||{},fecha:Date.now()})}catch{}
}
async function glosGuardar(pares){
  const e={...(S.glosEtq||{})},o={...(S.glosOrig||{})};let n=0;
  for(const[f,v]of pares){const k=String(f||'').trim().toLowerCase(),x=String(v||'').trim();if(!k||!x)continue;
    if(!o[k]){const c=String(f).trim()!==k?String(f).trim():casoDe(k);if(c){o[k]=c;if(e[k]===x)n++}}
    if(e[k]===x)continue;e[k]=x;n++}
  S.glosOrig=o;if(!n)return;S.glosEtq=e;try{await db.doc('config/glosEtq').set({o:glosO(),e,g:S.glosGram||{},fecha:Date.now()})}catch{}
}
const ES_CONN=new Set('de del la las los el y e para sobre contra en a al por con'.split(' '));
const ES_LEAD=new Set('el la los las del al en por para con sin sobre seg\u00fan desde hasta tras ante entre adem\u00e1s asimismo tambi\u00e9n este esta estos estas ese esa su sus un una unos unas que como cuando si y o pero no se le lo a ya hoy'.split(' '));
const capsN=s=>(String(s).match(/(?:^|[\s\-])\p{Lu}/gu)||[]).length;
/* Las formas espa\u00f1olas posibles de un nombre en una frase: tramos de palabras con may\u00fascula, con \u00abde\u00bb, \u00abdel\u00bb, \u00aby\u00bb\u2026 dentro. */
function tramosEs(t){
  const out=new Set(),W=String(t).match(/[\p{L}\p{M}\p{N}\u2019'\-.]+/gu)||[];
  const cap=w=>/^\p{Lu}/u.test(w)&&!ES_LEAD.has(w.toLowerCase());
  for(let i=0;i<W.length;i++){
    if(!cap(W[i]))continue;
    for(let j=i;j<W.length&&j<i+9;j++){
      const w=W[j];if(!(cap(w)||(/^\p{Lu}/u.test(w)&&j>i)||ES_CONN.has(w.toLowerCase())))break;
      if(cap(w))out.add(W.slice(i,j+1).join(' ').replace(/[.,;:]+$/,''));
    }
  }
  return out;
}
/* Lee en las traducciones de pares que contienen el nombre la forma espa\u00f1ola que m\u00e1s se repite. */
function leerEs(orig,pares){
  if(!pares.length)return null;
  const cnt=new Map(),oTok=new Set(String(orig).toLowerCase().split(/[\s\-]+/).filter(w=>w.length>3));
  for(const p of pares){
    const c=tramosEs(p.es);
    if(p.es.includes(orig))c.add(orig);
    for(const x of c)cnt.set(x,(cnt.get(x)||0)+1);
  }
  if(!cnt.size)return null;
  const oc=capsN(orig);let best=null,bs=-1e9;
  for(const[c,n]of cnt){
    const comp=c.toLowerCase().split(/[\s\-]+/).some(w=>oTok.has(w))?2:0;
    const sc=n*10-Math.abs(capsN(c)-oc)*3+comp+Math.min(c.length,60)/100;
    if(sc>bs){bs=sc;best={es:c,n}}
  }
  best.de=pares.length;best.alta=best.n>=2&&best.n/pares.length>=0.5;
  return best;
}
const reNombre=o=>new RegExp('(?<![\\p{L}\\p{N}])'+String(o).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','iu');
/* Pares ingl\u00e9s-espa\u00f1ol de tus datos con el nombre: tus revisiones de este documento, tus referencias y Legacy. */
function paresCon(orig,max){
  const re=reNombre(orig),out=[],vistos=new Set();
  const add=(en,es,de)=>{if(!es||out.length>=max||!re.test(en))return;const k=es.slice(0,200);if(vistos.has(k))return;vistos.add(k);out.push({en,es,de})};
  for(const d of S.tandas)if(d.revisada)d.origen.forEach((o,i)=>add(o,d.revisada[i],'tus revisiones'));
  const TMs=[...refsActivas().filter(r=>r.tipo==='bitexto').map(r=>({nom:r.nombre,tm:refData(r).tm})),...(S.legacy?[{nom:'Legacy',tm:S.legacy}]:[])];
  for(const m of TMs){if(out.length>=max)break;for(const i of buscarIdx(orig,max,'en',m.tm))add(m.tm.en[i],m.tm.es[i],m.nom)}
  return out;
}
async function mkCambiar(data){
  const d=curDoc(),c={...mkCfg(d),...data};
  try{await db.doc('docs/'+d.id).update({mask:c})}catch(e){flash(S.mkRev&&S.mkRev.tid||'doc','No se pudo guardar el cambio.');return}
  const prev=S.mkPrev&&S.mkPrev.doc===d.id;S.mkRevM=await getMasker(true,c);S.mkPrevM=S.mkRevM;S.mkPrev=prev?{doc:d.id,list:S.mkRevM.list()}:null;
  if(c.on)try{const n=await resyncBorradores(null,S.mkRevM);if(n)flash('doc',n===1?'Actualizado 1 segmento de las pretraducciones con la forma nueva.':`Actualizados ${n} segmentos de las pretraducciones con las formas nuevas.`)}catch(e){}
  S.forceRender=true;render();   // se repinta aunque el cursor est\u00e9 en un recuadro: render() lo devuelve a su sitio
}
/* ---------- Pantalla de etiquetas: una sola, para la tanda (antes de enviar) y para el documento ----------
   Solo ense\u00f1a lo que hay que decidir: lo pendiente arriba; lo resuelto solo, con su origen; lo dem\u00e1s, plegado. */
const PRESETS={nombres:['PER','ORG','ORGANO','PAIS','LUGAR','NP'],cifras:['PER','ORG','ORGANO','PAIS','LUGAR','NP','NUM','FECHA','SIMB','URL']};
const presetDe=c=>c.preset||(['nombres','cifras'].find(p=>PRESETS[p].length===c.cats.length&&PRESETS[p].every(k=>c.cats.includes(k)))||'custom');
const modoRevisar=c=>c.revisar||(c.review===false?'nunca':'nuevo');
const mapaDe=L=>Object.fromEntries((Array.isArray(L)?L:[]).map(x=>[x.f,x.v]));
const SIN_ART=['PER','NUM','FECHA','SIMB','URL'];
/* De d\u00f3nde sale la forma espa\u00f1ola de una etiqueta, y si est\u00e1 pendiente o por confirmar. */
function origenEtq(e,c){
  const F=(e.forms||[]).map(f=>f.toLowerCase()),ov=mapaDe(c.over),da=daDe(e);
  if(da&&da.es)return{src:da.marked?'la marcaste en DeepL Assistant':'el glosario de la app en DeepL Assistant',da:true};
  if(da&&e.unk)return{pend:true,src:'marcada en DeepL Assistant, sin forma espa\u00f1ola'};
  if(F.some(f=>ov[f]))return{src:'t\u00fa'};
  const a=(c.auto||[]).find(x=>F.includes(x.f));
  if(a)return{src:a.src||'autom\u00e1tico',baja:!!a.baja,auto:true,nueva:!!(S.autoNuevas&&F.some(f=>S.autoNuevas.has(f)))};
  if(F.some(f=>(S.glosEtq||{})[f]))return{src:'tu glosario de etiquetas'};
  if(e.unk&&(c.luego||[]).some(f=>F.includes(f)))return{pend:true,luego:true,src:'para despu\u00e9s: la pretraducci\u00f3n deja el original'};
  if(e.unk)return{pend:true,src:'sin forma espa\u00f1ola'};
  if(e.cat==='NUM'||e.cat==='FECHA')return{src:'la app la escribe en espa\u00f1ol'};
  if(e.cat==='SIMB'||e.cat==='URL')return{src:'se deja igual'};
  if(e.cat==='PER')return{src:'nombre de persona: igual'};
  if(e.soloEs)return{src:'solo en tu traducci\u00f3n'};
  return{src:e.user?'tu lista de t\u00e9rminos':e.auto?'detectado en el texto':'diccionario de nombres'};
}
const valorEs=e=>e.unk?'':((e.gram&&e.gram.a&&!SIN_ART.includes(e.cat)?e.gram.a+' ':'')+(e.es||''));
/* Palabras con may\u00fascula sin enmascarar que no empiezan frase: posibles nombres que se escapan. */
function esPosible(w,antes,low){return!(/(^|[.!?:;]\s*["\u201c\u2018(]?)\s*$/.test(antes)||NO_NOMBRE.has(w)||low.has(w.toLowerCase())||(S.lexico&&S.lexico.en.has(w.toLowerCase()))||/(?:ese|ian|ean|ish)$/.test(w))}
function posiblesDe(m,low){const out=[];m=m.replace(Masker.tagRe(),'X');for(const x of m.matchAll(/\p{Lu}[\p{L}\p{M}\u2019'\-]{2,}/gu)){const antes=m.slice(0,x.index).replace(Masker.tagRe(),'X');if(esPosible(x[0],antes,low))out.push(x[0])}return out}

/* 3.1 Resolver antes de preguntar. Tu glosario ya se aplica solo; aqu\u00ed, tus revisiones, tus referencias y Legacy (sin IA). */
async function resolverLocal(M,ents){
  const c=mkCfg(curDoc()),ya=new Set([...(c.auto||[]).map(x=>x.f),...(c.over||[]).map(x=>x.f)]),nuevos=[];
  for(const e of ents){
    if(!e.unk)continue;const F=e.forms.map(f=>f.toLowerCase());if(F.some(f=>ya.has(f)))continue;
    // Los nombres de tus glosarios de DeepL Assistant (si permites leerlos): un t\u00e9rmino del glosario es seguro.
    const g=S.nombresDAmap&&(S.nombresDAmap.get(e.orig.toLowerCase())||F.map(f=>S.nombresDAmap.get(f)).find(Boolean));
    if(g){for(const f of F){nuevos.push({f,v:g.e,src:`DeepL Assistant: glosario \u00ab${g.w||'?'}\u00bb`,baja:false});ya.add(f)}continue}
    const P=paresCon(e.orig,30),r=leerEs(e.orig,P);if(!r)continue;
    const src=[...new Set(P.map(p=>p.de))].join(', ')+` \u00b7 en ${r.n} de ${r.de} frase${r.de>1?'s':''}`;
    for(const f of F){nuevos.push({f,v:r.es,src,baja:!r.alta});ya.add(f)}
  }
  if(!nuevos.length)return 0;
  S.autoNuevas=new Set([...(S.autoNuevas||[]),...nuevos.filter(x=>!x.baja).map(x=>x.f)]);
  await mkCambiar({auto:[...(c.auto||[]),...nuevos]});
  return nuevos.length;
}
/* Lo que DeepL Assistant sabe (sus glosarios y bitextos; con investigar, tambi\u00e9n su IA), como formas autom\u00e1ticas. */
function daResultados(results,L,porIA){
  const out=[];
  for(const x of results||[]){
    const e=L.find(e=>e.orig.toLowerCase()===String(x.term||'').toLowerCase());if(!e)continue;let v='',src='',baja=false;
    if(x.es){v=x.es;const fuerte=x.from==='glosario'||x.from==='lista';baja=!fuerte;src=x.from==='glosario'?`DeepL Assistant: glosario \u00ab${x.where||''}\u00bb`:x.from==='lista'?'DeepL Assistant: nombres conocidos':`DeepL Assistant: ${x.from==='web'?'IA con Google':'IA'}${x.status==='oficial'?' (nombre oficial)':''}`}
    else if(Array.isArray(x.examples)&&x.examples.length){const P=x.examples.map(p=>({en:String(p.source||''),es:String(p.target||''),de:p.bitext})).filter(p=>reNombre(e.orig).test(p.en)),rr=leerEs(e.orig,P);if(rr){v=rr.es;baja=!rr.alta;src='DeepL Assistant: bitextos \u00b7 en '+rr.n+' de '+rr.de+' frase'+(rr.de>1?'s':'')}}
    if(v)for(const f of e.forms)out.push({f:f.toLowerCase(),v,src,baja});
  }
  return out;
}
/* Al enviar una tanda, las formas resueltas solas con seguridad pasan a tu glosario de etiquetas (valen para otros documentos). */
async function consolidarAuto(){const c=mkCfg(curDoc()),g=S.glosEtq||{},L=(c.auto||[]).filter(x=>!x.baja&&!g[x.f]);if(L.length)await glosGuardar(L.map(x=>[x.f,x.v]))}
async function guardarAuto(nuevos){
  if(!nuevos.length)return;const c=mkCfg(curDoc()),F=new Set(nuevos.map(x=>x.f));
  S.autoNuevas=new Set([...(S.autoNuevas||[]),...nuevos.filter(x=>!x.baja).map(x=>x.f)]);
  await mkCambiar({auto:[...(c.auto||[]).filter(x=>!F.has(x.f)),...nuevos]});
}
/* Sin preguntarte: una sola consulta a DeepL Assistant por los nombres que sigan pendientes (sin su IA). */
async function resolverDA(){
  const tok=S.ajustes.daToken,M=S.mkRevM;if(!tok||!M)return;
  const c=mkCfg(curDoc()),ya=new Set([...(c.auto||[]).map(x=>x.f),...(c.over||[]).map(x=>x.f)]);S.daPreg=S.daPreg||new Set();
  const L=M.list().filter(e=>e.unk&&!e.forms.some(f=>ya.has(f.toLowerCase()))&&!S.daPreg.has(e.orig.toLowerCase()));
  if(!L.length)return;for(const e of L)S.daPreg.add(e.orig.toLowerCase());
  const r=await daPedir({type:'terms',token:tok,terms:mezclar(L.map(e=>e.orig)),research:false},8000);
  if(r.ok)await guardarAuto(daResultados(r.results,L));
}
const mezclar=a=>{const x=a.slice();for(let i=x.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[x[i],x[j]]=[x[j],x[i]]}return x};
/* Nombres de relleno: del diccionario de nombres y de Legacy, para que la IA no sepa cu\u00e1les son los de tu texto. */
async function relleno(n,fuera){
  const gaz=await loadGaz(),F=new Set(fuera.map(x=>x.toLowerCase())),pool=new Set();
  for(const g of mezclar(gaz).slice(0,n*3))for(const x of g.en||[])if(x.length>3&&!F.has(x.toLowerCase()))pool.add(x);
  if(S.legacy)for(let k=0;k<n*4;k++){const i=Math.floor(Math.random()*S.legacy.n);for(const x of terminos(S.legacy.en[i]))if(!F.has(x.toLowerCase())&&x.includes(' '))pool.add(x)}
  return mezclar([...pool]).slice(0,n);
}
/* Las etiquetas que se ven en la pantalla abierta (las de la tanda o las del documento). */
function etqEnPantalla(){
  const M=S.mkRev?S.mkRevM:S.mkPrevM;if(!M)return[];const L=M.list();
  if(!S.mkRev)return L;
  const t=tandaRev();if(!t)return L;const u=new Set();
  for(const o of t.origen)for(const m of M.mask(o,'en').matchAll(Masker.tagRe()))u.add(Masker.tagBase(m[0]));
  return L.filter(e=>u.has(e.tag));
}
async function etqPend(v,b){
  // En el mismo orden que la lista de la pantalla (por tipo y, dentro de cada tipo, alfab\u00e9tico), para que lo copiado
  // para DeepL se lea en el orden en que lo ves.
  const X=S.etq||(S.etq={}),c=mkCfg(curDoc()),L=ordenEtq(etqEnPantalla()),P=L.filter(e=>{const o=origenEtq(e,c);return o.pend||o.baja});
  const sinProp=P.filter(e=>origenEtq(e,c).pend);
  if(v==='copiar'){X.copiados=sinProp.map(e=>e.orig);S.etqCopiados=X.copiados;X.imp=true;copiar(X.copiados.join('\n'),b);setTimeout(render,1600);return}
  if(v==='pegar'){let t='';try{t=await navigator.clipboard.readText()}catch{}
    if(t&&t.trim()){S.drafts['etq-imp']=t;return etqPend('usar')}
    X.imp=true;X.msg='';render();const ta=document.querySelector('[data-draft=etq-imp]');if(ta)ta.focus();return}
  if(v==='cerrarImp'){X.imp=false;render();return}
  if(v==='mas'){X.mas=!X.mas;render();return}
  if(v==='stop'){X.parar=true;if(X.ctl)X.ctl.abort();return}
  if(v==='leer'){let t='';try{t=await navigator.clipboard.readText()}catch{}if(t){S.drafts['etq-imp']=t;return etqPend('usar')}X.msg='El navegador no deja leer el portapapeles desde aqu\u00ed: haz clic en el recuadro y pega con Ctrl+V.';render();const ta=document.querySelector('[data-draft=etq-imp]');if(ta)ta.focus();return}
  if(v==='usar'){
    const lines=String(S.drafts['etq-imp']||'').replace(/\r/g,'').split('\n').map(l=>l.trim()).filter(Boolean);
    if(!lines.length){X.msg='Pega primero las traducciones.';render();return}
    let pares;
    // Lo copiado se recuerda aunque reabras la pantalla de etiquetas; si no copiaste nada, vale el orden de la lista.
    if(!X.copiados&&S.etqCopiados)X.copiados=S.etqCopiados;
    if(!X.copiados&&sinProp.length===lines.length)X.copiados=sinProp.map(e=>e.orig);
    if(lines.every(l=>l.includes('\t')))pares=lines.map(l=>{const k=l.split('\t');return k.length>=4?[k[2],k[3]]:[k[0],k[k.length-1]]});
    else if(X.copiados&&X.copiados.length===lines.length)pares=X.copiados.map((o,i)=>[o,lines[i]]);
    else{X.imp=true;X.msg=X.copiados?`Has pegado ${lines.length} l\u00edneas y copiaste ${X.copiados.length} originales: tiene que haber una traducci\u00f3n por original, en el mismo orden.`:'Copia antes los originales con \u00abCopiar para DeepL\u00bb, o pega un bitexto \u00aboriginal TAB traducci\u00f3n\u00bb.';render();return}
    const todas=(S.mkRev?S.mkRevM:S.mkPrevM).list();let over=(c.over||[]).slice(),n=0,sin=0;const gl=[],fix=[],F0=new Set();
    for(const[o,es0]of pares){const es=String(es0||'').trim(),ol=String(o).trim().toLowerCase(),e=todas.find(x=>x.orig.toLowerCase()===ol||x.forms.some(f=>f.toLowerCase()===ol));if(!e||!es){sin++;continue}
      const F=e.forms.map(f=>f.toLowerCase());over=over.filter(x=>!F.includes(x.f));for(const f of F){over.push({f,v:es});gl.push([f,es]);F0.add(f)}if(es!==e.es)fix.push({viejo:e.es,nuevo:es});n++}
    delete S.drafts['etq-imp'];X.imp=false;S.forceRender=true;mkFixDe(fix);
    await mkCambiar({over,auto:(c.auto||[]).filter(x=>!F0.has(x.f))});await glosGuardar(gl);
    X.msg=`${n===1?'Aplicada 1 traducci\u00f3n':`Aplicadas ${n} traducciones`} de DeepL${sin?`; ${sin===1?'1 l\u00ednea no corresponde':`${sin} l\u00edneas no corresponden`} a ninguna etiqueta`:''}. Quedan tambi\u00e9n en tu glosario de etiquetas.`;render();return}
  if(v==='aceptar'||v==='deshacer'){
    const F=new Set((v==='aceptar'?P:L.filter(e=>origenEtq(e,c).nueva)).flatMap(e=>e.forms.map(f=>f.toLowerCase())));
    const elegidas=(c.auto||[]).filter(x=>F.has(x.f)&&(v==='deshacer'||x.baja));
    const resto=(c.auto||[]).filter(x=>!elegidas.includes(x));
    if(v==='aceptar'){if(S.etqBorr)for(const e of L)if(etqEditada(e)&&valorEs(e))for(const f of e.forms)S.etqBorr.delete(f.toLowerCase());const over=(c.over||[]).filter(x=>!F.has(x.f)).concat(elegidas.map(x=>({f:x.f,v:x.v})));await mkCambiar({over,auto:resto});await glosGuardar(elegidas.map(x=>[x.f,x.v]));{const k=new Set(elegidas.map(x=>x.v)).size;X.msg=k===1?'Confirmada 1 forma espa\u00f1ola.':`Confirmadas ${k} formas espa\u00f1olas.`}}
    else{S.autoNuevas=new Set();await mkCambiar({auto:resto});X.msg='Deshecho: esas etiquetas vuelven a estar sin forma espa\u00f1ola.'}
    render();return}
  if(v==='token'){const t=String(S.drafts['da-token']||'').trim().toUpperCase();if(!/^[A-Z0-9]{4}-?[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(t)){X.msg='El c\u00f3digo tiene doce letras y n\u00fameros, como ABCD-EFGH-JKLM.';render();return}S.ajustes={...S.ajustes,daToken:t.replace(/^(.{4})-?(.{4})-?(.{4})$/,'$1-$2-$3')};delete S.drafts['da-token'];try{await db.doc('config/ajustes').set(S.ajustes)}catch{}X.daAsk=false;return etqPend('da')}
  if(v==='da'){
    X.msg='';const tok=S.ajustes.daToken;if(!tok){X.msg='Falta el c\u00f3digo de enlace de DeepL Assistant: p\u00e9galo en el recuadro.';X.daAsk=true;render();return}
    if(!sinProp.length){X.msg='No queda ning\u00fan nombre sin forma espa\u00f1ola.';render();return}
    const lotes=[];for(let i=0;i<sinProp.length;i+=15)lotes.push(sinProp.slice(i,i+15));
    X.parar=false;let hechos=0,nuevos=[];
    for(const lote of lotes){
      if(X.parar)break;X.busy=`DeepL Assistant est\u00e1 investigando: ${hechos} de ${sinProp.length} nombres\u2026`;render();
      const r=await daPedir({type:'terms',token:tok,terms:mezclar(lote.map(e=>e.orig)),research:true},240000);
      if(!r.ok){if(r.reason==='token')X.daAsk=true;X.msg=(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido responder ('+(r.reason||'error')+').'))();break}
      const n0=daResultados(r.results,lote);nuevos=nuevos.concat(n0);hechos+=lote.length;await guardarAuto(n0);
      if(r.aiError){X.msg='La IA de DeepL Assistant no ha respondido: '+(r.aiError==='no_ai'?'no tiene configurado ning\u00fan proveedor':r.aiError)+'.';break}
    }
    X.busy=null;if(!X.msg)X.msg=`DeepL Assistant: ${new Set(nuevos.map(x=>x.v)).size} propuestas para ${hechos} nombres${X.parar?' (detenido)':''}. Las de su IA quedan por confirmar.`;render();return}
  if(v==='ia'){
    if(!sinProp.length){X.msg='No queda ning\u00fan nombre sin forma espa\u00f1ola.';render();return}
    /* Only the list of names travels, through the gateway's names table (the same rule as Nombres oficiales):
       organisms, organs, titles, countries and places; never persons, proper names without a type, figures nor the text. */
    const CAT_OK=new Set(['ORG','ORGANO','CARGO','PAIS','LUGAR']),van=sinProp.filter(e=>CAT_OK.has(e.cat)),fuera=sinProp.filter(e=>!CAT_OK.has(e.cat));
    if(!van.length){X.msg=`No se env\u00eda ninguno: la IA solo recibe nombres de organismos, \u00f3rganos, cargos, pa\u00edses y lugares (${fuera.length} son de otro tipo). C\u00e1mbiales el tipo si lo son, o usa DeepL Assistant.`;render();return}
    const faltan=van.map(e=>e.orig),fake=X.iaRelleno===false?[]:await relleno(Math.min(40,Math.max(6,faltan.length)),faltan);
    const filas=mezclar([...van.slice(0,120).map(e=>({src:e.orig,cat:e.cat})),...fake.map(x=>({src:x,cat:van[Math.floor(Math.random()*van.length)].cat}))]).map((r,i)=>({n:i+1,cat:r.cat,src:r.src}));
    const system=`Eres termin\u00f3logo del servicio de traducci\u00f3n al espa\u00f1ol de las Naciones Unidas. Te doy una tabla de nombres (organismos, grupos armados, instituciones, cargos, pa\u00edses y lugares) sin el texto del que salen. Da la forma espa\u00f1ola de cada uno tal como se escribir\u00eda en un documento de las Naciones Unidas en espa\u00f1ol: el nombre oficial si lo tiene; si no, una traducci\u00f3n fiel; los nombres que no se traducen, tal cual. Si dudas, empieza la forma por \u00ab?\u00bb.

Devuelve SOLO un objeto JSON, con todas las filas: {"t":[[n\u00famero de fila,"forma espa\u00f1ola"], \u2026]}`;
    const mo=modelOpts('nom'),ctl=new AbortController();X.busy=`Consultando a la IA (${filas.length} nombres, ${fake.length} de relleno)\u2026`;X.ctl=ctl;render();
    try{
      const t0=Date.now();
      const r=await sample.names(filas,{signal:ctl.signal,...mo,system});
      const res=parseJSON(r.text);if(!res)throw{code:'invalid_json',umbraMsg:'La IA no ha respondido con el formato pedido. Vuelve a intentarlo.'};
      registrar('Traducir nombres (a ciegas)',{docId:S.docId,doc:(curDoc()||{}).nombre||''},'',r.text.length,r.usage,mo,quienResp(mo,r),Date.now()-t0);
      const T=Array.isArray(res&&res.t)?res.t:[],Fm=new Map(van.map(e=>[e.orig.toLowerCase(),e])),porN=new Map(filas.map(f=>[f.n,f.src])),nuevos=[];
      T.forEach(p=>{if(!Array.isArray(p))return;const e=Fm.get(String(porN.get(+p[0])||p[0]||'').trim().toLowerCase());if(!e)return;let es=String(p[1]||'').trim();const q=es.startsWith('?');es=es.replace(/^\?\s*/,'');if(!es)return;
        for(const f of e.forms)nuevos.push({f:f.toLowerCase(),v:es,src:'IA a ciegas ('+NOMBRE_MOD(r.modelApplied||mo.model||'')+')'+(q?' \u00b7 dudosa':''),baja:true})});
      await guardarAuto(nuevos);X.msg=`IA a ciegas: ${new Set(nuevos.map(x=>x.v)).size} propuestas, por confirmar.`+(fuera.length?` No se han enviado ${fuera.length} de tipo persona, nombre propio o t\u00e9rmino: c\u00e1mbiales el tipo si son organismos o lugares, o usa DeepL Assistant.`:'');
    }catch(e){if(!(e&&e.code==='cancelled'))X.msg=errMsg(e)}
    X.busy=null;X.ctl=null;render();return}
}
/* Una fila: etiqueta, original, forma espa\u00f1ola (con su art\u00edculo) y de d\u00f3nde sale. Al abrirla, el resto. */
/* Una fila: etiqueta, original, forma espa\u00f1ola (con su art\u00edculo) y de d\u00f3nde sale.
   En la tanda (enTanda), la etiqueta se se\u00f1ala en el texto de arriba en lugar de desplegar sus frases, y las filas
   \u00abPor decidir\u00bb ense\u00f1an siempre tipo, art\u00edculo y \u00abAceptar\u00bb: no pasan a resueltas hasta que las aceptas. */
/* El orden de la lista no cambia mientras la pantalla est\u00e1 abierta, aunque cambies el tipo o la forma de una etiqueta:
   se fija la primera vez que se ve (por tipo y, dentro de cada tipo, alfab\u00e9tico) y lo nuevo va al final. */
function ordenEtq(L){
  const base=L.slice().sort((a,b)=>a.cat<b.cat?-1:a.cat>b.cat?1:a.orig.localeCompare(b.orig));
  const O=S.etqOrden||(S.etqOrden=new Map()),k=e=>e.orig.toLowerCase();
  for(const e of base)if(!O.has(k(e)))O.set(k(e),O.size);
  return base.sort((a,b)=>O.get(k(a))-O.get(k(b)));
}
const etqEditada=e=>!!(S.etqBorr&&e.forms.some(f=>S.etqBorr.has(f.toLowerCase())));
function filaEtq(e,c,M,enTanda,enPend){
  const o=origenEtq(e,c),ab=enPend&&enTanda||S.etqVer===e.tag,d=esc(JSON.stringify({f:e.forms,o:e.orig,es:e.es,c:e.cat,u:!!e.user,k:!!e.unk})),gn=`${(e.gram&&e.gram.g)||''}${(e.gram&&e.gram.n)||'s'}`;
  const quitar=esc(JSON.stringify([...new Set([...(e.todas||e.forms),e.es].filter(Boolean))])),F=esc(JSON.stringify(e.forms)),marca=enTanda&&S.etqMarca===e.tag;
  const chip=`<span class="tk${marca?' hl':''}" style="--k:var(--${CAT_COL[e.cat]||'ink'})">${esc(e.tag)}</span>`;
  const btn=enTanda?`<button class="tkb" data-act="etqMarcar" data-v="${esc(e.tag)}" aria-pressed="${marca?'true':'false'}" title="Se\u00f1alarla en el texto de la tanda">${chip}</button>${enPend?'':` <button class="tkb" data-act="etqVer" data-v="${esc(e.tag)}" aria-expanded="${ab?'true':'false'}" title="Tipo, art\u00edculo y m\u00e1s">${ab?'\u25b4':'\u25be'}</button>`}`
    :`<button class="tkb" data-act="etqVer" data-v="${esc(e.tag)}" aria-expanded="${ab?'true':'false'}" title="Abrir: tipo, frases en que aparece y m\u00e1s">${chip} ${ab?'\u25b4':'\u25be'}</button>`;
  const estado=etqEditada(e)?' \u00b7 <b>sin aceptar</b>':o.baja?' \u00b7 <b>por confirmar</b>':'';
  const selCat=`<select data-etqcat="${d}"${enPend?' data-pend="1"':''} aria-label="Tipo de ${esc(e.orig)}">${TIPOS_ETQ.map(k=>`<option value="${k}"${e.cat===k?' selected':''}>${esc(k==='X'?'T\u00e9rmino':Masker.CAT_ES[k]||k)}</option>`).join('')}</select>`;
  const selArt=SIN_ART.includes(e.cat)?'':selGram(e).replace('<select ',`<select${enPend?' data-pend="1"':''} `);
  const da=daDe(e),ro=o.da?` readonly title="Viene de DeepL Assistant: c\u00e1mbiala all\u00ed"`:'';
  const quitarBtn=da?`<span class="note" style="font-size:12.5px">Para no enmascararla, qu\u00edtala en DeepL Assistant</span>`:`<button class="sm ghost dan" data-act="mkQuitar" data-f="${quitar}" data-u="${e.user?1:''}" title="Deja de enmascararlo en todo el documento">No enmascarar</button>`;
  // En la tanda, \u00abPor decidir\u00bb va en una sola fila: tipo, art\u00edculo, Aceptar y No enmascarar en la \u00faltima columna.
  const verde=etqEditada(e)&&valorEs(e);
  // In the batch, \u00abPor decidir\u00bb is one row: the Spanish form (a suggestion is already in it, to accept), and three choices:
  // Aceptar, Despu\u00e9s (the pretranslation keeps the original) and No enmascarar. Type, article and the original, behind \u22ef.
  if(enTanda&&enPend){const masAb=S.etqVer===e.tag;return`<tr class="${verde?'lista':o.pend?'unk':'baja'}${marca?' hl':''}" data-fila="${esc(e.tag)}"><td>${btn}</td>
   <td>${esc(e.orig)}<div class="note" style="font-size:12.5px">${o.baja?'':esc(o.src)}${etqEditada(e)?' \u00b7 <b>sin aceptar</b>':''}</div></td>
   <td><input type="text" data-etqes="${F}" data-cat="${e.cat}" data-gn="${gn}" data-pend="1"${ro} value="${esc(valorEs(e))}" placeholder="${o.pend?'Escribe la forma espa\u00f1ola (con su art\u00edculo)':''}" aria-label="Forma espa\u00f1ola de ${esc(e.orig)}" style="width:100%">${o.baja?`<div class="note sug">Sugerencia: ${esc(o.src)}. Ac\u00e9ptala o escribe otra.</div>`:''}</td>
   <td><div class="etqctl"><button class="sm pri" data-act="etqOk" data-f="${F}">Aceptar</button>${o.pend&&!o.luego?`<button class="sm" data-act="etqLuego" data-f="${F}" title="La pretraducci\u00f3n deja el original (marcado en \u00e1mbar); la forma espa\u00f1ola la decides despu\u00e9s">Despu\u00e9s</button>`:''}${quitarBtn}<button class="sm ghost" data-act="etqVer" data-v="${esc(e.tag)}" aria-expanded="${masAb?'true':'false'}" title="Tipo, art\u00edculo y original">\u22ef</button></div></td></tr>
   ${masAb?`<tr class="etqver"><td colspan="4"><div class="row" style="gap:8px;align-items:center">${selCat}${selArt}<label style="margin:0;flex:1;min-width:180px">Original <input type="text" data-etqorig="${d}" data-pend="1" value="${esc(e.orig)}"${da?' readonly':''} aria-label="Original de ${esc(e.tag)}" title="Corr\u00edgelo si el nombre est\u00e1 mal cortado: se enmascara lo que escribas aqu\u00ed" style="width:100%"></label></div></td></tr>`:''}`}
  return`<tr class="${o.pend?'unk':o.baja||etqEditada(e)?'baja':''}${marca?' hl':''}" data-fila="${esc(e.tag)}"><td>${btn}</td>
   <td>${esc(e.orig)}</td>
   <td><input type="text" data-etqes="${F}" data-cat="${e.cat}" data-gn="${gn}"${enPend?' data-pend="1"':''}${ro} value="${esc(valorEs(e))}" placeholder="${o.pend?'Escribe la forma espa\u00f1ola':''}" aria-label="Forma espa\u00f1ola de ${esc(e.orig)}" style="width:100%"></td>
   <td class="note">${esc(o.src)}${estado}</td></tr>${ab?`<tr class="etqver"><td colspan="4">
   <div class="row" style="gap:8px;align-items:center"><select data-etqcat="${d}"${enPend?' data-pend="1"':''} aria-label="Tipo de ${esc(e.orig)}">${TIPOS_ETQ.map(k=>`<option value="${k}"${e.cat===k?' selected':''}>${esc(k==='X'?'T\u00e9rmino':Masker.CAT_ES[k]||k)}</option>`).join('')}</select>
   ${enTanda?'':`<label style="margin:0;flex:1;min-width:180px">Original <input type="text" data-etqorig="${d}" value="${esc(e.orig)}" aria-label="Original" style="width:100%"></label>`}
   ${SIN_ART.includes(e.cat)?'':selGram(e).replace('<select ',`<select${enPend?' data-pend="1"':''} `)}
   ${enPend?`<button class="sm pri" data-act="etqOk" data-f="${F}" title="Pasarla a resueltas">Aceptar</button>`:''}
   ${quitarBtn}</div>
   ${enTanda?'':`<div class="apars" style="margin-top:8px">${M?apariciones(M,e.tag,40):''}</div>`}</td></tr>`:''}`;
}
function grupoEtq(titulo,ents,c,M,abierto,acciones,clase,enTanda){
  if(!ents.length)return'';
  const ab=(S.etqGrp||{})[clase];
  return`<details class="grupo ${clase||''}" data-grp="${clase||''}"${(ab==null?abierto:ab)?' open':''}><summary><b>${esc(titulo)}</b> (${ents.length})</summary>${acciones||''}
   <div class="scroll"><table class="stack etq${enTanda&&clase==='g-pend'?' etq1':''}"><thead><tr><th>Etiqueta</th><th>Original</th><th>En espa\u00f1ol (con su art\u00edculo)</th><th>${enTanda&&clase==='g-pend'?'Tipo y art\u00edculo':'De d\u00f3nde sale'}</th></tr></thead><tbody>${ents.map(e=>filaEtq(e,c,M,enTanda,clase==='g-pend')).join('')}</tbody></table></div></details>`;
}
function daAvisoEtq(){
  if(S.daTagsErr)return`<div class="msg err">${esc(S.daTagsErr)}</div>`;
  const n=(S.daTags||[]).length;return n?`<p class="note" style="margin:2px 0 6px">Incluye ${n} etiqueta${n===1?'':'s'} de DeepL Assistant (las que marcas all\u00ed y las de su glosario de la app): se enmascaran siempre y, si traen forma espa\u00f1ola, se repone esa.</p>`:'';
}
function vEtiquetas(t){
  const M0=t?S.mkRevM:S.mkPrevM;if(!M0)return'<p><span class="spin"></span>Preparando el enmascaramiento\u2026</p>';
  // El mismo texto se enmascara varias veces por pintada (texto, etiquetas usadas, avisos): una sola vez cada uno.
  const _mc=new Map(),M=Object.create(M0);M.mask=(x,l)=>{const k=l+'\u0001'+x;if(!_mc.has(k))_mc.set(k,M0.mask(x,l));return _mc.get(k)};
  const c=mkCfg(curDoc()),X=S.etq||(S.etq={}),real=S.mkVer==='real',L=M.list(),byTag=new Map(L.map(e=>[e.tag,e]));
  let ents=L,texto='',cab='',chk='',quitados=String(c.skip||'').split('\n').map(x=>x.trim()).filter(Boolean),nNuevos=0;
  if(t){
    const idxs=t.origen.map((_,i)=>i).filter(i=>!S.mkRev.solo||!(t.borrador&&t.borrador[i])),usados=new Set();
    const low=new Set(idxs.flatMap(i=>t.origen[i].match(/\b\p{Ll}[\p{L}\u2019'\-]+/gu)||[]));
    const posHtml=(txt,ini)=>{let o='',p=0;for(const m of txt.matchAll(/\p{Lu}[\p{L}\p{M}\u2019'\-]{2,}/gu)){const w=m[0];if(!esPosible(w,(ini+txt.slice(0,m.index)).replace(Masker.tagRe(),'X'),low))continue;o+=esc(txt.slice(p,m.index))+`<span class="posnom" data-act="posAdd" data-v="${esc(w)}" role="button" title="\u00bfUn nombre sin enmascarar? Clic: enmascararlo (queda pendiente de traducir). Para un nombre de varias palabras, selecci\u00f3nalo con el rat\u00f3n.">${esc(w)}</span>`;p=m.index+w.length}return o+esc(txt.slice(p))};
    const seg=i=>{const m=M.mask(t.origen[i],'en');let o='',p=0;
      for(const x of m.matchAll(Masker.tagRe())){const tag=Masker.tagBase(x[0]),e=byTag.get(tag);usados.add(tag);const col=CAT_COL[e?e.cat:'X']||'ink',pend=e&&(e.unk||origenEtq(e,c).baja);
        o+=posHtml(m.slice(p,x.index),m.slice(0,p));p=x.index+x[0].length;
        o+=`<span class="tk${pend?' unk':''}${S.etqMarca===tag||S.tkSel===tag?' hl':''}" data-act="tkSel" data-v="${esc(tag)}" role="button" style="--k:var(--${col})" title="${e?esc(e.catTxt+': '+e.orig+' \u2192 '+(e.unk?'(sin forma espa\u00f1ola)':e.es)+' \u00b7 clic: opciones, como no enmascararla'):''}">${real?esc(M.unmask(x[0],'en')):esc(x[0])}</span>`}
      return o+posHtml(m.slice(p),m.slice(0,p))};
    const numDe=i=>t.nums?t.nums[i]:t.ini+i;
    texto=idxs.map(i=>`<div class="mkseg${S.etqMarca&&M.mask(t.origen[i],'en').split(/[{}]/).some(x=>'{'+x+'}'===S.etqMarca||Masker.tagBase('{'+x+'}')===S.etqMarca)?' hl':''}"><span class="num">${numDe(i)}</span><span class="mktxt" data-mktxt="${i}">${seg(i)}</span></div>`).join('');
    ents=[...usados].map(k=>byTag.get(k)).filter(Boolean);
    const antes=new Set();for(const x of S.tandas.filter(z=>z.n<t.n))for(const o of x.origen)for(const m of M.mask(o,'en').matchAll(Masker.tagRe()))antes.add(Masker.tagBase(m[0]));
    nNuevos=ents.filter(e=>!antes.has(e.tag)&&!['NUM','FECHA','SIMB','URL'].includes(e.cat)).length;
    const txtN=norm(idxs.map(i=>t.origen[i]).join('\n'));quitados=quitados.filter(x=>txtN.includes(norm(x)));
    const fg=[...new Set(idxs.flatMap(i=>M.fugas(M.mask(t.origen[i],'en')).map(f=>f.forma)))];
    chk=fg.length?`<span class="aviso">${fg.length} nombre${fg.length>1?'s':''} oculto${fg.length>1?'s':''} a la vista: ${fg.map(f=>`<button class="sm" data-act="posAdd" data-v="${esc(f)}">${esc(f)}</button>`).join(' ')}</span>`:'ning\u00fan nombre oculto a la vista';
  }else{const q=norm(S.mkFilt&&S.mkFilt.q||'');if(q)ents=ents.filter(e=>norm(e.orig+' '+e.es+' '+e.tag).includes(q))}
  ents=ordenEtq(ents);
  const P=[],R=[],V=[],Lg=[];for(const e of ents){const o=origenEtq(e,c);(o.luego&&!(t&&etqEditada(e))?Lg:o.pend||o.baja||(t&&etqEditada(e))?P:o.nueva?R:V).push(e)}
  const nSin=P.filter(e=>origenEtq(e,c).pend).length,nBaja=P.length-nSin;
  if(t)cab=`<p class="cabetq"><b>${esc(t.todo?'Todo el documento':etq(t))}:</b> ${nNuevos} nombre${nNuevos===1?'':'s'} nuevo${nNuevos===1?'':'s'} \u00b7 ${P.length?`<span class="aviso">${P.length} por decidir</span>`:'nada por decidir'} \u00b7 ${chk}</p>${daAvisoEtq()}`;
  else cab=`<p class="cabetq"><b>Etiquetas del documento:</b> ${L.length} \u00b7 ${P.length?`<span class="aviso">${P.length} por decidir</span>`:'nada por decidir'}</p>`;
  const accP=`<div class="tools" style="flex-wrap:wrap">${nBaja?`<button class="sm pri" data-act="etqPend" data-v="aceptar">Aceptar ${nBaja===1?'la sugerencia':`las ${nBaja} sugerencias`}</button>`:''}${nSin?`<button class="sm" data-act="etqLuego" data-v="todas">Dejar ${nSin===1?'la que falta':`las ${nSin} que faltan`} para despu\u00e9s</button>`:''}<button class="sm ghost" data-act="etqPend" data-v="mas" aria-expanded="${X.mas?'true':'false'}">M\u00e1s ${X.mas?'\u25b4':'\u25be'}</button></div>
   ${X.mas?`<div class="tools" style="flex-wrap:wrap"><button class="sm" data-act="etqPend" data-v="copiar"${nSin?'':' disabled'}>Copiar para DeepL (${nSin})</button><button class="sm" data-act="etqPend" data-v="pegar">Pegar traducciones</button><button class="sm" data-act="etqPend" data-v="da"${X.busy?' disabled':''}>Que investigue DeepL Assistant</button><button class="sm" data-act="etqPend" data-v="ia"${X.busy?' disabled':''}>Preguntar a una IA sin contexto</button><button class="sm" data-act="pickModel" data-v="pretradNames" title="Proveedor y modelo para traducir los nombres">${esc(nomIA('pretradNames'))} \u25be</button><label style="margin:0;font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" id="etq-rell"${X.iaRelleno===false?'':' checked'}> con nombres de relleno</label></div><p class="note" style="margin:2px 0">Solo sale la lista de nombres sueltos, sin etiquetas ni frases y desordenada, y solo los de organismos, \u00f3rganos, cargos, pa\u00edses y lugares (nunca personas). Lo que proponga una IA queda por confirmar.</p>`:''}
   ${X.daAsk?`<div class="row"><input type="text" data-draft="da-token" placeholder="C\u00f3digo de enlace: XXXX-XXXX-XXXX" aria-label="C\u00f3digo de enlace" style="flex:1;min-width:160px"><button class="pri sm" data-act="etqPend" data-v="token">Guardar</button></div>`:''}
   ${X.imp?`<div class="card" style="margin:6px 0"><p class="note" style="margin:0">Pega aqu\u00ed (Ctrl+V) lo que te devuelva DeepL y se aplica al momento: una traducci\u00f3n por l\u00ednea, en el mismo orden que los originales que copiaste${X.copiados?` (${X.copiados.length})`:''}; o un bitexto \u00aboriginal TAB traducci\u00f3n\u00bb.</p><textarea rows="5" data-draft="etq-imp" aria-label="Traducciones de DeepL" placeholder="Una traducci\u00f3n por l\u00ednea"></textarea><div class="row"><button class="sm ghost" data-act="etqPend" data-v="cerrarImp">Cerrar</button><span class="sp"></span><button class="pri sm" data-act="etqPend" data-v="usar">Usar estas traducciones</button></div></div>`:''}
   ${X.busy?`<div class="running"><span><span class="spin"></span>${esc(X.busy)}</span><button class="sm" data-act="etqPend" data-v="stop">Detener</button></div>`:''}`;
  const accR=`<div class="tools"><span class="note">Resueltas sin preguntarte, a partir de tus datos.</span><span class="sp"></span><button class="sm ghost" data-act="etqPend" data-v="deshacer">Deshacer</button></div>`;
  const grupos=grupoEtq('Por decidir',P,c,M,true,accP,'g-pend',!!t)+grupoEtq('Para despu\u00e9s: la pretraducci\u00f3n deja el original',Lg,c,M,!!t,'','g-luego',!!t)+grupoEtq('Resueltas solas',R,c,M,true,accR,'g-auto',!!t)+grupoEtq(t?'Ya resueltas':'Resueltas',V,c,M,!t&&!P.length,'','g-vistas',!!t)
    +(quitados.length?`<details class="grupo g-no" open><summary><b>No se enmascaran</b> (${quitados.length})</summary><p class="note">${quitados.map(x=>`\u00ab${esc(x)}\u00bb <button class="ghost sm" data-act="mkVolver" data-f="${esc(x)}">volver a enmascarar</button>`).join(' \u00b7 ')}</p></details>`:'');
  const tkE=t&&S.tkSel&&!S.mkSel?byTag.get(S.tkSel):null,tkDa=tkE&&daDe(tkE);
  const sel=t?`<div class="mkselbar">${tkE?`<span><span class="tk" style="--k:var(--${CAT_COL[tkE.cat]||'ink'})">${esc(tkE.tag)}</span> <b>\u00ab${esc(tkE.orig)}\u00bb</b> (${esc(tkE.catTxt)}) \u2192 ${tkE.unk?'<em>por decidir</em>':esc(tkE.es)}</span><span class="sp"></span>${tkDa?'<span class="note">Viene de DeepL Assistant: para no enmascararla, qu\u00edtala all\u00ed</span>':`<button class="sm dan" data-act="mkQuitar" data-f="${esc(JSON.stringify(tkE.forms))}" data-u="${tkE.user?1:''}" title="Deja de ocultarlo a la IA en todo el documento. Se puede deshacer en \u00abNo se enmascaran\u00bb">No enmascarar</button>`}<button class="sm" data-act="etqIr" data-v="${esc(tkE.tag)}">Ver en la lista</button><button class="sm ghost" data-act="tkSel" data-v="">Cerrar</button>`:S.mkSel?`<span>Enmascarar <b>\u00ab${esc(S.mkSel)}\u00bb</b> como</span><select id="mk-cat" aria-label="Tipo">${['NP','PER','ORG','LUGAR','PAIS','ORGANO','CARGO','X','NUM','FECHA','SIMB'].map(k=>`<option value="${k}"${(S.drafts['mk-cat']||'NP')===k?' selected':''}>${esc(k==='X'?'T\u00e9rmino (otro)':Masker.CAT_ES[k])}</option>`).join('')}</select><span>y reponer como</span><input type="text" id="mk-es" data-draft="mk-es" aria-label="Forma espa\u00f1ola" placeholder="(d\u00e9jalo vac\u00edo si a\u00fan no la sabes)" style="flex:1;min-width:160px"><button class="pri sm" data-act="mkAdd">Enmascarar</button><button class="sm" data-act="mkAdd" data-v="no">Cancelar</button>`:'<span class="note">Para ocultar algo m\u00e1s, selecci\u00f3nalo con el rat\u00f3n en el texto.</span>'}</div>`:'';
  return`<div class="${t?'mkrev':'etqdoc'}">
   <div class="row"><h3 style="font-size:17px">${t?(t.todo?'Etiquetas de todo el documento':'Etiquetas de esta tanda'):'Etiquetas del documento'}${hb('pretrad-tags')}</h3><span class="sp"></span>${t?`<div class="row" role="group" aria-label="Vista"><button class="sm${real?'':' pri'}" data-act="mkVer" data-v="tags">Con etiquetas</button><button class="sm${real?' pri':''}" data-act="mkVer" data-v="real">Texto real</button></div>`:`<input type="search" id="mkf-q" data-draft="mkf-q" placeholder="Buscar" value="${esc((S.mkFilt||{}).q||'')}" style="min-width:160px" aria-label="Buscar etiquetas">`}</div>
   ${cab}
   ${mkFixBar()}
   ${X.msg?`<div class="msg">${esc(X.msg)}</div>`:''}
   ${t?`${S.legacy&&!S.lexico?`<p class="note" style="margin:4px 0">Preparando el l\u00e9xico de Legacy: la detecci\u00f3n de nombres mejorar\u00e1 en unos segundos.</p>`:''}<div class="mksegs">${texto}</div>${sel}`:''}
   ${grupos||'<p class="note">No hay etiquetas.</p>'}
   ${t?`<div class="row" style="margin-top:12px"><span class="note">Los cambios valen para todo el documento${S.mkRev&&S.mkRev.revisar?' y se guardan al momento':''}.</span><span class="sp"></span>${S.mkRev&&S.mkRev.revisar?`<button class="${t.todo?'pri':''}" data-act="mkRev" data-v="no">Cerrar</button>${t.todo?'':`<button class="pri" data-act="mkRev" data-v="ok"${S.run||!sample?' disabled':''}>Pretraducir esta tanda</button>`}`:`<button data-act="mkRev" data-v="no">Cancelar</button><button class="pri" data-act="mkRev" data-v="ok">Enviar la tanda</button>`}</div>`:''}
  </div>`;
}

async function mkSet(data){const d=curDoc();if(!d)return;try{await db.doc('docs/'+d.id).update({mask:{...mkCfg(d),...data}});S.mkPrev=null}catch(e){flash('doc','No se pudo guardar ('+(e&&e.code||'error')+').')}}

function vRefs(){
  if(!db)return`<div class="empty">${esc(S.dbMsg)}</div>`;
  const d=curDoc(),dr=k=>S.drafts[k]||'';
  const det=detectar(dr('r-txt'),dr('r-tipo')),c=dr('r-txt').split('\n').filter(l=>l.trim()).length;
  const detTxt=det?`Se guardar\u00e1 como ${det==='bitexto'?'bitexto':'texto en '+({es:'espa\u00f1ol',en:'ingl\u00e9s',otro:'otro idioma'}[det])} \u00b7 ${fN(c)} ${det==='bitexto'?'segmentos':'l\u00edneas'}`:'';
  const amb=dr('r-amb')||(d?d.id:'global');
  const mio=d?S.refs.filter(r=>r.ambito===d.id):[],glob=S.refs.filter(r=>r.ambito==='global'),otros=S.refs.length-mio.length-glob.length;
  return`<h2>Referencias para traducir</h2>
  <p class="sub">Bitextos y textos que la IA tiene en cuenta en cada tanda. Las de <strong>consulta</strong> mandan en terminolog\u00eda, nombres oficiales y citas. Las de <strong>modelo de estilo</strong> son traducciones tuyas de otros documentos que la IA debe imitar, justo despu\u00e9s de tu parte del documento. Las de <strong>memoria de traducci\u00f3n</strong> ampl\u00edan Legacy: La IA no las recibe enteras, sino solo los segmentos que coinciden con cada tanda, as\u00ed que pueden ser tan grandes como quieras.</p>
  ${S.flash.refs?`<div class="msg">${esc(S.flash.refs)}</div>`:''}
  <div class="card" style="margin-top:8px"><h3>A\u00f1adir una referencia</h3>
   <div class="grid2"><div><label for="r-nom">Nombre</label><input type="text" id="r-nom" data-draft="r-nom" style="width:100%" placeholder="Por ejemplo, resoluci\u00f3n de referencia (bitexto)"></div>
   <div><label for="r-nota">Para qu\u00e9 sirve (opcional)</label><input type="text" id="r-nota" data-draft="r-nota" style="width:100%" placeholder="Por ejemplo, citas del mandato vigente del Grupo"></div></div>
   <div class="row" style="margin-top:12px"><label for="r-amb" style="margin:0">Se usa en</label><select id="r-amb" data-draft="r-amb">${d?`<option value="${esc(d.id)}"${amb===d.id?' selected':''}>Solo \u00ab${esc(cut(d.nombre,50))}\u00bb</option>`:''}<option value="global"${amb==='global'?' selected':''}>Todos los documentos</option></select>
   <label for="r-tipo" style="margin:0 0 0 8px">Tipo</label><select id="r-tipo" data-draft="r-tipo">${[['auto','Detectar'],['bitexto','Bitexto (original TAB traducci\u00f3n)'],['es','Texto en espa\u00f1ol'],['en','Texto en ingl\u00e9s'],['otro','Texto en otro idioma']].map(([v,l])=>`<option value="${v}"${(dr('r-tipo')||'auto')===v?' selected':''}>${l}</option>`).join('')}</select></div>
   <div class="row" style="margin-top:12px"><label for="r-uso" style="margin:0">Uso</label><select id="r-uso" data-draft="r-uso"><option value="consulta"${dr('r-uso')!=='estilo'?' selected':''}>Consulta: terminolog\u00eda, nombres oficiales y citas</option><option value="estilo"${dr('r-uso')==='estilo'?' selected':''}>Modelo de estilo: una traducci\u00f3n m\u00eda que la IA debe imitar</option><option value="memoria"${dr('r-uso')==='memoria'?' selected':''}>Memoria de traducci\u00f3n: como Legacy, se consulta por coincidencias</option></select></div>
   <label for="r-txt">Contenido</label><textarea id="r-txt" rows="8" data-draft="r-txt" placeholder="Pega el bitexto (una l\u00ednea por segmento, original TAB traducci\u00f3n) o el texto"></textarea>
   <div class="row" style="margin-top:8px"><input type="file" accept=".txt,.tsv,.md,.csv,text/plain" data-file="r-txt" aria-label="Cargar archivo de referencia"><span class="note" id="r-det">${esc(detTxt)}</span><span class="sp"></span><button class="pri" data-act="addRef">A\u00f1adir referencia</button></div>
   <p class="note">Si el texto est\u00e1 en Word o PDF, c\u00f3pialo y p\u00e9galo aqu\u00ed. Los textos largos se guardan en varias partes.</p>
  </div>
  ${d?`<h3 style="margin-top:24px">Para \u00ab${esc(d.nombre)}\u00bb (${mio.length})</h3>${mio.length?`<div class="cards">${mio.map(refItem).join('')}</div>`:'<p class="note">Ninguna todav\u00eda.</p>'}`:''}
  <h3 style="margin-top:24px">Para todos los documentos (${glob.length})</h3>${glob.length?`<div class="cards">${glob.map(refItem).join('')}</div>`:'<p class="note">Ninguna todav\u00eda.</p>'}
  ${otros?`<p class="note">Hay ${otros} referencia${otros>1?'s':''} de otros documentos: aparecen al abrir esos documentos.</p>`:''}
  ${S.refs.length?`<h3 style="margin-top:24px">Buscar en las referencias activas</h3><input type="search" id="rq" data-draft="rq" placeholder="Frase exacta, en ingl\u00e9s o en espa\u00f1ol" style="width:100%" aria-label="Buscar en las referencias"><div id="rres"></div>`:''}`;
}
function refItem(r){
  const c=refData(r),on=r.activo!==false;
  const est=r.uso==='estilo',mem=r.uso==='memoria';
  return`<div class="card"${on?'':' style="opacity:.6"'}><div class="t"><span class="tag${r.tipo==='bitexto'?' norma':''}">${esc(tipoRef(r))}</span><span class="tag${est?' termino':''}">${est?'Modelo de estilo':mem?'Memoria de traducci\u00f3n':'Consulta'}</span><h3 style="font-size:17px">${esc(r.nombre)}</h3></div>
   ${r.nota?`<div class="txt">${esc(r.nota)}</div>`:''}
   <div class="note">${fN(c.n)} ${c.tm?'segmentos':'l\u00edneas'} \u00b7 ${Math.max(1,Math.round(c.bytes/1024))} KB${on?'':' \u00b7 desactivada: La IA no la usa'}</div>
   ${S.verRef===r.id?`<div class="notas" style="max-height:260px;overflow:auto">${esc(String(r.contenido||'').split('\n').slice(0,60).join('\n'))}</div>`:''}
   ${S.flash[r.id]?`<div class="msg">${esc(S.flash[r.id])}</div>`:''}
   ${runBox(r.id)}
   ${r.aprendida?`<details><summary>Lo que la IA ha aprendido de ella (las propuestas est\u00e1n en Normas)</summary>${aprendido(r)}</details>`:''}
   ${S.confirm==='ref:'+r.id?`<div class="confirm">\u00bfBorrar esta referencia?<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="siBorrarRef" data-id="${esc(r.id)}">Borrar</button></div>`:''}
   <div class="row"><button data-act="togRef" data-id="${esc(r.id)}">${on?'Desactivar':'Activar'}</button><button data-act="verRef" data-id="${esc(r.id)}">${S.verRef===r.id?'Ocultar':'Ver el principio'}</button>${c.tm?`<select data-usoref="${esc(r.id)}" aria-label="Uso"><option value="consulta"${!est&&!mem?' selected':''}>Consulta</option><option value="estilo"${est?' selected':''}>Modelo de estilo</option><option value="memoria"${mem?' selected':''}>Memoria de traducci\u00f3n</option></select>`:`<button data-act="usoRef" data-id="${esc(r.id)}">${est?'Usar solo como consulta':'Usar como modelo de estilo'}</button>`}${c.tm&&!S.run?`<button data-act="aprRef" data-id="${esc(r.id)}"${sample?'':' disabled'}>${r.aprendida?'Volver a aprender de ella':'Aprender de esta traducci\u00f3n'}</button>`:''}${S.docId?`<button data-act="ambRef" data-id="${esc(r.id)}">${r.ambito==='global'?'Solo para este documento':'Para todos los documentos'}</button>`:''}<button class="dan" data-act="borrarRef" data-id="${esc(r.id)}">Borrar</button></div></div>`;
}
function pintarRefs(){
  const el=$('#rres');if(!el)return;
  const q=S.drafts.rq||'';if(!q.trim()){el.innerHTML='';return}
  const r=[...buscarRefs(q,30,'en'),...buscarRefs(q,30,'es').filter(x=>x.en)].slice(0,60);
  el.innerHTML=r.length?`<table class="stack"><thead><tr><th>Referencia</th><th>Ingl\u00e9s / texto</th><th>Espa\u00f1ol</th></tr></thead><tbody>${r.map(x=>`<tr><td class="note">${esc(x.ref)}</td><td>${esc(x.texto||x.en)}</td><td>${esc(x.es||'')}</td></tr>`).join('')}</tbody></table>`:'<p class="note">Sin coincidencias en las referencias activas.</p>';
}
async function agregarRef(){
  const txt=String(S.drafts['r-txt']||'').replace(/^\ufeff/,'').replace(/\r/g,'').trim(),nom=clean(S.drafts['r-nom']);
  if(!nom)return flash('refs','Ponle un nombre a la referencia.');
  if(!txt)return flash('refs','Pega el texto o carga un archivo.');
  const t=detectar(txt,S.drafts['r-tipo']);
  if(t==='bitexto'&&!parseModelo(txt).length)return flash('refs','No encuentro segmentos con tabulador: \u00bfes un texto y no un bitexto?');
  if(S.drafts['r-uso']==='memoria'&&t!=='bitexto')return flash('refs','Una memoria de traducci\u00f3n tiene que ser un bitexto (original TAB traducci\u00f3n).');
  const amb=S.drafts['r-amb']||S.docId||'global';
  const parts=[];let cur=[],b=0;
  for(const l of txt.split('\n')){const x=bytes(l)+1;if(b+x>200000&&cur.length){parts.push(cur.join('\n'));cur=[];b=0}cur.push(l);b+=x}
  if(cur.length)parts.push(cur.join('\n'));
  if(parts.length>40)return flash('refs','La referencia es demasiado larga: div\u00eddela en archivos m\u00e1s peque\u00f1os.');
  try{
    const f=Date.now();
    for(let k=0;k<parts.length;k++)await db.collection('refs').add({nombre:parts.length>1?`${nom} (${k+1} de ${parts.length})`:nom,nota:String(S.drafts['r-nota']||'').trim(),tipo:t==='bitexto'?'bitexto':'texto',idioma:t==='bitexto'?'':t,uso:['estilo','memoria'].includes(S.drafts['r-uso'])?S.drafts['r-uso']:'consulta',ambito:amb,activo:true,contenido:parts[k],fecha:f+k});
    for(const k of['r-nom','r-nota','r-txt','r-tipo','r-uso'])delete S.drafts[k];
    flash('refs',parts.length>1?`Referencia a\u00f1adida en ${parts.length} partes.`:'Referencia a\u00f1adida.');
  }catch(e){flash('refs',e&&e.code==='quota_exceeded'?dbErr(e):'No se pudo guardar la referencia ('+(e&&e.code||'error')+').')}
}

const PRECIOS=[['fable',8,40],['mythos',8,40],['opus',4,20],['sonnet',2,10],['haiku',0.1,0.5]];
const TIER_ID={complex:'claude-opus-5-5',default:'claude-sonnet-5-5',quick:'claude-haiku-5-5'};
/* Cach\u00e9 de Anthropic (tarifas de la documentaci\u00f3n, diciembre de 2026): escribir, 1,25 veces la entrada; leer, 0,05 veces
   en Opus y Sonnet 5.5, 0,025 en Fable y Mythos y 0,1 en los dem\u00e1s. */
const LECTURA_CACHE=m=>/fable|mythos/.test(m)?0.025:/(opus|sonnet)-5-5/.test(m)?0.05:0.1;
const coste=u=>{if(typeof u.coste==='number')return u.coste;const mi=null,p=PRECIOS.find(x=>String(u.modelo||'').includes(x[0]));
  const pin=mi&&mi.pin!=null&&mi.pin!==''&&mi.pout!=null&&mi.pout!==''?+mi.pin:p?p[1]:0,pout=mi&&mi.pout!=null&&mi.pout!==''&&mi.pin!=null&&mi.pin!==''?+mi.pout:p?p[2]:0;
  const cr=u.cr||0,cw=u.cw||0,base=Math.max(0,u.tin-cr-cw);
  return(base*pin+cw*pin*1.25+cr*pin*LECTURA_CACHE(String(u.modelo||''))+u.tout*pout)/1e6*(u.lote?0.5:1)};
/* Tama\u00f1o de cada parte de un env\u00edo, en tokens estimados (un token \u2248 3 caracteres). */
function desglose(m){if(!m)return'';const E=Object.entries(m).sort((a,b)=>b[1]-a[1]),tot=E.reduce((a,x)=>a+x[1],0);return`<p class="note" style="margin:6px 0">Unos ${fN(tot)} tokens de entrada (estimados): ${E.map(([k,n])=>`${esc(PARTE_NOM[k]||k)} ${fN(n)}`).join(' \u00b7 ')}.</p>`}
const medirPartes=P=>{const o={};for(const k in P||{}){const n=Math.round(String(P[k]||'').length/3);if(n)o[k]=n}return o};
const PARTE_NOM={instrucciones:'Instrucciones',formato:'Formato',reglasMascara:'Reglas del enmascaramiento',manual:'Manual (prosa)',entradas:'Entradas del manual',aprendido:'Lo aprendido',leyenda:'Leyenda de etiquetas',revisada:'Tu parte revisada',estilo:'Modelos de estilo',referencias:'Referencias',citas:'Tus bitextos (DeepL Assistant)',comillas:'Comillas sin fuente',pasajes:'Pasajes de Legacy',daTerminos:'T\u00e9rminos de tus glosarios',legacy:'Legacy',segmentos:'Segmentos',contexto:'Contexto',listas:'Normas ya aprendidas',revision:'Tu revisi\u00f3n'};
const usd=c=>(c<0.995?c.toFixed(3):c.toFixed(2)).replace('.',',')+' $';
const NOMBRE_MOD=id=>{for(const k in S.aiInfo){const i=S.aiInfo[k];if(i&&i.modelId===id&&i.label)return i.label}return String(id||'').replace(/^claude-/,'')};
const ESF_TXT={high:'alto',medium:'medio',low:'bajo'};
const seg=ms=>ms==null?'':ms<60000?Math.round(ms/1000)+' s':Math.floor(ms/60000)+' min '+String(Math.round(ms%60000/1000)).padStart(2,'0')+' s';
/* Qu\u00e9 modelo respondi\u00f3 de verdad: el que confirma la plataforma o, si no lo confirma, solo el nivel. */
function quienResp(mo,r){
  const ped=mo.model||'';
  if(r&&r.modelApplied)return{pedido:ped,resp:r.modelApplied,conf:true};
  return{pedido:ped,resp:'',conf:false,txt:`${NOMBRE_MOD(ped)} (pedido)`};
}
async function registrar(op,origen,prompt,outLen,usage,mo,q,dur,lote,partes){
  q=q||quienResp(mo||{},null);
  try{await db.collection('uso').add({fecha:Date.now(),docId:origen.docId||'',doc:origen.doc||'',tid:origen.tid||'',tanda:origen.tanda||'',op,modelo:q.resp||q.pedido||'',pedido:q.pedido||'',conf:!!q.conf,esfuerzo:(mo&&mo.effort)||'',dur:dur||0,lote:!!lote,coste:usage&&typeof usage.coste==='number'?usage.coste:null,tin:usage?usage.in:Math.round(String(prompt).length/3),tout:usage?usage.out:Math.round(outLen/3),cr:usage&&usage.cr||0,cw:usage&&usage.cw||0,real:!!usage,partes:partes?medirPartes(partes):null})}catch{}
}
/* En qu\u00e9 se va la entrada: media por parte del env\u00edo, por tipo de operaci\u00f3n (las registradas desde esta versi\u00f3n). */
function tablaPartes(U){
  const G=new Map();for(const u of U){if(!u.partes)continue;const op=u.op.replace(/ \(diferido\)$/,'');if(!G.has(op))G.set(op,[]);G.get(op).push(u.partes)}
  if(!G.size)return'';
  const filas=[];for(const[op,L]of G){const sum={};for(const p of L)for(const k in p)sum[k]=(sum[k]||0)+p[k];const E=Object.entries(sum).map(([k,v])=>[k,Math.round(v/L.length)]).sort((a,b)=>b[1]-a[1]),tot=E.reduce((a,x)=>a+x[1],0);
    filas.push(`<tr><td>${esc(op)}</td><td class="num">${L.length}</td><td class="num">${fN(tot)}</td><td>${E.map(([k,n])=>`${esc(PARTE_NOM[k]||k)} ${fN(n)} (${Math.round(n/tot*100)} %)`).join(' \u00b7 ')}</td></tr>`)}
  return`<section class="panel"><h3>En qu\u00e9 se va la entrada</h3><p class="note">Media por operaci\u00f3n, en tokens estimados (un token \u2248 3 caracteres), seg\u00fan las partes de cada env\u00edo.</p><div class="scroll"><table class="stack"><thead><tr><th>Operaci\u00f3n</th><th>Env\u00edos</th><th>Media</th><th>Partes</th></tr></thead><tbody>${filas.join('')}</tbody></table></div></section>`;
}
function vGasto(){
  if(!db)return`<div class="empty">${esc(S.dbMsg)}</div>`;
  const U=S.uso,sum=L=>L.reduce((a,u)=>({n:a.n+1,tin:a.tin+u.tin,tout:a.tout+u.tout,c:a.c+coste(u)}),{n:0,tin:0,tout:0,c:0});
  const grupo=(L,key,lab)=>{const m=new Map();for(const u of L){const k=key(u);if(!m.has(k))m.set(k,{lab:lab(u),L:[]});m.get(k).L.push(u)}return[...m.values()].map(g=>({lab:g.lab,...sum(g.L)})).sort((a,b)=>b.c-a.c)};
  const tab=(tit,col,G)=>G.length?`<section class="panel"><h3>${tit}</h3><div class="scroll"><table class="stack"><thead><tr><th>${col}</th><th>Operaciones</th><th>Tokens de entrada</th><th>Tokens de salida</th><th>Coste en API</th></tr></thead><tbody>${G.map(g=>`<tr><td>${esc(g.lab)}</td><td class="num">${g.n}</td><td class="num">${fN(g.tin)}</td><td class="num">${fN(g.tout)}</td><td class="num">${usd(g.c)}</td></tr>`).join('')}</tbody></table></div></section>`:'';
  const T=sum(U),d=curDoc(),D=d?U.filter(u=>u.docId===d.id):[],hoy=new Date().toDateString(),H=sum(U.filter(u=>new Date(u.fecha).toDateString()===hoy));
  const est=U.some(u=>!u.real);
  const kpi=(l,v,s2)=>`<div class="card" style="flex:1;min-width:180px"><span class="note">${l}</span><strong style="font-size:26px;line-height:1.1">${v}</strong><span class="note">${s2}</span></div>`;
  return`<h2>Gasto de tokens</h2>
  <p class="sub">Cada llamada a la IA queda anotada aqu\u00ed (y en UMBRA \u203a Ajustes \u203a Uso de IA). Se guardan los tokens reales que informa cada proveedor, con el razonamiento y la cach\u00e9, y el coste con los precios de UMBRA. ${est?'Las cifras con \u00ab\u2248\u00bb son estimaciones (un token \u2248 3 caracteres): es lo que ocurre con las operaciones hechas en Pretraducciones de claude.ai, que no informa del consumo real. En ellas la salida no incluye el razonamiento interno del modelo, as\u00ed que el consumo real es algo mayor. ':''}El coste sale de los precios de cada modelo en UMBRA (Ajustes \u203a Uso de IA \u203a Precios); el de las operaciones antiguas, de los precios de la API de Anthropic.</p>
  ${S.flash.gasto?`<div class="msg ok">${esc(S.flash.gasto)}</div>`:''}
  ${U.length?`<div class="row" style="align-items:stretch;margin-bottom:16px">${kpi('Total',usd(T.c),`${fN(T.tin)} de entrada \u00b7 ${fN(T.tout)} de salida \u00b7 ${T.n} operaciones`)}${kpi('Hoy',usd(H.c),`${fN(H.tin+H.tout)} tokens \u00b7 ${H.n} operaciones`)}${d?kpi('Documento abierto',usd(sum(D).c),`${fN(sum(D).tin+sum(D).tout)} tokens \u00b7 ${D.length} operaciones`):''}</div>
  ${tab('Por operaci\u00f3n','Operaci\u00f3n',grupo(U,u=>u.op,u=>u.op))}
  ${tablaPartes(U)}
  ${tab('Por documento','Documento',grupo(U,u=>u.docId||u.doc,u=>u.doc||'(sin documento)'))}
  ${d&&D.length?tab(`Por tanda \u00b7 ${esc(d.nombre)}`,'Tanda',grupo(D,u=>u.tid,u=>u.tanda||'')):''}
  ${tab('Por modelo','Modelo',grupo(U,u=>u.modelo,u=>u.modelo||'(desconocido)'))}
  <section class="panel"><h3>\u00daltimas operaciones</h3><div class="scroll"><table class="stack"><thead><tr><th>Cu\u00e1ndo</th><th>Documento</th><th>Tanda</th><th>Operaci\u00f3n</th><th>Modelo que respondi\u00f3</th><th>Tiempo</th><th>Entrada</th><th>Salida</th><th>Coste</th></tr></thead><tbody>${U.slice(-40).reverse().map(u=>`<tr><td class="note">${esc(new Date(u.fecha).toLocaleString('es-ES',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}))}</td><td>${esc(u.doc)}</td><td>${esc(u.tanda)}</td><td>${esc(u.op)}</td><td class="note">${esc(NOMBRE_MOD(u.modelo))}${u.conf?' \u2713':u.pedido!=null&&u.pedido!==''?' (pedido, sin confirmar)':''}${u.esfuerzo?' \u00b7 '+esc(ESF_TXT[u.esfuerzo]||u.esfuerzo):''}</td><td class="num">${u.dur?seg(u.dur):''}</td><td class="num">${u.real?'':'\u2248 '}${fN(u.tin)}</td><td class="num">${u.real?'':'\u2248 '}${fN(u.tout)}</td><td class="num">${usd(coste(u))}</td></tr>`).join('')}</tbody></table></div></section>
  ${S.confirm==='gasto'?`<div class="confirm">\u00bfBorrar todo el registro de gasto?<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="siGasto">Borrar</button></div>`:`<button class="ghost dan" data-act="borrarGasto">Borrar el registro</button>`}`:'<p class="empty">Todav\u00eda no hay ninguna operaci\u00f3n registrada. Las que hiciste antes de esta versi\u00f3n no se anotaron.</p>'}`;
}
function vDatos(){
  if(!db)return`<div class="empty">${esc(S.dbMsg)}</div>`;
  const R=S.reglas,c=f=>R.filter(f).length,kb=Math.round(S.refs.reduce((a,r)=>a+bytes(String(r.contenido||'')),0)/1024);
  const conf=(k,txt)=>S.confirm==='datos:'+k?`<div class="confirm">${txt}<span class="sp"></span><button data-act="noConf">Cancelar</button><button class="pri" data-act="siDatos" data-v="${k}">Borrar</button></div>`:'';
  const fila=(tit,det,btns,k,txt)=>`<div class="card" style="margin:10px 0"><div class="row"><div style="flex:1;min-width:220px"><h3 style="font-size:17px">${tit}</h3><div class="note">${det}</div></div>${btns}</div>${k?conf(k,txt):''}</div>`;
  return`<h2>Datos guardados en la app</h2>
  <p class="sub">La app guarda sus datos en tu cuenta, aparte de cualquier conversaci\u00f3n. Aqu\u00ed puedes hacer una copia y borrar lo que ya no necesites. Borrar no se puede deshacer.</p>
  ${S.flash.datos?`<div class="msg">${esc(S.flash.datos)}</div>`:''}
  ${S.run&&S.run.tid==='datos'?`<p><span class="spin"></span><span id="runmsg">${esc(S.run.msg)}</span></p>`:''}
  ${fila('Copia de seguridad','Todos los documentos con sus tandas, referencias, normas, manual editado y ajustes, en un archivo .json. Contiene tus textos completos, sin enmascarar: gu\u00e1rdala en un lugar seguro. No lleva tus claves de API ni el c\u00f3digo de enlace de DeepL Assistant.',`<button class="pri" data-act="exportar">Descargar copia</button>`)}
  ${fila('Importar una copia','Carga un archivo .json descargado de Pretraducir, de Pretraducciones en claude.ai o de su versi\u00f3n independiente. Lo que tenga el mismo identificador se sustituye; lo dem\u00e1s se conserva.',`<input type="file" accept=".json,application/json" data-file="importar" aria-label="Importar copia">`)}
  ${fila(`Documentos (${S.docs.length})`,'Cada documento con su nombre, sus tandas, tu traducci\u00f3n, las pretraducciones y tus revisiones.',`<button class="dan" data-act="datos" data-v="docs"${S.docs.length?'':' disabled'}>Borrar todos</button>`,'docs',`\u00bfBorrar los ${S.docs.length} documentos y todas sus tandas?`)}
  ${fila(`Referencias (${S.refs.length} \u00b7 ${fN(kb)} KB)`,'Bitextos y textos adjuntos, de consulta o de estilo.',`<button class="dan" data-act="datos" data-v="refs"${S.refs.length?'':' disabled'}>Borrar todas</button>`,'refs',`\u00bfBorrar las ${S.refs.length} referencias?`)}
  ${fila('Normas, t\u00e9rminos y preferencias',`${c(r=>r.estado==='activa')} en el manual \u00b7 ${c(r=>r.estado==='propuesta')} por decidir \u00b7 ${c(r=>r.estado==='rechazada')} descartadas \u00b7 ${c(r=>r.estado==='vetada')} borradas definitivamente (no se ven, pero la IA no las vuelve a proponer). Si las olvidas, la IA podr\u00e1 volver a proponerlas.`,`<button data-act="datos" data-v="vet"${c(r=>r.estado==='vetada')?'':' disabled'}>Olvidar las borradas definitivamente</button><button data-act="datos" data-v="rech"${c(r=>r.estado==='rechazada')?'':' disabled'}>Olvidar las descartadas</button><button data-act="datos" data-v="prop"${c(r=>r.estado==='propuesta')?'':' disabled'}>Borrar las por decidir</button><button class="dan" data-act="datos" data-v="reglas"${R.length?'':' disabled'}>Borrar todas</button>`,['vet','rech','prop','reglas'].find(k=>S.confirm==='datos:'+k),{vet:'\u00bfOlvidar las propuestas borradas definitivamente? La IA podr\u00e1 volver a proponerlas.',rech:'\u00bfBorrar las propuestas descartadas? La IA podr\u00e1 volver a proponerlas.',prop:'\u00bfBorrar las propuestas por decidir?',reglas:'\u00bfBorrar todas las normas, t\u00e9rminos y preferencias aprendidos? El manual volver\u00e1 a ser solo el del proyecto.'}[(S.confirm||'').slice(6)])}
  ${(()=>{const G=Object.entries(S.glosEtq||{}).sort((a,b)=>a[0].localeCompare(b[0],'es'));if(S.glosVer&&!S.glosTodosP)setTimeout(()=>glosCasos().then(glosCasosTodos).catch(()=>{}),0);return fila(`Glosario de etiquetas (${G.length})`,'Las formas espa\u00f1olas de nombres enmascarados que has confirmado o corregido. Valen en todos los documentos: un nombre que ya est\u00e1 aqu\u00ed no hay que volver a traducirlo.',`${G.length&&S.ajustes.daToken?`<button data-act="daAj" data-v="glos" title="Lo copia en el glosario \u00abPretraducciones (etiquetas)\u00bb de DeepL Assistant (Ajustes \u203a Glosarios)">Enviar a DeepL Assistant</button>`:''}<button data-act="glosVer"${G.length?'':' disabled'}>${S.glosVer?'Ocultar':'Ver'}</button><button class="dan" data-act="datos" data-v="glos"${G.length?'':' disabled'}>Borrar el glosario</button>`,'glos',`\u00bfBorrar los ${G.length} nombres del glosario de etiquetas?`)+(S.glosVer&&G.length?`<div class="scroll" style="max-height:340px"><table class="stack"><thead><tr><th>Original</th><th>Forma espa\u00f1ola</th><th></th></tr></thead><tbody>${G.map(([k,v])=>`<tr><td>${esc(glosVis(k))}</td><td>${esc(v)}</td><td><button class="sm ghost dan" data-act="glosQuitar" data-v="${esc(k)}">Quitar</button></td></tr>`).join('')}</tbody></table></div>`:'')})()}
  ${fila('Manual base',S.manualBase==null?'Todav\u00eda no hay ninguno: c\u00e1rgalo en la pesta\u00f1a Manual.':(S.manualMeta||{}).origen===DPL_ORIGEN?manOrigen()+'.':'Lo has cargado o editado en Pretraducir.','')}
  ${fila('Todo','Documentos, referencias, normas, manual editado y ajustes. La app quedar\u00e1 como reci\u00e9n instalada.',`<button class="dan" data-act="datos" data-v="todo">Borrar todo</button>`,'todo','\u00bfBorrar todos los datos de la app? Descarga antes una copia si puedes necesitarlos.')}`;
}
async function borrarDatos(k){
  const pasos=[];
  if(k==='docs'||k==='todo')pasos.push('docs');
  if(k==='refs'||k==='todo')pasos.push('refs');
  if(k==='reglas'||k==='todo')pasos.push('reglas');
  if(k==='rech'||k==='prop'||k==='vet')pasos.push(k);
  if(k==='glos'||k==='todo')pasos.push('glos');
  if(k==='todo')pasos.push('config');
  S.run={tid:'datos',ctl:new AbortController(),msg:'Borrando\u2026'};render();
  let n=0;
  const del=async path=>{await db.doc(path).delete();n++;if(n%10===0){S.run.msg=`Borrando\u2026 ${n}`;updRun()}};
  try{
    for(const p of pasos){
      if(p==='glos'){await del('config/glosEtq');S.glosEtq={};S.glosOrig={}}
      if(p==='docs'){for(const d of S.docs.slice()){const ts=await db.collection(`docs/${d.id}/tandas`).get();for(const x of ts.docs)await del(`docs/${d.id}/tandas/${x.id}`);await del('docs/'+d.id)}}
      if(p==='refs')for(const r of S.refs.slice())await del('refs/'+r.id);
      if(p==='reglas')for(const r of S.reglas.slice())await del('reglas/'+r.id);
      if(p==='rech'||p==='prop'||p==='vet')for(const r of S.reglas.filter(r=>r.estado===({rech:'rechazada',prop:'propuesta',vet:'vetada'})[p]))await del('reglas/'+r.id);
      if(p==='config'){await del('config/manual');await del('config/ajustes');for(const u of S.uso.slice())await del('uso/'+u.id)}
    }
    S.flash.datos=`Hecho: ${n} elemento${n===1?'':'s'} borrado${n===1?'':'s'}.`;
    if(k==='todo'||k==='docs'){S.drafts={};S.enviado={};S.selR.clear()}
  }catch(e){S.flash.datos=`Se borraron ${n} elementos y luego fall\u00f3 uno (${e&&e.code||'error'}). Vuelve a intentarlo.`}
  S.run=null;render();
}
async function importar(txt){
  let j;try{j=JSON.parse(String(txt).replace(/^\uFEFF/,''))}catch{return flash('datos','El archivo no es una copia v\u00e1lida.')}
  if(j&&!Array.isArray(j.docs)&&(Array.isArray(j.glossaries)||Array.isArray(j.bitexts)))return flash('datos','Es una copia de DeepL Assistant: imp\u00f3rtala en la pesta\u00f1a Manual, con \u00abImportar de DeepL Assistant\u00bb.');
  if(!j||!Array.isArray(j.docs))return flash('datos','El archivo no es una copia de esta app.');
  S.run={tid:'datos',ctl:new AbortController(),msg:'Importando\u2026'};render();
  const vacia=!j.docs.length&&!(j.refs||[]).length&&!(j.reglas||[]).length&&!Object.keys(j.glosEtq||{}).length;
  if(vacia)return flash('datos','Esta copia est\u00e1 vac\u00eda: no tiene documentos, referencias, normas ni glosario. Se descarg\u00f3 desde una vista de la app sin datos: vuelve a descargarla desde la que tiene tus documentos.');
  let n=0;const tick=()=>{n++;if(n%10===0){S.run.msg=`Importando\u2026 ${n}`;updRun()}};
  const cu={d:0,t:0,r:0,n:0,g:0};
  try{
    for(const d of j.docs){const{tandas=[],id,...meta}=d||{};if(!id)continue;await db.doc('docs/'+id).set(meta);tick();cu.d++;for(const t of tandas){const{id:tid,...td}=t||{};if(tid){await db.doc(`docs/${id}/tandas/${tid}`).set(td);tick();cu.t++}}}
    for(const r of j.refs||[]){const{id,...rd}=r||{};if(id){await db.doc('refs/'+id).set(rd);tick();cu.r++}}
    for(const r of j.reglas||[]){const{id,...rd}=r||{};if(id){await db.doc('reglas/'+id).set(rd);tick();cu.n++}}
    if(typeof j.manualBase==='string'){await db.doc('config/manual').set({texto:j.manualBase,fecha:Date.now()});tick()}
    if(j.ajustes&&typeof j.ajustes==='object'){const{daToken:_x,...aj}=j.ajustes;await db.doc('config/ajustes').set({...aj,daToken:S.ajustes.daToken||''});tick()}
    if(j.glosEtq&&typeof j.glosEtq==='object'){await db.doc('config/glosEtq').set({o:{...(S.glosOrig||{}),...(j.glosOrig&&typeof j.glosOrig==='object'?j.glosOrig:{})},e:{...S.glosEtq,...j.glosEtq},g:{...(S.glosGram||{}),...(j.glosGram&&typeof j.glosGram==='object'?j.glosGram:{})},fecha:Date.now()});tick();cu.g=Object.keys(j.glosEtq).length}
    S.flash.datos=`Copia importada: ${copiaResumen(cu.d,cu.t,cu.r,cu.n,cu.g)}.`;
  }catch(e){S.flash.datos=`Se importaron ${n} elementos y luego fall\u00f3 uno (${e&&e.code||'error'}).`}
  S.run=null;render();
}
const copiaResumen=(d,t,r,n,g)=>[`${d} documento${d===1?'':'s'} (${t} tanda${t===1?'':'s'})`,`${r} referencia${r===1?'':'s'}`,`${n} norma${n===1?'':'s'} y t\u00e9rmino${n===1?'':'s'}`,`${g} nombre${g===1?'':'s'} en el glosario de etiquetas`].join(', ');
async function exportar(){
  S.run={tid:'datos',ctl:new AbortController(),msg:'Preparando la copia\u2026'};render();
  try{
    // Todo se lee de nuevo de la base de datos, no de lo que la pantalla tenga cargado en ese momento.
    const filas=async p=>(await db.collection(p).get()).docs.map(x=>({...x.data(),id:x.id}));
    const uno=async p=>{try{const x=await db.doc(p).get();return x.exists?x.data():null}catch{return null}};
    const docs=[];
    for(const d of await filas('docs'))docs.push({...d,tandas:await filas(`docs/${d.id}/tandas`)});
    const refs=await filas('refs'),reglas=await filas('reglas'),man=await uno('config/manual'),gl=await uno('config/glosEtq')||{};
    const glosEtq=gl.e&&typeof gl.e==='object'?gl.e:{},glosGram=gl.g&&typeof gl.g==='object'?gl.g:{},glosOrig=gl.o&&typeof gl.o==='object'?gl.o:{};
    const{daToken:_dt,...ajustesCopia}=S.ajustes||{};   // el c\u00f3digo de enlace de DeepL Assistant no sale en la copia (las claves de API nunca est\u00e1n aqu\u00ed)
    const copia={app:'Pretraducciones con tu estilo',version:1,fecha:new Date().toISOString(),docs,refs,reglas,manualBase:man&&typeof man.texto==='string'?man.texto:(S.manualBase||S.manualFile||null),ajustes:ajustesCopia,uso:S.uso,glosEtq,glosGram,glosOrig};
    const nT=docs.reduce((a,d)=>a+d.tandas.length,0),nG=Object.keys(glosEtq).length;
    S.run=null;render();
    if(!docs.length&&!refs.length&&!reglas.length&&!nG)return flash('datos','No he descargado nada: en este navegador Pretraducir no tiene documentos, referencias, normas ni glosario.');
    S.flash.datos=`Copia con ${copiaResumen(docs.length,nT,refs.length,reglas.length,nG)}.`;
    if(!downloads)return flash('datos','Esta vista no permite descargar archivos.');
    await downloads.save({filename:'pretraducciones_copia_'+new Date().toISOString().slice(0,10)+'.json',data:JSON.stringify(copia,null,1)});render();
  }catch(e){S.run=null;if(!(e&&e.code==='declined'))flash('datos','No se pudo preparar la copia ('+(e&&e.code||'error')+').')}
}

function vLegacy(){
  const mems=memorias();
  return`<h2>Buscar en Legacy</h2><p class="sub">${esc(S.legacyMsg)}${mems.length?` + ${mems.length} memoria${mems.length>1?'s':''} adicional${mems.length>1?'es':''} (${fN(mems.reduce((a,m)=>a+m.tm.n,0))} segmentos)`:''}. La IA no recibe Legacy entero: en cada tanda, la app busca aqu\u00ed en tu navegador y le env\u00eda solo lo que coincide. Para a\u00f1adir m\u00e1s memoria, adjunta bitextos en Referencias con el uso \u00abMemoria de traducci\u00f3n\u00bb.</p>
  <div class="row"><input type="search" id="lq" data-draft="lq" placeholder="Frase exacta, p. ej. Review Conference" style="flex:1;min-width:220px" aria-label="Buscar en Legacy">
  <select id="llado" aria-label="Idioma"><option value="en">en ingl\u00e9s</option><option value="es"${S.drafts.llado==='es'?' selected':''}>en espa\u00f1ol</option></select></div>
  <div id="lres"></div>
  <label>${S.legacy?'Cargar otro archivo de Legacy':'Cargar tu Legacy'} (TXT: original, tabulador y traducci\u00f3n; se guarda en este navegador${S.legacy?' y sustituye al actual':''})</label><input type="file" accept=".txt,.tsv,text/plain" data-file="legacy" aria-label="Cargar Legacy">`;
}
function pintarBusqueda(){
  const el=$('#lres');if(!el)return;
  const q=S.drafts.lq||'';if(!q.trim()||!memTMs().length){el.innerHTML='';return}
  const r=[];for(const m of memTMs())for(const i of buscarIdx(q,40,S.drafts.llado||'en',m.tm)){if(r.length>=60)break;r.push([m,i])}
  const varias=memTMs().length>1;
  el.innerHTML=r.length?`<p class="note">${r.length} coincidencias, las m\u00e1s cortas primero${varias?', primero las de tus memorias adicionales':''}.</p><table class="stack"><thead><tr>${varias?'<th>Memoria</th>':''}<th>Ingl\u00e9s</th><th>Espa\u00f1ol</th></tr></thead><tbody>${r.map(([m,i])=>`<tr>${varias?`<td class="note">${esc(m.nom)}</td>`:''}<td>${esc(m.tm.en[i])}</td><td>${esc(m.tm.es[i])}</td></tr>`).join('')}</tbody></table>`:'<p class="note">Sin coincidencias.</p>';
}

/* ---------- Crear documento ---------- */
function parseModelo(t){return String(t||'').replace(/\r/g,'').split('\n').filter(l=>l.trim()).map(l=>{const i=l.indexOf('\t');return i<0?null:[l.slice(0,i).trim(),l.slice(i+1).split('\t')[0].trim()]}).filter(x=>x&&x[0])}
function parsePend(t){return String(t||'').replace(/\r/g,'').split('\n').map(l=>l.split('\t')[0].trim()).filter(Boolean)}
/* The blocks of the encargo brought from DeepL Assistant (S.daCortes), while the pending segments are still those. -> ch | null */
function cortesDA(pen){
  const c=S.daCortes;if(!c||!Array.isArray(c.cuts)||!c.cuts.length)return null;
  if(c.cuts.reduce((a,n)=>a+n,0)!==pen.length||pen[0]!==c.first||pen[pen.length-1]!==c.last)return null;
  let i=0;return c.cuts.map(n=>{const x=[i,n];i+=n;return x});
}
function plan(pen,raw){
  const da=cortesDA(pen);if(da)return{tam:Math.max(...da.map(c=>c[1])),forz:false,ch:da,da:true};
  if(raw==='crec'){
    // Tandas crecientes: las dos primeras, de 15 (aprendes pronto de tus revisiones); el resto, de 40 (menos coste fijo por segmento).
    const n=pen.length,ch=[];let i=0;for(let k=0;k<2&&i<n;k++){ch.push([i,Math.min(15,n-i)]);i+=15}
    if(i<n)for(const[a,b]of chunk(n-i,40))ch.push([a+i,b]);
    return{tam:40,forz:false,ch,crec:true};
  }
  const v=String(raw??'').trim();let tam=+v>=1?Math.floor(+v):Math.max(1,pen.length),forz=false;
  const b=bytes(pen.join('\n'));
  if(b>80000){const mx=Math.ceil(pen.length/Math.ceil(b/80000));if(tam>mx){tam=mx;forz=true}}
  return{tam,forz,ch:chunk(pen.length,tam)};
}
/* Lo que cuesta, m\u00e1s o menos, cada segmento con este reparto (modo econ\u00f3mico, sin contar tu parte revisada, que crece
   con el documento): el coste fijo de cada env\u00edo (instrucciones, manual, Legacy) se reparte entre los segmentos de la tanda. */
function costeSegmento(p,ch){
  if(!p.length||!ch.length||!(S.manualBase??S.manualFile))return'';
  if(!costeSegmento.fijo){try{const MP=manualPartes(ctxManual(''));costeSegmento.fijo=Math.round((INSTR.length+formato().length+MP.prosa.length)/3)+2500}catch{return''}}
  const media=p.reduce((a,x)=>a+x.length,0)/p.length/3,porT=ch.reduce((a,c)=>a+c[1],0)/ch.length;
  const ent=Math.round(costeSegmento.fijo/porT+media*1.6),sal=Math.round(media*1.2+(S.ajustes.notas==='completas'?400:S.ajustes.notas==='ninguna'?5:150)/porT);
  const pr=(S.aiInfo.pretrad||{}).price,c=pr&&typeof pr.in==='number'&&typeof pr.out==='number'?(ent*pr.in+sal*pr.out)/1e6:coste({modelo:(S.aiInfo.pretrad||{}).modelId||'',tin:ent,tout:sal});
  return`\u2248 ${fN(ent)} tokens de entrada y ${fN(sal)} de salida por segmento${c?` (unos ${usd(c*100)} cada 100 segmentos)`:''}`;
}
function planTxt(m,p,raw){
  if(!m.length&&!p.length)return'';
  const{ch,forz,da}=plan(p,raw);
  let t=`${fN(m.length)} segmentos tuyos \u00b7 ${fN(p.length)} pendientes`;
  if(da)t+=` \u2192 ${ch.length===1?'una tanda':ch.length+' tandas'}: los bloques del encargo de DeepL Assistant`;
  else if(ch.length)t+=ch.length===1?' \u2192 una sola tanda con todos':` \u2192 ${ch.length} tandas de ${[...new Set(ch.map(c=>c[1]))].join(' y ')} segmentos`;
  const est=costeSegmento(p,ch);if(est)t+='. '+est;
  if(forz)t+=' (el original es demasiado largo para guardarlo en una sola tanda, as\u00ed que se reparte en las m\u00ednimas posibles)';
  else if(ch.length&&Math.max(...ch.map(c=>c[1]))>120)t+='. Con tandas tan largas, la respuesta de la IA puede cortarse: si faltan segmentos, usa \u00abCompletar los que faltan\u00bb';
  return t;
}
/* Tandas siguientes a t sin pretraducir ni en cola, seguidas. */
function siguientesLibres(t){const T=S.tandas.filter(x=>x.n>t.n).sort((a,b)=>a.n-b.n),o=[];for(const x of T){if(x.borrador||x.lote||x.modelo)break;o.push(x)}return o}
/* Cu\u00e1nto de tu parte revisada va en modo econ\u00f3mico: 24.000 bytes, salvo que hayas aceptado el experimento (fase 6.4). */
const revMax=()=>S.ajustes.experimento&&S.ajustes.experimento.revMax?S.ajustes.experimento.revMax:S.ajustes.revMax||24000;
const MOD_MAX=150000;   // bytes of the model translation that go whole (about 37,000 tokens)
const tamNuevo=()=>S.drafts['n-crec']?'crec':S.drafts['n-tam'];
function chunk(n,tam){if(!n)return[];const k=Math.ceil(n/tam),sz=Math.ceil(n/k),o=[];for(let i=0;i<n;i+=sz)o.push([i,Math.min(sz,n-i)]);return o}
/* Borra una tanda (o esa y todas las siguientes) y renumera lo que queda detr\u00e1s para que los segmentos sigan seguidos. */
/* The cards (rules) learned from one tanda. A tanda id (t003) is reused after deleting and is the same in every document,
   so the id alone is not enough: the document must match and the card must be newer than the tanda (tanda.creada). */
function reglasDeTanda(t){
  return S.reglas.filter(r=>{const o=r.origen;if(!o||o.tid!==t.id||o.borrada)return false;
    if(o.docId&&S.docId&&o.docId!==S.docId)return false;
    return !(t.creada&&r.fecha&&r.fecha<t.creada)});
}
/* Deleting tandas: their cards stay (the translator's work), but they stop pointing at a tanda that no longer exists;
   with quitar, the ones still waiting for a decision are deleted too. */
async function soltarReglas(fuera,quitar){
  let quitadas=0;
  for(const x of fuera){
    for(const r of reglasDeTanda(x)){
      if(quitar&&r.estado==='propuesta'){await db.doc('reglas/'+r.id).delete();quitadas++}
      else await db.doc('reglas/'+r.id).update({origen:{...r.origen,tid:'',borrada:true}});
    }
  }
  return quitadas;
}
async function borrarTandas(t,todas,quitar){
  const d=curDoc(),T=S.tandas,i=T.indexOf(t);if(!d||i<0)return;
  const fuera=todas?T.slice(i):[t],ids=new Set(fuera.map(x=>x.id));
  if(S.run&&ids.has(S.run.tid))return flash(t.id,'Det\u00e9n primero la operaci\u00f3n en curso.');
  const nSeg=fuera.reduce((a,x)=>a+x.origen.length,0);
  let quitadas=0;
  try{
    quitadas=await soltarReglas(fuera,quitar);
    for(const x of fuera)await db.doc(`docs/${d.id}/tandas/${x.id}`).delete();
    let ini=t.ini,et=T.slice(0,i).filter(x=>!x.modelo).reduce((a,x)=>Math.max(a,x.etq||0),0);
    for(const x of T.slice(i+1).filter(x=>!ids.has(x.id))){const data={};if(x.ini!==ini)data.ini=ini;if(!x.modelo&&x.etq!==++et)data.etq=et;if(Object.keys(data).length)await db.doc(`docs/${d.id}/tandas/${x.id}`).update(data);ini+=x.origen.length}
    await db.doc('docs/'+d.id).update({total:Math.max(0,(d.total||0)-nSeg)});
    const resto=T.filter(x=>!ids.has(x.id));S.sel=(T.slice(0,i).reverse().find(x=>!ids.has(x.id))||resto[0]||{}).id||null;S.confirm=null;
    flash('doc',`Borrad${fuera.length>1?'as '+fuera.length+' tandas':'a la tanda'} (${fN(nSeg)} segmentos).${quitadas?` Quitadas tambi\u00e9n ${quitadas} propuesta${quitadas>1?'s':''} sin decidir.`:''}`);
  }catch(e){flash(t.id,'No se pudo borrar ('+(e&&e.code||'error')+').')}
}
async function anadirSeg(){
  const pen=parsePend(S.drafts['as-pen']);
  if(!pen.length){S.flash.addSeg='Pega primero los segmentos.';render();return}
  const{ch}=plan(pen,S.drafts['as-tam']),d=curDoc(),T=S.tandas,last=T[T.length-1];
  let n=last?last.n:0,ini=last?last.ini+last.origen.length:1,et=T.filter(x=>!x.modelo).reduce((a,x)=>Math.max(a,x.etq||0),0),first=null;
  try{
    for(const[a,len]of ch){n++;et++;const id='t'+String(n).padStart(3,'0');first=first||id;await db.doc(`docs/${d.id}/tandas/${id}`).set({n,ini,modelo:false,etq:et,origen:pen.slice(a,a+len),borrador:null,revisada:null,estado:'pendiente',creada:Date.now()});ini+=len}
    await db.doc('docs/'+d.id).update({total:(d.total||0)+pen.length});
    delete S.drafts['as-pen'];delete S.drafts['as-tam'];S.flash.addSeg='';S.addSeg=false;S.sel=first;
    S.flash.doc=`A\u00f1adidos ${pen.length} segmentos en ${ch.length} tanda${ch.length>1?'s':''}.`;render();
  }catch(e){S.flash.addSeg='No se pudieron a\u00f1adir ('+(e&&e.code||'error')+').';render()}
}
async function crear(){
  const nom=clean(S.drafts['n-nom']),mod=parseModelo(S.drafts['n-mod']),pen=parsePend(S.drafts['n-pen']),{tam,ch}=plan(pen,tamNuevo());
  if(!nom)return flash('nuevo','Ponle un nombre al documento.');
  if(!pen.length)return flash('nuevo','Pega los segmentos pendientes del original.');
  // Sin enmascarar is the translator's choice for one document (UMBRA's second exception): asked once, here.
  if(S.drafts['n-mask']===false&&S.confirm!=='nomask-ok'){S.confirm='nomask-new';render();return}
  S.confirm=null;
  const id=fname(nom).toLowerCase().slice(0,40)+'-'+Date.now().toString(36);
  S.flash.nuevo='';
  try{
    await db.doc('docs/'+id).set({nombre:nom,creado:Date.now(),tam,total:mod.length+pen.length,mask:{...MK_NUEVO(),on:S.drafts['n-mask']!==false}});
    let n=0,ini=1,et=0;
    for(let i=0;i<mod.length;i+=120){const p=mod.slice(i,i+120);n++;await db.doc(`docs/${id}/tandas/t${String(n).padStart(3,'0')}`).set({n,ini,modelo:true,etq:0,origen:p.map(x=>x[0]),revisada:p.map(x=>x[1]),estado:'revisada'});ini+=p.length}
    for(const[a,len]of ch){n++;et++;await db.doc(`docs/${id}/tandas/t${String(n).padStart(3,'0')}`).set({n,ini,modelo:false,etq:et,origen:pen.slice(a,a+len),borrador:null,revisada:null,estado:'pendiente',creada:Date.now()});ini+=len}
    for(const k of['n-nom','n-mod','n-pen','n-tam','n-mask','n-crec'])delete S.drafts[k];
    S.daCortes=null;S.creating=false;abrirDoc(id);
  }catch(e){flash('nuevo',e&&e.code==='quota_exceeded'?dbErr(e):'No se pudo crear el documento ('+(e&&e.code||'error')+').')}
}

/* The entries of the translator's DeepL Assistant glossaries (read with "Leer los nombres de mis glosarios") whose
   English appears in these originals and that are not hidden behind a tag (those come back in Spanish on their own).
   Each line goes masked like the document: a name in it is a tag. -> { txt, n } */
function daTerminos(origs,M){
  const L=(S.nombresDAcfg&&S.nombresDAcfg.L)||[];if(!L.length)return{txt:'',n:0};
  const low=origs.join('\n').toLowerCase(),out=[],ya=new Set();let b=0;
  const borde=c=>!c||!/[\p{L}\p{N}]/u.test(c);
  for(const x of L){
    const k=String(x.t||'').trim(),es=String(x.e||'').trim(),kl=k.toLowerCase();if(k.length<3||!es||ya.has(kl))continue;
    let i=low.indexOf(kl),hit=false;
    while(i>=0&&!hit){hit=borde(low[i-1])&&borde(low[i+kl.length]);i=low.indexOf(kl,i+1)}
    if(!hit)continue;
    if(M&&M.mask(k,'en')!==k&&!/\p{L}/u.test(Masker.sinEtiquetas(M.mask(k,'en'))))continue;   // a name already behind a tag
    const l=`- ${M?M.mask(k,'en'):k} = ${M?M.mask(es,'es'):es}`;if(b+l.length>12000||out.length>=150)break;
    out.push(l);ya.add(kl);b+=l.length+1;
  }
  return{txt:out.join('\n'),n:out.length};
}
/* ---------- Pretraducir ---------- */
/* El env\u00edo, en dos bloques. A: lo que no cambia de una tanda a otra (instrucciones, formato, reglas del
   enmascaramiento y la prosa del manual), id\u00e9ntico car\u00e1cter a car\u00e1cter para aprovechar la cach\u00e9. B: lo de esta tanda. */
function buildPrompt(t,idxs,M0){
  const M=M0||mkIdent,d=curDoc(),src={},eco=ECO(),tools=aiTools()&&!eco;
  // Con enmascaramiento, Legacy y las referencias se buscan con el texto ya enmascarado (sin los datos ocultos), para que sus coincidencias no delaten esos datos.
  const q=i=>M0?Masker.sinEtiquetas(M.mask(t.origen[i],'en')):t.origen[i];
  const MP=manualPartes(eco?ctxManual(idxs.map(i=>t.origen[i]).join('\n')):null,M0);
  for(const i of idxs)src[t.ini+i]=M.mask(t.origen[i],'en');
  const ex=Array.isArray(t.existente)?t.existente:null;
  const seg=idxs.map(i=>`<<<${t.ini+i}>>> ${src[t.ini+i]}`+(ex?`\n    ACTUAL: ${ex[i]?M.mask(ex[i],'es'):'(falta: trad\u00facelo)'}`:'')).join('\n');
  /* The translator's model translation of this document goes WHOLE (up to MOD_MAX), in the part the provider keeps in its
     cache: it is the same for every batch. The batches revised since then are cut in economic mode, as before. */
  const filas=X=>X.flatMap(x=>x.origen.map((o,i)=>({n:x.ini+i,o,e:x.revisada[i]})));
  const MV=filas(S.tandas.filter(x=>x.modelo&&x.revisada).sort((a,b)=>a.n-b.n));
  let PV=filas(S.tandas.filter(x=>!x.modelo&&x.n<t.n&&x.revisada)),sel=false,selM=false;
  const elegir=(L,max)=>{
    // The last segments (continuity) and those most like this batch.
    const tm=mkTM(L.map(x=>x.o),L.map(x=>x.e)),srcs=idxs.map(q),orden=[];
    for(let i=L.length-1;i>=Math.max(0,L.length-12);i--)orden.push(i);
    for(const x of srcs)for(const i of similares(x,3,tm))orden.push(i);
    for(const q of terminos(srcs.join('\n')).slice(0,30))for(const i of buscarIdx(q,2,'en',tm))orden.push(i);
    const keep=new Set();let b=0;
    for(const i of orden){if(keep.has(i))continue;const l=bytes(L[i].o+L[i].e)+8;if(b+l>max)break;keep.add(i);b+=l}
    // Then the rest, in order, while there is room.
    for(let i=0;i<L.length;i++){if(keep.has(i))continue;const l=bytes(L[i].o+L[i].e)+8;if(b+l>max)break;keep.add(i);b+=l}
    return L.filter((_,i)=>keep.has(i));
  };
  if(bytes(MV.map(x=>x.o+x.e).join(''))>MOD_MAX){const L=elegir(MV,MOD_MAX);selM=L.length<MV.length;MV.splice(0,MV.length,...L)}
  const RMX=revMax();
  if(eco&&bytes(PV.map(x=>x.o+x.e).join(''))>RMX){PV=elegir(PV,RMX);sel=true}
  const fila=x=>`${x.n}\t${M.mask(x.o,'en')}\t${M.mask(x.e,'es')}`,prev=PV.map(fila),prevM=MV.map(fila);
  const daT=daTerminos(idxs.map(i=>t.origen[i]),M);
  const sig=S.tandas.find(x=>x.n===t.n+1);
  const ctx=sig?`## Contexto que sigue (no lo traduzcas)\n\n${sig.origen.slice(0,3).map(x=>M.mask(x,'en')).join('\n')}`:'';
  // Legacy sin repetir lo que ya va en las entradas del manual o en la parte revisada.
  const PL=pasajesLegacy(idxs.map(q)),pas=PL.txt;
  const leg=refsLegacy(idxs.map(q),{ya:PL.ya,evitar:norm(MP.tablas+'\n'+MP.aprendido+'\n'+PV.map(x=>x.o).join('\n'))});
  const rf=refsPrompt(idxs.map(q)),est=estiloPrompt(idxs.map(q)),CB=citasPrompt(t,idxs),cit=CB.txt;
  const leyenda=M0?MK_LEYENDA(M.legend(seg)):'';
  // Quotations of these segments that neither the quotations nor the lookup of DeepL Assistant found (only when it was asked).
  const sinFuente=t.consulta?[...new Set(idxs.flatMap(i=>comillasDe(q(i))))].filter(x=>{const n=norm(x);return!(t.consulta||[]).some(c=>norm(c.q)===n)&&!Object.values(t.citas||{}).flat().some(c=>norm(c.s).includes(n))}).map(x=>M.mask(x,'en')).slice(0,10):[];
  const FMT=formato();
  const A=`${INSTR}

${FMT}
${M0?'\n'+MK_REGLAS+'\n':''}
# MANUAL DE ESTILO Y TERMINOLOG\u00cdA (referencia normativa)

${MP.prosa}`;
  const entradas=(MP.tablas?`## Entradas del manual para este env\u00edo\n\n${MP.tablas}\n\n`:'')+(MP.aprendido?MP.aprendido.replace(/^---\s*/,'')+'\n\n':'');
  let modeloM=prevM.join('\n');
  const fixed=A+modeloM+entradas+leyenda+seg+leg+pas+rf+est+cit+ctx+daT.txt;
  const budget=230000-bytes(fixed);
  let modelo=prev.join('\n');
  if(bytes(modelo)>budget){const acc=[];let b=0;for(let i=prev.length-1;i>=0;i--){const l=bytes(prev[i])+1;if(b+l>budget)break;acc.unshift(prev[i]);b+=l}modelo='(Solo los segmentos revisados m\u00e1s recientes.)\n'+acc.join('\n')}
  const DM=MV.length?`
# DOCUMENTO${M0?'':': '+d.nombre}

## Mi traducci\u00f3n modelo de este documento (n\u00ba TAB original TAB mi traducci\u00f3n). Es el primer modelo: coherencia interna, terminolog\u00eda y estilo.${selM?' Es una selecci\u00f3n: los segmentos m\u00e1s parecidos a los de esta tanda y los m\u00e1s recientes.':''}

${modeloM}
`:'';
  const B=`
# PARA ESTA TANDA
${tools?`\nSi necesitas comprobar algo que no est\u00e9 en las coincidencias de abajo, usa ${rf||est?'las herramientas buscar_referencias y buscar_legacy (puedes llamar a las dos a la vez)':'la herramienta buscar_legacy'} una sola vez, con todas las consultas juntas.\n`:''}
${entradas}${leyenda?leyenda+'\n\n':''}${MV.length?'':`# DOCUMENTO${M0?'':': '+d.nombre}\n\n`}## ${MV.length?'Tandas de este documento ya revisadas por m\u00ed despu\u00e9s (n\u00ba TAB original TAB mi revisi\u00f3n). Tambi\u00e9n son modelo':'Parte ya traducida y revisada por m\u00ed (n\u00ba TAB original TAB mi traducci\u00f3n). Es el primer modelo: coherencia interna'}.${sel?' Es una selecci\u00f3n: los segmentos m\u00e1s recientes y los m\u00e1s parecidos a los de esta tanda.':''}

${modelo||(MV.length?'(Todav\u00eda ninguna.)':'(Todav\u00eda no hay ninguna parte revisada.)')}
${daT.txt?`
## Terminolog\u00eda de mis glosarios (DeepL Assistant): \u00fasala siempre que aparezca el t\u00e9rmino

${daT.txt}
`:''}${est?`
## Otras traducciones m\u00edas que debes imitar (modelo de estilo: copia la manera, no el contenido)

\u0001E\u0001
`:''}${pas?`
## Pasajes de mi Legacy alrededor de segmentos muy parecidos a los de esta tanda (\u00bb): imita c\u00f3mo escribo, no el contenido

\u0001P\u0001
`:''}${cit?`
## Mis bitextos (DeepL Assistant)

\u0001C\u0001
`:''}${sinFuente.length?`
## Frases entre comillas sin fuente en mis bitextos (no las des por citas confirmadas: dilo en las notas)

${sinFuente.map(x=>'- '+x).join('\n')}
`:''}${rf?`
## Mis referencias para este encargo (mandan en terminolog\u00eda, nombres oficiales y citas)

\u0001R\u0001
`:''}
## Coincidencias en mi memoria de traducci\u00f3n (Legacy)

\u0001L\u0001

${ex?`## Segmentos que debes adaptar ahora (el original y, en ACTUAL, la traducci\u00f3n que ya existe)

No traduzcas desde cero: parte de la traducci\u00f3n ACTUAL de cada segmento y ad\u00e1ptala a mi estilo (el manual, mis normas, mi parte revisada, mis traducciones modelo, Legacy y mis referencias). Cambia solo lo que no siga mi estilo o mis normas, o lo que no diga lo mismo que el original; si un segmento ya est\u00e1 bien, c\u00f3pialo igual. Si falta la traducci\u00f3n actual de un segmento, trad\u00facelo. En las notas, resume qu\u00e9 tipo de cambios has hecho.`:'## Segmentos que debes traducir ahora'}

${seg}

${ctx}

Responde con el formato de \u00abFORMATO DE LA RESPUESTA\u00bb, del principio.`;
  buildPrompt.lastTools=tools;
  /* The parts as the gateway sends them: the translator's Legacy and references (and the style models among them)
     as they are, the owner's exception; everything else is the masked document, watched by the net. */
  const ABIERTAS={'\u0001E\u0001':['style',est],'\u0001R\u0001':['refs',rf],'\u0001C\u0001':['refs',cit],'\u0001L\u0001':['legacy',leg],'\u0001P\u0001':['legacy',pas]};
  const parts=[{kind:'fixed',text:A}];if(DM)parts.push({kind:'masked',text:DM});
  for(const x of B.split(/(\u0001[ERCLP]\u0001)/)){if(!x)continue;const o=ABIERTAS[x];parts.push(o?{kind:o[0],text:o[1]}:{kind:'masked',text:x})}
  const partes={instrucciones:INSTR,formato:FMT,reglasMascara:M0?MK_REGLAS:'',manual:MP.prosa,entradas:MP.tablas,aprendido:MP.aprendido,leyenda,revisada:(DM?DM+'\n':'')+modelo,daTerminos:daT.txt,estilo:est,referencias:rf,citas:cit,comillas:sinFuente.join('\n'),pasajes:pas,legacy:leg,segmentos:seg,contexto:ctx};
  const filasTabla=x=>(String(x||'').match(/^\|.*\|\s*$/gm)||[]).length-2*(String(x||'').match(/^\|\s*:?-{3,}/gm)||[]).length;
  const rx={mod:MV.length?[MV.length,S.tandas.filter(x=>x.modelo).reduce((a,x)=>a+x.origen.length,0)]:null,
    rev:[PV.length,S.tandas.filter(x=>!x.modelo&&x.n<t.n&&x.revisada).reduce((a,x)=>a+x.origen.length,0)],
    man:Math.max(0,filasTabla(MP.tablas)),apr:(MP.aprendido.match(/^### /gm)||[]).length+Math.max(0,filasTabla(MP.aprendido)),
    da:daT.n,leg:(leg.match(/^\[/gm)||[]).length,est:(est.match(/^### /gm)||[]).length,ref:(rf.match(/^### /gm)||[]).length,cit:CB.cit,con:CB.con,pas:PL.n};
  return{prompt:parts.map(p=>p.text).join(''),bloqueA:A,src,tools,partes,parts,cacheParts:DM?2:0,rx};
}
function parseOut(text){
  const parts=text.split(/^\s*={3,}\s*NOTAS\s*={3,}\s*$/m),map=new Map();
  for(const line of parts[0].split('\n')){const m=line.match(/^\s*<<<(\d+)>>>\s?(.*)$/);if(m&&m[2].trim())map.set(+m[1],m[2].replace(/\t/g,' ').trim())}
  return{map,notas:(parts.slice(1).join('\n')||'').trim()};
}
async function aplicarRespuesta(t,idxs,text,o){
  const unm=o.M?(x=>o.M.unmask(x,'es')):o.map?(x=>String(x).replace(Masker.tagRe(),m=>o.map[m]??o.map[m.replace(/:[mf][sp]\}$/,'}')]??m)):(x=>x);
  const tagsDe=Masker.tagsDe;
  const masked=!!(o.M||o.map);
  if(!o.lote)registrar(o.soloFaltan?'Completar segmentos':t.existente?'Adaptar al estilo':'Pretraducir',{docId:S.docId,doc:curDoc().nombre,tid:t.id,tanda:etq(t)},o.prompt,text.length,o.usage,o.mo,o.q,o.dur,false,o.partes);
  else registrar((o.soloFaltan?'Completar segmentos':'Pretraducir')+' (diferido)',{docId:S.docId,doc:curDoc().nombre,tid:t.id,tanda:etq(t)},'',text.length,o.usage,o.mo,o.q,o.dur,true);
  const{map,notas:n0}=parseOut(text);
  const b=t.borrador?t.borrador.slice():t.origen.map(()=>''),malEt=[];let nArt=0;
  // The answer with its tags (borradorMk), who each tag was (borradorEnt) and the text that came out (borradorSync):
  // a Spanish form written later in the tag table reaches these segments without AI (resyncBorradores).
  const entAll=masked?(o.M?BS.identidades(o.M):o.ent||null):null,keepMk=!!entAll&&(!o.soloFaltan||!t.borrador||!!t.borradorMk);
  const vac=()=>t.origen.map(()=>'');
  const mkA=keepMk?(o.soloFaltan&&t.borradorMk?t.borradorMk.slice():vac()):null,entA=keepMk?(o.soloFaltan&&t.borradorEnt?t.borradorEnt.slice():t.origen.map(()=>({}))):null;
  const syA=keepMk?(o.soloFaltan&&t.borradorSync?t.borradorSync.slice():vac()):null,pdA=keepMk?(o.soloFaltan&&t.borradorPend?t.borradorPend.slice():t.origen.map(()=>[])):null;
  for(const i of idxs){
    let v=map.get(t.ini+i);const raw=v;
    if(v&&masked){if(o.srcTags[t.ini+i]!==tagsDe(v))malEt.push(t.ini+i);const arts=o.M?o.M.arts():o.arts;if(arts&&Masker){const v2=Masker.arreglaArticulos(v,arts);if(v2!==v)nArt++;v=v2}v=unm(v)}
    if(v)b[i]=v;else if(!o.soloFaltan)b[i]='';
    if(keepMk&&(v||!o.soloFaltan)){mkA[i]=v?raw:'';const e={};for(const x of String(raw||'').match(Masker.tagRe())||[]){const k=Masker.tagBase(x);if(entAll[k])e[k]=entAll[k]}entA[i]=e;syA[i]=b[i];pdA[i]=[]}
  }
  let notas=masked?unm(n0):n0;const notasMk=masked?n0:'';
  if(malEt.length)notas=(notas?notas+'\n\n':'')+`Aviso del enmascaramiento: en los segmentos ${malEt.join(', ')} la IA ha cambiado, quitado o a\u00f1adido alguna etiqueta. Revisa ah\u00ed nombres, cifras y fechas.`;
  const falt=b.filter(x=>!x).length;
  const nt=o.soloFaltan&&t.notas?t.notas+(notas?'\n\n'+notas:''):notas;
  const ntMk=o.soloFaltan&&t.notasMk?t.notasMk+(notasMk?'\n\n'+notasMk:''):notasMk;
  const mkF=keepMk?{borradorMk:mkA,borradorEnt:entA,borradorSync:syA,borradorPend:pdA}:{borradorMk:null,borradorEnt:null,borradorSync:null,borradorPend:null};
  const nOcultos=masked?new Set(Object.values(o.srcTags||{}).flatMap(x=>String(x||'').split(',').filter(Boolean).map(z=>Masker.tagBase(z)))).size:0;
  await db.doc(tp(t)).update({borrador:b,...mkF,envio:{mk:masked,n:nOcultos,f:Date.now(),...(o.rx?{rx:o.rx}:{})},notas:nt,notasMk:ntMk,estado:t.revisada?t.estado:'pretraducida',fBorrador:Date.now(),pre:{modelo:(o.mo&&(o.mo.model||TIER_ID[o.mo.modelTier]))||'',esfuerzo:S.ajustes.esfuerzo||'',contexto:ECO()?'eco':'full',notas:S.ajustes.notas||'breves',revMax:revMax()},tokEnv:o.usage?o.usage.in:Math.round(String(o.prompt||'').length/3),tokSal:o.usage?o.usage.out:0,tokReal:!!o.usage,ctxModo:o.ctx||(ECO()?'econ\u00f3mico':'completo'),modeloIA:o.q.conf?NOMBRE_MOD(o.q.resp):o.q.txt,modeloConf:!!o.q.conf,esfuerzoIA:ESF_TXT[o.mo&&o.mo.effort]||'el habitual',dur:o.dur,durPrim:o.durPrim||o.dur,diferido:!!o.lote,lote:null});
  if(keepMk)try{await resyncBorradores([{...t,borrador:b,revisada:t.revisada,...mkF}],o.M||null)}catch(e){}
  const aviso=falt?`Faltan ${falt} segmentos en la respuesta: pulsa \u00abCompletar los que faltan\u00bb.`:malEt.length?`Revisa los segmentos ${malEt.join(', ')}: alguna etiqueta del enmascaramiento no se ha respetado.`:o.truncated?'La respuesta se cort\u00f3 antes de terminar: revisa el final.':o.lote?'Ha llegado la pretraducci\u00f3n diferida.':'';
  const nota=(S.notaEnvio||{})[t.id];if(S.notaEnvio)delete S.notaEnvio[t.id];
  flash(t.id,aviso||nota||'');
  return true;
}
/* Pretraducir, y si hay una serie en marcha (\u00abEsta y las siguientes\u00bb), seguir con la pr\u00f3xima tanda. */
async function pretraducir(t,soloFaltan,op={}){
  const ok=await pretraducir0(t,soloFaltan,op);
  if(!S.cola)return ok;
  if(!ok||S.cola.doc!==S.docId){S.cola=null;render();return ok}
  const sig=S.tandas.find(x=>x.id===S.cola.ids[0]);S.cola.ids.shift();
  if(!S.cola.ids.length&&!sig){S.cola=null;return ok}
  if(!sig){S.cola=null;render();return ok}
  if(!S.cola.ids.length)S.cola.ultima=true;
  S.sel=sig.id;render();
  await iniciarPretrad(sig,false);
  if(S.cola&&S.cola.ultima&&!S.mkRev)S.cola=null;
  return ok;
}
async function pretraducir0(t,soloFaltan,op={}){
  if(S.run)return;
  const ctl=new AbortController();
  S.flash[t.id]='';S.run={tid:t.id,ctl,msg:'Preparando el manual y las referencias de Legacy\u2026'};render();
  const idxs=t.origen.map((_,i)=>i).filter(i=>!soloFaltan||!(t.borrador&&t.borrador[i]));
  let aviso='';
  try{
    const M=await getMasker();
    await daCitas(t,M).catch(()=>null);
    const diferido=S.ajustes.envio==='diferido'&&aiDefer();
    if(diferido&&S.ajustes.contexto==='full')S.ajustes={...S.ajustes,contexto:'eco'};
    const{prompt,src,partes,parts,cacheParts,rx}=buildPrompt(t,idxs,M);
    if(M&&!op.sinComprobar){const F=fugasEnvio(partes,M);if(F.length)return pararPorFugas(t.id,F,sin=>pretraducir(t,soloFaltan,{sinComprobar:sin}))}
    S.comprobado={...(S.comprobado||{}),[t.id]:!!M&&!op.sinComprobar};
    const tools=diferido?false:buildPrompt.lastTools;
    S.enviado[t.id]=prompt;(S.enviadoPartes||(S.enviadoPartes={}))[t.id]=medirPartes(partes);
    const tagsDe=Masker.tagsDe,srcTags={};
    for(const k in src)srcTags[k]=tagsDe(src[k]);
    const mo=modelOpts();
    if(diferido){
      S.run.msg='Enviando a la cola de la API\u2026';updRun();
      const map={};if(M)for(const k in src)for(const g of String(src[k]).match(Masker.tagRe())||[]){map[g]=M.unmask(g,'es');if(/g\}$/.test(g))for(const c of['ms','fs','mp','fp']){const v=g.slice(0,-1)+':'+c+'}';map[v]=M.unmask(v,'es')}}
      const job=await sample.defer({key:t.id.replace(/[^\w-]/g,'_'),parts,...mo});
      await db.doc(tp(t)).update({lote:{job,creado:Date.now(),modelo:job.model,mo,idxs,solo:!!soloFaltan,tags:srcTags,map,arts:M?M.arts():null,ent:M?BS.identidades(M):null,tin:Math.round(prompt.length/3)}});
      S.run=null;flash(t.id,'Enviada en diferido. Suele tardar menos de una hora (como mucho, 24). La app comprueba cada minuto si ha llegado mientras est\u00e1 abierta; si la cierras, lo comprobar\u00e1 al volver a abrirla.');return true;
    }
    S.run.msg='La IA est\u00e1 leyendo el manual y las referencias\u2026';updRun();
    const t0=Date.now();let tPrim=0;
    const opts={signal:ctl.signal,...mo,parts,onText:({text})=>{if(!tPrim)tPrim=Date.now()-t0;const n=(text.match(/^\s*<<<\d+>>>/gm)||[]).length;if(n){S.run.msg=`Traduciendo: ${n} de ${idxs.length} segmentos`;updRun()}}};
    // The model translation of the document is the same in every batch: cached for an hour (read at about a tenth of the
    // price). Without one, the fixed block only, and only if another batch of the series comes next.
    if(cacheParts)Object.assign(opts,{cacheParts,cacheTtl:'1h'});
    else if(S.cola&&S.cola.ids.length)opts.cacheParts=1;
    if(tools)opts.tools=refsActivas().length?[toolRefs(M||mkIdent),toolLegacy(M||mkIdent)]:[toolLegacy(M||mkIdent)];
    const r=await sample.pretranslate(opts),dur=Date.now()-t0;
    S.run=null;
    return await aplicarRespuesta(t,idxs,r.text,{partes,M,srcTags,soloFaltan,truncated:r.truncated,usage:r.usage,mo,q:quienResp(mo,r),dur,durPrim:tPrim||dur,prompt,rx});
    return;
  }catch(e){if(!(e&&e.code==='cancelled'))aviso=errMsg(e)}
  S.run=null;S.flash[t.id]=aviso;render();
}

/* ---------- Revisi\u00f3n y aprendizaje ---------- */
async function guardarRev(t){
  const K='rev:'+t.id;S.flash[K]='';
  let txt=String(S.drafts['rev-'+t.id]||'').replace(/\r/g,'').replace(/\n+$/,'');
  if(!txt.trim())return flash(K,'Pega primero tu versi\u00f3n revisada.');
  let lines=txt.split('\n');
  const nz=x=>norm(x).replace(/[^a-z0-9]+/g,''),N=t.origen.length,bitx=lines.filter(l=>l.includes('\t')).length>lines.length/2;
  if(lines.length!==N&&bitx){
    // A bitext is aligned by its original: what is missing or left over is named.
    const idx=new Map();t.origen.forEach((o,i)=>{const k=nz(o);if(!idx.has(k))idx.set(k,i)});
    const rv=t.origen.map(()=>null),sobran=[];
    for(const l of lines){const k=l.indexOf('\t'),i=k<0?undefined:idx.get(nz(l.slice(0,k)));if(i==null||rv[i]!=null){if(l.trim())sobran.push(l);continue}rv[i]=l.slice(k+1).split('\t')[0].trim()}
    const faltan=rv.map((x,i)=>x==null?t.ini+i:0).filter(Boolean),lista=L=>L.slice(0,10).join(', ')+(L.length>10?'\u2026':'');
    if(sobran.length>lines.length*0.2)return flash(K,`El original de tu bitexto no coincide con esta tanda en ${sobran.length} de ${lines.length} l\u00edneas: parece la revisi\u00f3n de otra tanda.`);
    if(faltan.length&&!t.borrador)return flash(K,`Tu bitexto tiene ${lines.length} l\u00edneas y la tanda ${N}. Alineado por el original, ${faltan.length===1?'falta el segmento':'faltan los segmentos'} ${lista(faltan)}: a\u00f1\u00e1delos y vuelve a guardar.`);
    if((faltan.length||sobran.length)&&S.confirm!=='revf:'+t.id){S.confirm='revf:'+t.id;return flash(K,`Tu bitexto tiene ${lines.length} l\u00edneas y la tanda ${N}. Lo he alineado por el original${faltan.length?`: ${faltan.length===1?'falta el segmento':'faltan los segmentos'} ${lista(faltan)}, que se guardar${faltan.length===1?'\u00e1':'\u00e1n'} con la pretraducci\u00f3n`:''}${sobran.length?`${faltan.length?' y':':'} ${sobran.length===1?'sobra 1 l\u00ednea':'sobran '+sobran.length+' l\u00edneas'} que no es de esta tanda`:''}. Pulsa otra vez \u00abGuardar revisi\u00f3n\u00bb para guardarla as\u00ed.`)}
    lines=t.origen.map((o,i)=>o+'\t'+(rv[i]??String(t.borrador[i]||'')));S.confirm=null;
  }
  if(lines.length!==N){
    // Only the Spanish: where it goes out of step, by comparing each line with the draft.
    let donde='';
    if(t.borrador){const W=x=>new Set(norm(x).match(/[a-z0-9\u00f1]{3,}/g)||[]),sim=(a,b)=>{const A=W(a),B=W(b||'');if(!A.size||!B.size)return 0;let c=0;for(const w of A)if(B.has(w))c++;return c/Math.max(A.size,B.size)};
      for(let i=0;i<Math.min(lines.length,N);i++){if(sim(lines[i],t.borrador[i])>=0.35)continue;const sig=sim(lines[i],t.borrador[i+1]),ant=i?sim(lines[i],t.borrador[i-1]):0;
        if(sig>=0.35){donde=` Se descuadra en el segmento ${t.ini+i}: parece que falta su l\u00ednea (la l\u00ednea ${i+1} se parece al segmento ${t.ini+i+1}).`;break}
        if(ant>=0.35){donde=` Se descuadra en el segmento ${t.ini+i}: la l\u00ednea ${i+1} se parece al segmento anterior (\u00bfrepetida o partida en dos?).`;break}}}
    return flash(K,`Tu revisi\u00f3n tiene ${lines.length} l\u00edneas y la tanda ${N}.${donde||' Comprueba que no falte ni sobre ninguna.'} Si pegas el bitexto (original TAB traducci\u00f3n), lo alineo yo por el original.`);
  }
  if(bitx){
    const mal=lines.map((l,i)=>l.includes('\t')&&nz(l.split('\t')[0])!==nz(t.origen[i])?t.ini+i:0).filter(Boolean);
    if(mal.length&&S.confirm!=='rev:'+t.id){S.confirm='rev:'+t.id;return flash(K,mal.length>lines.length*0.2?`El original de tu bitexto no coincide con esta tanda en ${mal.length} de ${lines.length} segmentos (el primero, el ${mal[0]}). Parece la revisi\u00f3n de otra tanda. Si est\u00e1s seguro, pulsa otra vez \u00abGuardar revisi\u00f3n\u00bb para guardarla igualmente.`:`El original no coincide en ${mal.length===1?'el segmento':'los segmentos'} ${mal.slice(0,8).join(', ')}. Compru\u00e9balo; si es correcto, pulsa otra vez \u00abGuardar revisi\u00f3n\u00bb.`)}
  }
  S.confirm=null;
  const rev=lines.map(l=>{const i=l.indexOf('\t');return(i>=0?l.slice(i+1).split('\t')[0]:l).trim()});
  const medida=t.borrador?medirTanda(t,rev):null;
  try{await db.doc(tp(t)).update({revisada:rev,estado:'revisada',fRev:Date.now(),resumen:'',contradicciones:[],...(medida?{medida}:{})})}catch(e){return flash(K,'No se pudo guardar ('+(e&&e.code||'error')+').')}
  if(medida)try{await db.doc('medidas/'+(S.docId+'__'+t.id).replace(/[^\w-]/g,'_')).set({...medida,docId:S.docId,doc:(curDoc()||{}).nombre||'',tid:t.id,tanda:etq(t),tn:t.n})}catch{}
  delete S.drafts['rev-'+t.id];
  flash(t.id,'Revisi\u00f3n guardada: ya cuenta como modelo para las tandas siguientes.'+(medida?' '+medTxt(medida)+'.':''));
  if(mkCfg(curDoc()).on&&t.borrador)try{await etqDeRevision(t,rev)}catch(e){}
  if(mkCfg(curDoc()).on)try{await etqDeTraduccion(t,rev)}catch(e){}
}
/* Lo seleccionado en la revisi\u00f3n del enmascaramiento, como texto del original de ESA frase: las etiquetas que
   abarque (tambi\u00e9n si solo coge un trozo de una) se cambian por lo que tapan all\u00ed. \u00abeastern {PAIS1}\u00bb \u2192 \u00abeastern Ruritania\u00bb. */
function selOriginal(txt,i){
  const M=S.mkRevM,t=S.tandas.find(x=>x.id===(S.mkRev||{}).tid),o=t&&t.origen[+i];
  const x=String(txt).replace(/\s+/g,' ').trim();
  if(!o)return M.unmask(x,'en');
  if(o.replace(/\s+/g,' ').includes(x))return x;               // \u00abTexto real resaltado\u00bb, o nada enmascarado
  const m=M.mask(o,'en'),partes=m.split(new RegExp('('+Masker.TAG_SRC.replace(/\((?!\?)/g,'(?:')+')')),formas=new Map(M.list().flatMap(e=>[[e.tag,e.forms.slice().sort((a,b)=>b.length-a.length)],[e.tag.slice(0,-1)+'g}',(e.gforms||[]).slice().sort((a,b)=>b.length-a.length)]]));
  // d\u00f3nde cae cada trozo del texto con etiquetas en el original
  const seg=[];let po=0,pm=0;
  for(let k=0;k<partes.length;k++){
    const p=partes[k];if(!p)continue;
    if(k%2===0){const a=o.indexOf(p,po);if(a<0)return M.unmask(x,'en');seg.push({tag:false,m0:pm,m1:pm+p.length,o0:a,o1:a+p.length});po=a+p.length}
    else{
      const f=(formas.get(/g\}$/.test(p)?p:Masker.tagBase(p))||[]).find(f=>o.slice(po,po+f.length).toLowerCase()===f.toLowerCase());
      const sig=partes[k+1]||'',fin=f?po+f.length:sig?o.indexOf(sig,po):o.length;
      if(fin<0)return M.unmask(x,'en');
      seg.push({tag:true,m0:pm,m1:pm+p.length,o0:po,o1:fin});po=fin}
    pm+=p.length;
  }
  const mN=m.replace(/\s+/g,' ');if(mN!==m)return M.unmask(x,'en');
  const a=m.indexOf(x);if(a<0)return M.unmask(x,'en');
  const b=a+x.length,en=q=>seg.find(s=>q>=s.m0&&q<s.m1)||seg[seg.length-1];
  const sa=en(a),sb=en(b-1);
  const oa=sa.tag?sa.o0:sa.o0+(a-sa.m0),ob=sb.tag?sb.o1:sb.o0+(b-sb.m0);
  return o.slice(oa,ob).trim();
}
/* ---------- Lo que tu revisi\u00f3n dice de las etiquetas (sin IA) ----------
   Se cotejan, palabra a palabra, la pretraducci\u00f3n y tu revisi\u00f3n. Donde la pretraducci\u00f3n ten\u00eda la forma de una
   etiqueta y t\u00fa escribiste otra cosa, esa es su forma espa\u00f1ola; el art\u00edculo que pusiste delante da g\u00e9nero y n\u00famero. */
const tokR=x=>[...String(x||'').matchAll(/[\p{L}\p{M}\p{N}\u2019'\-]+|[^\s\p{L}\p{N}]/gu)].map(m=>({w:m[0],lw:m[0].toLowerCase(),i:m.index,f:m.index+m[0].length}));
function emparejar(A,B){
  const n=A.length,m=B.length,L=Array.from({length:n+1},()=>new Int16Array(m+1));
  for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)L[i][j]=A[i].lw===B[j].lw?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const par=new Array(n).fill(-1);let i=0,j=0;
  while(i<n&&j<m){if(A[i].lw===B[j].lw){par[i]=j;i++;j++}else if(L[i+1][j]>=L[i][j+1])i++;else j++}
  return par;
}
const ART_RE=/^(?:el|la|los|las|del|al)$/i;
/* Longest sentence (in words and signs) that the comparison reads: it was 160; the table costs little more. */
const TOK_MAX=400;
async function etqDeRevision(t,rev){
  const M=await getMasker(true);if(!M)return;
  const ents=M.list().filter(e=>!['NUM','FECHA','SIMB','URL','PER'].includes(e.cat)&&e.es&&e.es.length>2);
  const cand=new Map();
  t.origen.forEach((_,k)=>{
    const b=String(t.borrador[k]||''),r=String(rev[k]||'');if(!b||!r||clean(b)===clean(r))return;
    const A=tokR(b),B=tokR(r);if(A.length>TOK_MAX||B.length>TOK_MAX)return;
    const par=emparejar(A,B);
    for(const e of ents){
      const F=tokR(e.es).map(x=>x.lw);if(!F.length)continue;
      for(let s0=0;s0+F.length<=A.length;s0++){
        if(!F.every((w,q)=>A[s0+q].lw===w))continue;
        let s1=s0,e1=s0+F.length;           // la forma en la pretraducci\u00f3n, con su art\u00edculo si tambi\u00e9n cambi\u00f3
        if(s1>0&&ART_RE.test(A[s1-1].w)&&par[s1-1]<0)s1--;
        if(F.every((_,q)=>par[s0+q]>=0)){    // la forma sigue igual: no hay nada que aprender aqu\u00ed
          s0+=F.length-1;continue}
        let jL=-1;for(let q=s1-1;q>=0;q--)if(par[q]>=0){jL=par[q];break}
        let jR=B.length;for(let q=e1;q<A.length;q++)if(par[q]>=0){jR=par[q];break}
        // lo que hay en tu revisi\u00f3n entre lo que no cambi\u00f3 a cada lado
        let seg=B.slice(jL+1,jR);
        if(!seg.length||seg.length>F.length*2+4)continue;
        let art='';
        if(ART_RE.test(seg[0].w)){art=seg[0].lw;seg=seg.slice(1)}
        else if(jL>=0&&ART_RE.test(B[jL].w))art=B[jL].lw;   // el art\u00edculo no cambi\u00f3: \u00ablas Rapid\u2026\u00bb \u2192 \u00ablas Fuerzas\u2026\u00bb
        if(!seg.length)continue;
        // A name starts with a capital; a term still "Por decidir" may not (\u00abla policia de Northbridge\u00bb): then the whole
        // stretch between what did not change on each side is its Spanish form, if it is closed on both sides.
        if(!/^\p{Lu}/u.test(seg[0].w)){if(e.unk&&jL>=0&&jR<B.length&&seg.length<=F.length+3&&!/[.;:!?]/.test(seg.map(x=>x.w).join(''))){const es0=r.slice(seg[0].i,seg[seg.length-1].f).trim();if(es0.toLowerCase()!==e.es.toLowerCase()){const c=cand.get(e.tag)||{e,es:{},art:{}};c.es[es0]=(c.es[es0]||0)+1;const a=art?art.replace(/^(?:del|al)$/,'el'):'-';c.art[a]=(c.art[a]||0)+1;cand.set(e.tag,c)}s0=e1-1}continue}
        {let k=1;while(k<seg.length&&(/^\p{Lu}/u.test(seg[k].w)||(ES_CONN.has(seg[k].lw)&&seg.slice(k+1).some(x=>/^\p{Lu}/u.test(x.w)))))k++;seg=seg.slice(0,k);while(seg.length>1&&ES_CONN.has(seg[seg.length-1].lw))seg.pop()}   // el nombre acaba donde acaban las may\u00fasculas: \u00abFuerzas de la Costa Norte atacaron\u00bb \u2192 \u00abFuerzas de la Costa Norte\u00bb
        if(/[.;:!?]/.test(seg.map(x=>x.w).join('')))continue;
        const es=r.slice(seg[0].i,seg[seg.length-1].f).trim();
        if(es.toLowerCase()===e.es.toLowerCase())continue;
        const c=cand.get(e.tag)||{e,es:{},art:{}};c.es[es]=(c.es[es]||0)+1;
        const a=art?art.replace(/^(?:del|al)$/,'el'):'-';c.art[a]=(c.art[a]||0)+1;cand.set(e.tag,c);
        s0=e1-1;
      }
    }
  });
  if(!cand.size)return;
  const c0=mkCfg(curDoc());let over=Array.isArray(c0.over)?c0.over.slice():[];let gram=Array.isArray(c0.gram)?c0.gram.slice():[];
  const hechos=[],dudas=[],fix=[],gl=[],gg={...(S.glosGram||{})};
  for(const c of cand.values()){
    const L=Object.entries(c.es).sort((a,b)=>b[1]-a[1]);
    if(L.length>1&&L[0][1]===L[1][1]){dudas.push(`${c.e.orig}: \u00ab${L[0][0]}\u00bb o \u00ab${L[1][0]}\u00bb`);continue}
    const es=L[0][0],F=c.e.forms.map(f=>f.toLowerCase());
    over=over.filter(x=>!F.includes(x.f));for(const f of F){over.push({f,v:es});gl.push([f,es])}
    fix.push({viejo:c.e.es,nuevo:es});
    const A=Object.entries(c.art).sort((a,b)=>b[1]-a[1])[0][0];
    let code='';
    if(A!=='-')code=A;else{const g=(c.e.gram&&c.e.gram.src!=='deducido del ingl\u00e9s'&&c.e.gram.g)||'';code='0'+g+((c.e.gram&&c.e.gram.n)||'s')}
    if(!(c.e.gram&&c.e.gram.src==='t\u00fa'))for(const f of F)gg[f]=code;   // en el documento lo dir\u00e1 tu revisi\u00f3n; el glosario lo lleva a los siguientes
    hechos.push(`${c.e.tag} ${c.e.orig} \u2192 ${A!=='-'?A+' ':''}${es}`);
  }
  if(!hechos.length&&!dudas.length)return;
  S.etqDeshacer={doc:S.docId,over:c0.over||[],gram:c0.gram||[],glos:{...(S.glosEtq||{})},glosG:{...(S.glosGram||{})}};
  if(hechos.length){S.glosGram=gg;mkFixDe(fix);await mkCambiar({over});await glosGuardar(gl);try{await db.doc('config/glosEtq').set({o:glosO(),e:S.glosEtq||{},g:gg,fecha:Date.now()})}catch{}}
  S.etqAviso={tid:t.id,hechos,dudas};S.forceRender=true;render();
}
/* ---------- The Spanish of the tags, read from your translation (no AI, no draft needed) ----------
   Each segment of the original is masked; its translation too, with what is already known. A name of the original that
   the masked translation does not show (\u00abmissing\u00bb) and a run of capitalised words of the translation that is not a
   tag: when a segment has exactly one of each, that run is its Spanish form. Counted over the batch, the most frequent
   form wins; a tie is left alone. Never applied as decided: each form goes to the tag table \u00abpor confirmar\u00bb. */
const NO_ETQ=['NUM','FECHA','SIMB','URL','PER'];
/* Words that open a Spanish sentence without being a name, and capitalised phrases of the UN that are not the name looked for. */
const ES_INICIO=new Set('El La Los Las Lo Un Una Unos Unas En Por Para Con Desde Durante Seg\u00fan Sin Sobre Entre Tras Ante Hasta Adem\u00e1s Asimismo Tambi\u00e9n No Si Cuando Donde Que Como Este Esta Estos Estas Ese Esa Esos Esas Su Sus Nuestro Nuestra Nuestros Nuestras Mi Mis Al Del Y E O Pero Sin Embargo Hoy Ayer'.split(' '));
const ES_FRASES=new Set(['estados miembros','estado miembro','naciones unidas','asamblea general','consejo de seguridad','secretario general','secretaria general','estados partes','estado parte','sr','sra','sr.','sra.']);
function nombresEs(m){
  // m: the translation masked; tags are not words. Runs of capitalised words, with Spanish connectors between them.
  const T=[...String(m).matchAll(/\{[^}]+\}|[\p{L}\p{M}\p{N}\u2019'\-]+|[^\s]/gu)].map(x=>({w:x[0],i:x.index,f:x.index+x[0].length}));
  const out=[];let k=0;
  while(k<T.length){
    if(!/^\p{Lu}/u.test(T[k].w)){k++;continue}
    let e=k+1;while(e<T.length&&(/^\p{Lu}/u.test(T[e].w)||(ES_CONN.has(T[e].w.toLowerCase())&&T.slice(e+1,e+3).some(x=>/^\p{Lu}/u.test(x.w)))))e++;
    let run=T.slice(k,e);while(run.length&&ES_CONN.has(run[run.length-1].w.toLowerCase()))run.pop();
    const ini=k;k=e;
    // the start of a sentence or a common word is not a name: drop it from the front
    let art='';while(run.length&&(ES_INICIO.has(run[0].w)||ES_CONN.has(run[0].w.toLowerCase()))){if(/^(el|la|los|las)$/i.test(run[0].w))art=run[0].w.toLowerCase();run=run.slice(1)}
    if(!run.length||!run.some(x=>/\p{L}{3,}/u.test(x.w))||ES_FRASES.has(run.map(x=>x.w).join(' ').toLowerCase()))continue;
    if(!art&&ini>0&&/^(el|la|los|las)$/i.test(T[ini-1].w))art=T[ini-1].w.toLowerCase();
    out.push({es:String(m).slice(run[0].i,run[run.length-1].f),art});
  }
  return out;
}
async function etqDeTraduccion(t,rev){
  const M=await getMasker(true);if(!M)return;
  const c=mkCfg(curDoc()),L=M.list(),byTag=new Map(L.map(e=>[e.tag,e]));
  const cand=new Map();
  t.origen.forEach((o,i)=>{
    const r=String(rev[i]||'').trim();if(!o||!r)return;
    const src=new Set((M.mask(o,'en').match(Masker.tagRe())||[]).map(x=>Masker.tagBase(x)));
    const mr=M.mask(r,'es'),tgt=new Set((mr.match(Masker.tagRe())||[]).map(x=>Masker.tagBase(x)));
    const falta=[...src].filter(x=>!tgt.has(x)).map(x=>byTag.get(x)).filter(e=>e&&!NO_ETQ.includes(e.cat));
    if(falta.length!==1)return;
    // Candidates: runs of capitalised words left in the translation, and names the masker found only in Spanish
    // (a tag of the translation with no counterpart in this original).
    const N=nombresEs(mr.replace(Masker.tagRe(),(x)=>{const b=Masker.tagBase(x),e=byTag.get(b);return e&&!src.has(b)&&!NO_ETQ.includes(e.cat)&&e.soloEs?M.unmask(x,'es'):x}));
    if(N.length!==1)return;
    const e=falta[0],es=N[0].es;
    if(es.toLowerCase()===String(e.es||'').toLowerCase()||es.toLowerCase()===String(e.orig||'').toLowerCase())return;
    const x=cand.get(e.tag)||{e,es:{},art:{}};x.es[es]=(x.es[es]||0)+1;x.art[N[0].art||'-']=(x.art[N[0].art||'-']||0)+1;cand.set(e.tag,x);
  });
  const nuevos=[],prop=[];
  for(const x of cand.values()){
    if(origenEtq(x.e,c).src==='t\u00fa')continue;   // a form you wrote yourself is not changed from here
    const L2=Object.entries(x.es).sort((a,b)=>b[1]-a[1]);if(L2.length>1&&L2[0][1]===L2[1][1])continue;
    const A=Object.entries(x.art).sort((a,b)=>b[1]-a[1])[0][0],v=(A!=='-'?A+' ':'')+L2[0][0];
    for(const f of x.e.forms.map(f=>f.toLowerCase()))nuevos.push({f,v,src:'tu traducci\u00f3n de '+etq(t),baja:true});
    prop.push({tag:x.e.tag,orig:x.e.orig,v});
  }
  if(!nuevos.length)return;
  await guardarAuto(nuevos);
  S.etqAviso={...(S.etqAviso&&S.etqAviso.tid===t.id?S.etqAviso:{tid:t.id,hechos:[],dudas:[]}),prop};S.forceRender=true;render();
}
async function etqDeshacer(){
  const u=S.etqDeshacer;S.etqDeshacer=null;S.etqAviso=null;if(!u||u.doc!==S.docId)return render();
  S.glosEtq=u.glos;S.glosGram=u.glosG;try{await db.doc('config/glosEtq').set({o:glosO(),e:u.glos,g:u.glosG,fecha:Date.now()})}catch{}
  await mkCambiar({over:u.over,gram:u.gram});flash('doc','Deshecho: las etiquetas vuelven a estar como antes de tu revisi\u00f3n.');
}
function componer(p){
  const s=[];
  if(p.calco)s.push('**El calco.** '+p.calco);
  if(p.correccion)s.push('**Tu correcci\u00f3n.** '+p.correccion);
  if(p.ejemplo)s.push('**Ejemplo.** '+p.ejemplo);
  if(p.resolucion)s.push('**C\u00f3mo se resuelve.** '+p.resolucion);
  if(p.excepciones&&!/^ningun/i.test(p.excepciones))s.push('**Excepciones.** '+p.excepciones);
  return s.join('\n');
}
/* Al aprender no hace falta el manual entero: sus secciones, la prosa y las entradas que tocan a estos segmentos
   (buscadas en el original y, para ver contradicciones, en el borrador y la revisi\u00f3n). */
function manualAprender(en,es,M0){
  const P=manualPartes(ctxManual(en,es),M0);manualEfectivo.aprendido=P.aprendido;
  return P.prosa.trimEnd().replace(/\(Las entradas de esta tabla que vienen al caso van en \u00abEntradas del manual para este env\u00edo\u00bb, m\u00e1s abajo\.\)/g,'(Entradas que tocan a estos segmentos: en \u00abEntradas del manual que vienen al caso\u00bb, al final del manual.)')
    +'\n\n## Entradas del manual que vienen al caso\n\n'+(P.tablas||'(Ninguna.)')+(P.aprendido?'\n\n'+P.aprendido:'')+'\n';
}
function buildDistill(t,ch,M0){
  const M=M0||mkIdent;
  const{vis,rej}=listasReglas(M0);
  const man=manualAprender(ch.map(x=>x.o).join('\n'),ch.map(x=>x.b+'\n'+x.r).join('\n'),M0),segs=ch.map(x=>`[${t.ini+x.i}]\nORIGINAL: ${M.mask(x.o,'en')}\nBORRADOR: ${M.mask(x.b,'es')}\nREVISI\u00d3N: ${M.mask(x.r,'es')}`).join('\n\n');
  buildDistill.partes={segmentos:segs,listas:vis+'\n'+rej,aprendido:manualEfectivo.aprendido||'',manual:man};
  return`Eres traductor de las Naciones Unidas (ingl\u00e9s\u2192espa\u00f1ol) y mantienes el manual de estilo de un compa\u00f1ero. Te doy los segmentos de una tanda que \u00e9l ha revisado: el original, el borrador de la IA y su versi\u00f3n revisada. Analiza sus cambios y devuelve SOLO un objeto JSON con esta forma:

{"resumen":"...","propuestas":[{"tipo":"norma","titulo":"...","calco":"...","correccion":"...","resolucion":"...","excepciones":"...","segmentos":[12],"refuerza":null}],"contradicciones":[{"entrada":"...","titulo":"...","id":null,"motivo":"..."}]}

- resumen: qu\u00e9 cambi\u00f3 y por qu\u00e9 crees que lo cambi\u00f3, agrupado por patrones (no segmento a segmento si se repite). Vi\u00f1etas que empiecen por \u00ab- \u00bb, con n\u00fameros de segmento.
- propuestas (m\u00e1ximo 12, por orden de importancia):
  \u00b7 "norma": un patr\u00f3n que aparece en dos o m\u00e1s segmentos de esta tanda. Red\u00e1ctala como las normas del manual: "calco" (qu\u00e9 hac\u00eda el borrador), "correccion" (\u2717 borrador \u2192 \u2713 revisi\u00f3n, con el n\u00famero de segmento), "resolucion" (c\u00f3mo se resuelve en general) y "excepciones".
  \u00b7 "preferencia": un cambio que aparece una sola vez. Misma redacci\u00f3n, pero es solo una \u00abpreferencia posible\u00bb.
  \u00b7 "termino": una equivalencia fija de un t\u00e9rmino, nombre propio, organismo o t\u00edtulo. Usa los campos "en", "es" y "nota" en lugar de calco/correccion/resolucion; "titulo" puede ser el t\u00e9rmino ingl\u00e9s.
  \u00b7 Si un cambio confirma una norma, t\u00e9rmino o preferencia de la lista de abajo, no crees otra: devuelve {"refuerza":"<id>","segmentos":[...]} y nada m\u00e1s en esa propuesta.
  \u00b7 No propongas lo que el manual ya recoge ni lo que \u00e9l ya descart\u00f3. No conviertas en norma la correcci\u00f3n de un error puntual (una cifra, una omisi\u00f3n, una mala interpretaci\u00f3n) salvo que revele un patr\u00f3n.
- contradicciones: entradas del manual que su revisi\u00f3n contradiga: {"entrada":"unas palabras copiadas tal cual de la entrada","titulo":"su encabezado, o el t\u00e9rmino de su fila","id":"su id si es una de las ya aprendidas, si no null","motivo":"qu\u00e9 hizo en la revisi\u00f3n, seg. N"}. Lista vac\u00eda si no hay.
Escribe en espa\u00f1ol.

## Normas, t\u00e9rminos y preferencias ya aprendidos (id \u00b7 tipo \u00b7 t\u00edtulo \u00b7 apariciones)
${vis}

## Propuestas que \u00e9l descart\u00f3 (no las vuelvas a proponer)
${rej}

## Manual actual
${man}

## Segmentos con cambios
${M0?'(Algunos datos se han sustituido por etiquetas entre llaves, como {PAIS1}: tr\u00e1talas como nombres opacos y c\u00f3pialas tal cual si las citas.)\n\n':''}${segs}

(Los otros ${t.origen.length-ch.length} segmentos de la tanda los dej\u00f3 como estaban.)`;
}
const contras=res=>(Array.isArray(res&&res.contradicciones)?res.contradicciones:[]).slice(0,10).map(c=>({entrada:String(c.entrada||''),titulo:String(c.titulo||''),id:String(c.id||''),motivo:String(c.motivo||'')}));
async function guardarPropuestas(res,origen){
  const props=Array.isArray(res&&res.propuestas)?res.propuestas.slice(0,12):[],now=Date.now();let n=0;
  // No vuelve a guardar lo que ya est\u00e1 propuesto, aceptado, descartado o borrado definitivamente, aunque la IA lo repita.
  const vistas=new Set(S.reglas.map(claveRegla));
  for(const p of props){
    if(!p||typeof p!=='object')continue;
    const segs=(Array.isArray(p.segmentos)?p.segmentos:[]).map(Number).filter(Number.isFinite).slice(0,20);
    const ref=p.refuerza&&S.reglas.find(r=>r.id===String(p.refuerza)&&(r.estado==='propuesta'||r.estado==='activa'));
    if(ref){await db.doc('reglas/'+ref.id).update({apariciones:(ref.apariciones||1)+1,refuerzos:[...(ref.refuerzos||[]),{doc:origen.doc,tanda:origen.tanda,segmentos:segs,fecha:now}].slice(-20)});n++;continue}
    if(p.refuerza)continue;
    const tipo=['norma','preferencia','termino'].includes(p.tipo)?p.tipo:'preferencia';
    const data={tipo,titulo:String(p.titulo||p.en||'').slice(0,200),texto:componer(p),segmentos:segs,apariciones:1,estado:'propuesta',origen,fecha:now};
    if(tipo==='termino'){data.en=String(p.en||p.titulo||'');data.es=String(p.es||'');data.nota=String(p.nota||'')}
    if(!data.titulo&&!data.en)continue;
    const k=claveRegla(data);
    if(vistas.has(k))continue;
    vistas.add(k);
    await db.collection('reglas').add(data);n++;
  }
  return props.slice(0,n);
}
const claveRegla=r=>(r.tipo==='termino'?'t:'+norm(r.en||r.titulo||''):'r:'+norm(r.titulo||'')).replace(/[^a-z0-9:]+/g,'');
function listasReglas(M){
  const g=M?x=>M.guard(x):x=>x;
  return{vis:g(S.reglas.filter(r=>r.estado==='propuesta'||r.estado==='activa').map(r=>`- ${r.id} \u00b7 ${r.tipo} \u00b7 ${r.codigo?r.codigo+' ':''}${r.titulo||r.en+' \u2192 '+r.es} \u00b7 ${r.apariciones||1} vez/veces`).join('\n'))||'(ninguna)',
    rej:g(S.reglas.filter(r=>r.estado==='rechazada'||r.estado==='vetada').slice(-200).map(r=>`- ${r.tipo==='termino'?(r.en||r.titulo)+' \u2192 '+(r.es||''):r.titulo}`).join('\n'))||'(ninguna)'};
}
function buildAprender(pares,nombre,M0){
  const M=M0||mkIdent;
  const{vis,rej}=listasReglas(M0);let txt='',n=0;
  for(const[i,o,e]of pares){const l=`[${i}]\nEN: ${M.mask(o,'en')}\nES: ${M.mask(e,'es')}\n\n`;if(bytes(txt)+bytes(l)>140000)break;txt+=l;n++}
  const man=manualAprender(pares.slice(0,n).map(x=>x[1]).join('\n'),pares.slice(0,n).map(x=>x[2]).join('\n'),M0);
  return{n,partes:{segmentos:txt,listas:vis+'\n'+rej,aprendido:manualEfectivo.aprendido||'',manual:man},prompt:`Eres traductor de las Naciones Unidas (ingl\u00e9s\u2192espa\u00f1ol) y mantienes el manual de estilo de un compa\u00f1ero. Te doy una traducci\u00f3n hecha por \u00e9l (${nombre}): el original y su traducci\u00f3n, segmento a segmento. No hay borrador con el que comparar: se trata de aprender su estilo para que las pr\u00f3ximas pretraducciones lo imiten. Anal\u00edzala y devuelve SOLO un objeto JSON con esta forma:

{"resumen":"...","propuestas":[{"tipo":"norma","titulo":"...","calco":"...","ejemplo":"...","resolucion":"...","excepciones":"...","segmentos":[12],"refuerza":null}],"contradicciones":[{"entrada":"...","titulo":"...","id":null,"motivo":"..."}]}

- resumen: los rasgos de su estilo agrupados por patrones (construcci\u00f3n de la frase, orden, l\u00e9xico, conectores, puntuaci\u00f3n, tratamiento de nombres, cifras y f\u00f3rmulas). Vi\u00f1etas que empiecen por \u00ab- \u00bb, con n\u00fameros de segmento.
- propuestas (m\u00e1ximo 12, por orden de importancia):
  \u00b7 "norma": una soluci\u00f3n sistem\u00e1tica que aparece en dos o m\u00e1s segmentos y que una traducci\u00f3n apegada al ingl\u00e9s no dar\u00eda. "calco": lo que har\u00eda esa traducci\u00f3n literal; "ejemplo": EN \u2192 ES con el n\u00famero de segmento; "resolucion": c\u00f3mo se resuelve en general; "excepciones".
  \u00b7 "preferencia": una soluci\u00f3n que aparece una sola vez pero que parece elegida a prop\u00f3sito.
  \u00b7 "termino": una equivalencia fija de un t\u00e9rmino, nombre propio, organismo, t\u00edtulo o f\u00f3rmula. Usa los campos "en", "es" y "nota".
  \u00b7 Si algo confirma una norma, t\u00e9rmino o preferencia de la lista de abajo, no crees otra: devuelve {"refuerza":"<id>","segmentos":[...]} y nada m\u00e1s en esa propuesta.
  \u00b7 No propongas lo que el manual ya recoge ni lo que \u00e9l ya descart\u00f3. No propongas lo que es simplemente correcto en cualquier traducci\u00f3n de las Naciones Unidas: busca lo que distingue su estilo.
- contradicciones: entradas del manual que su traducci\u00f3n contradiga de forma sistem\u00e1tica: {"entrada":"unas palabras copiadas tal cual de la entrada","titulo":"su encabezado, o el t\u00e9rmino de su fila","id":"su id si es una de las ya aprendidas, si no null","motivo":"qu\u00e9 hace \u00e9l, seg. N"}. Lista vac\u00eda si no hay.
Escribe en espa\u00f1ol.

## Normas, t\u00e9rminos y preferencias ya aprendidos (id \u00b7 tipo \u00b7 t\u00edtulo \u00b7 apariciones)
${vis}

## Propuestas que \u00e9l descart\u00f3 (no las vuelvas a proponer)
${rej}

## Manual actual
${man}

${M0?'(Algunos datos se han sustituido por etiquetas entre llaves, como {PAIS1}: tr\u00e1talas como nombres opacos y c\u00f3pialas tal cual si las citas.)\n\n':''}## Su traducci\u00f3n${n<pares.length?' (los '+n+' primeros de '+pares.length+' segmentos)':''}
${txt}`};
}
async function aprenderDe(key,pares,nombre,origen,guardar,conMascara,op={}){
  if(S.run)return;
  const ctl=new AbortController();
  S.flash[key]='';S.run={tid:key,ctl,msg:`Analizando tu traducci\u00f3n (${fN(pares.length)} segmentos)\u2026`};render();
  let aviso='';
  try{
    const M=conMascara?await getMasker():null;
    const{prompt,n,partes}=buildAprender(pares,M?'documento actual':nombre,M);
    if(M&&!op.sinComprobar){const F=fugasEnvio(partes,M);if(F.length)return pararPorFugas(key,F,sin=>aprenderDe(key,pares,nombre,origen,guardar,conMascara,{sinComprobar:sin}))}
    S.enviado['apr-'+key]=M?prompt:null;
    let oL=0;
    // Learning from one of the translator's references: it travels as it is (the owner's exception).
    const conRef=!M&&origen.tanda==='referencia'?[{kind:'fixed',text:prompt.slice(0,prompt.length-partes.segmentos.length)},{kind:'refs',text:partes.segmentos}]:null;
    const res0=await sample.json(prompt,{signal:ctl.signal,...modelOpts('apr'),...(conRef?{parts:conRef}:{}),onText:({text})=>{oL=text.length;if(S.run&&!S.run.w){S.run.w=1;S.run.msg='Redactando las normas\u2026';updRun()}}});
    registrar(origen.tanda==='referencia'?'Aprender de una referencia':'Aprender de mi traducci\u00f3n',{...origen,docId:origen.docId||'',tanda:origen.tanda==='referencia'?'':(S.tandas.find(x=>x.id===origen.tid)?etq(S.tandas.find(x=>x.id===origen.tid)):origen.tanda)},prompt,oL,(sample.last||{}).usage,modelOpts('apr'),null,0,false,partes);
    const res=unmaskRes(res0,M);
    const props=await guardarPropuestas(res,origen);
    await guardar({aprendida:true,resumen:String(res&&res.resumen||''),resumenMk:M?String(res0&&res0.resumen||''):'',contradicciones:contras(res),fAprendida:Date.now()});
    aviso=(props.length?'':'La IA no ha encontrado nada nuevo que a\u00f1adir al manual. ')+(n<pares.length?`Solo cab\u00edan los ${fN(n)} primeros segmentos de ${fN(pares.length)}.`:'');
  }catch(e){if(!(e&&e.code==='cancelled'))aviso=errMsg(e)}
  S.run=null;S.flash[key]=aviso.trim();render();
}
const aprenderModelo=t=>aprenderDe(t.id,t.origen.map((o,i)=>[t.ini+i,o,t.revisada[i]]),curDoc().nombre+', '+etq(t).toLowerCase(),{docId:S.docId,doc:curDoc().nombre,tid:t.id,tanda:'tu traducci\u00f3n'},data=>db.doc(tp(t)).update(data),true);
const aprenderRef=r=>{const c=refData(r);if(!c.tm)return;return aprenderDe(r.id,c.tm.en.map((e,i)=>[i+1,e,c.tm.es[i]]),r.nombre,{doc:r.nombre,tid:r.id,tanda:'referencia'},data=>db.doc('refs/'+r.id).update(data))};
function runBox(key){return S.run&&S.run.tid===key?`<p><span class="spin"></span><span id="runmsg">${esc(S.run.msg)}</span></p><button data-act="stop">Detener</button>`:''}
function aprendido(x){return`${x.resumen?`<div class="notas">${esc(x.resumen)}</div>`:''}${(x.contradicciones||[]).length?`<div class="msg"><strong>Entradas del manual que tu traducci\u00f3n contradice:</strong><br>${x.contradicciones.map(c=>`\u2022 ${esc(c.entrada)}: ${esc(c.motivo)}`).join('<br>')}<br><span class="note">Corr\u00edgelas en la pesta\u00f1a Manual si procede.</span></div>`:''}`}
/* Lo que se env\u00eda a \u00abAprender\u00bb: los segmentos cambiados, sin los que solo cambian la forma de una etiqueta, el art\u00edculo
   delante de ella, los espacios o la puntuaci\u00f3n del final (de eso ya se ocupa etqDeRevision, sin IA). */
function cambiosDe(t,M){
  const sinRuido=x=>{let y=String(x||'');if(M)y=M.mask(y,'es').replace(Masker.tagRe(),'\u00a7');return norm(y).replace(/\b(?:el|la|los|las|del|al|de|a)\s+\u00a7/g,'\u00a7').replace(/[\s.,;:!?\u00bb\u201d"\u2019')\]]+$/,'').replace(/\s+/g,' ').trim()};
  const todos=t.origen.map((o,i)=>({i,o,b:t.borrador?.[i]||'',r:t.revisada[i],n:t.ini+i})).filter(x=>clean(x.b)!==clean(x.r));
  const ch=todos.filter(x=>sinRuido(x.b)!==sinRuido(x.r));
  return{ch,ruido:todos.length-ch.length};
}
/* Tandas revisadas de este documento que a\u00fan no han pasado por \u00abAprender\u00bb, seguidas. */
const sinAprender=()=>S.tandas.filter(x=>x.revisada&&x.borrador&&x.estado==='revisada').sort((a,b)=>a.n-b.n);
async function destilar(t,op={}){return destilarVarias([t],op)}
async function destilarVarias(T,op={}){
  if(S.run||!T.length)return;
  const d=curDoc(),t=T[0],key=t.id;
  let M=null;try{M=await getMasker()}catch{}
  const partes=T.map(x=>({t:x,...cambiosDe(x,M)}));
  const ch=partes.flatMap(p=>p.ch.map(x=>({...x,i:x.n-1})));   // buildDistill numera con t.ini+i: se pasa ini 1
  const ruido=partes.reduce((a,p)=>a+p.ruido,0);
  const nada=partes.filter(p=>!p.ch.length);
  for(const p of nada)await db.doc(tp(p.t)).update({estado:'destilada',resumen:p.ruido?`Solo cambiaste formas de etiquetas, art\u00edculos, espacios o la puntuaci\u00f3n final (${p.ruido} segmento${p.ruido>1?'s':''}): de eso ya se ocupa la app sin IA.`:'No cambiaste nada en esta tanda: no hay nada nuevo que aprender.',contradicciones:[]}).catch(()=>{});
  if(!ch.length)return;
  if(!sample)return flash(key,'Revisi\u00f3n guardada. Esta vista no puede llamar a la IA para aprender de ella.');
  const ctl=new AbortController(),lab=T.length>1?`${etq(T[0])} a ${etq(T[T.length-1]).toLowerCase()}`:etq(t);
  S.flash[key]='';S.run={tid:key,ctl,msg:`Comparando tus ${ch.length} cambios con el borrador${T.length>1?` (${T.length} tandas)`:''}\u2026`};render();
  let aviso='';
  try{
    const total=T.reduce((a,x)=>a+x.origen.length,0),prD=buildDistill({ini:1,origen:{length:total}},ch,M);let oL=0;
    if(M&&!op.sinComprobar){const F=fugasEnvio(buildDistill.partes,M);if(F.length)return pararPorFugas(key,F,sin=>destilarVarias(T,{sinComprobar:sin}))}
    S.enviado['apr-'+key]=M?prD:null;
    const res0=await sample.json(prD,{signal:ctl.signal,...modelOpts('apr'),onText:({text})=>{oL=text.length;if(S.run&&!S.run.w){S.run.w=1;S.run.msg='Redactando las normas\u2026';updRun()}}});
    registrar('Aprender de la revisi\u00f3n'+(T.length>1?` (${T.length} tandas)`:''),{docId:S.docId,doc:d.nombre,tid:t.id,tanda:lab},prD,oL,(sample.last||{}).usage,modelOpts('apr'),null,0,false,buildDistill.partes);
    const res=unmaskRes(res0,M);
    const props=await guardarPropuestas(res,{docId:S.docId,doc:d.nombre,tid:t.id,tanda:lab});
    const resumen=String(res&&res.resumen||''),resumenMk=M?String(res0&&res0.resumen||''):'';
    for(const p of partes.filter(p=>p.ch.length))await db.doc(tp(p.t)).update({estado:'destilada',resumen:p.t===t?resumen:`Aprendida junto con ${etq(t).toLowerCase()}: el resumen y las propuestas est\u00e1n all\u00ed.`,resumenMk:p.t===t?resumenMk:'',contradicciones:p.t===t?contras(res):[]});
    aviso=(props.length?'':'La IA no ha encontrado nada nuevo que a\u00f1adir al manual.')+(ruido?` No he enviado ${ruido} segmento${ruido>1?'s':''} cuyo \u00fanico cambio era la forma de una etiqueta, un art\u00edculo, espacios o la puntuaci\u00f3n final.`:'');
  }catch(e){if(!(e&&e.code==='cancelled'))aviso=errMsg(e)+' Tu revisi\u00f3n sigue guardada: pulsa \u00abAprender de la revisi\u00f3n\u00bb para reintentarlo.'}
  S.run=null;S.flash[key]=aviso.trim();render();
}

/* Busca en el manual base la entrada que tu revisi\u00f3n contradice y la deja seleccionada en el editor. */
/* Where a contradicted entry is (the owner's request, 2026-12-12: "Abrir en el manual" must land ON the entry, to edit it).
   The AI gives a short literal quote, the entry's heading (or a table row's term) and, for a learnt rule, its id. A learnt
   rule opens in Normas; anything else in the base manual's editor, the whole entry selected. -> {regla} | {a, z} | null */
const plegar=s=>String(s).split('').map(ch=>ch.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()[0]||' ').join('');
const palabrasEnt=x=>[...new Set(plegar(String(x||'').replace(/[\u00ab\u00bb\u201c\u201d"*|]/g,' ')).match(/[a-z0-9]{4,}/g)||[])];
function reglaDeEntrada(c,minimo){
  const R=S.reglas.filter(r=>r.estado==='activa'||r.estado==='propuesta');
  if(c.id){const r=R.find(x=>x.id===c.id);if(r)return{r,sc:1}}
  const ws=palabrasEnt(c.entrada+' '+(c.titulo||''));if(ws.length<2)return null;
  let best=null;
  for(const r of R){const t=new Set(palabrasEnt([r.codigo,r.titulo,r.texto,r.en,r.es,r.nota].join(' ')));const sc=ws.filter(w=>t.has(w)).length/ws.length;if(!best||sc>best.sc)best={r,sc}}
  return best&&best.sc>=minimo?best:null;
}
function lugarEnManual(txt,c){
  const low=plegar(txt),lineas=[];let p=0;for(const l of txt.split('\n')){lineas.push({a:p,z:p+l.length,t:low.slice(p,p+l.length)});p+=l.length+1}
  const esc2=w=>w.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const lineaDe=i=>lineas.findIndex(l=>i>=l.a&&i<=l.z);
  let k=-1,sc=0;
  // 1) The literal quote (all of it, its first words, up to its first stop).
  const q=String(c.entrada||'').replace(/[\u00ab\u00bb\u201c\u201d"]/g,'').trim();
  for(const x of[q,q.slice(0,40),q.split(/[:;,.(]/)[0]]){const ws=plegar(x).match(/[a-z0-9\u00f1]+/g)||[];if(ws.join('').length<6)continue;
    const m=new RegExp(ws.map(esc2).join('[^a-z0-9]+')).exec(low);if(m){k=lineaDe(m.index);sc=1;break}}
  // 2) Its heading, or the row of a table whose first cell is that term.
  const ti=plegar(String(c.titulo||'').replace(/[\u00ab\u00bb\u201c\u201d"*]/g,'')).replace(/\s+/g,' ').trim();
  if(k<0&&ti.length>=3){k=lineas.findIndex(l=>/^\s*#/.test(l.t)&&l.t.replace(/\s+/g,' ').includes(ti));
    if(k<0)k=lineas.findIndex(l=>/^\s*\|/.test(l.t)&&plegar(l.t.split('|')[1]||'').replace(/[*\s]+/g,' ').trim()===ti);
    if(k>=0)sc=1}
  // 3) The line with most words in common.
  if(k<0){const ws=palabrasEnt(c.entrada+' '+(c.titulo||''));if(ws.length>=2)lineas.forEach((l,i)=>{const t=new Set(l.t.match(/[a-z0-9]{4,}/g)||[]);const s=ws.filter(w=>t.has(w)).length/ws.length;if(s>sc){sc=s;k=i}});if(sc<0.5)k=-1}
  if(k<0)return null;
  // The whole entry: a table row; else from its heading to the next heading of the same level or higher; else the paragraph.
  const L=lineas,h=l=>{const m=/^\s*(#+)\s/.exec(l.t);return m?m[1].length:0};
  if(/^\s*\|/.test(L[k].t))return{a:L[k].a,z:L[k].z,sc};
  let i=k;while(i>0&&!h(L[i])&&k-i<40)i--;
  if(h(L[i])>=3||(h(L[i])&&i===k)){const n=h(L[i]);let j=i+1;while(j<L.length&&!(h(L[j])&&h(L[j])<=n))j++;while(j-1>i&&!L[j-1].t.trim())j--;return{a:L[i].a,z:L[j-1].z,sc}}
  let a=k,z=k;while(a>0&&L[a-1].t.trim()&&!h(L[a-1]))a--;while(z<L.length-1&&L[z+1].t.trim()&&!h(L[z+1]))z++;
  return{a:L[a].a,z:L[z].z,sc};
}
function abrirEntrada(c){
  const aviso=`Tu revisi\u00f3n contradice esta entrada${c.motivo?': '+c.motivo:''}. Ed\u00edtala si procede.`;
  const base=S.manualBase??S.manualFile??'',lug=base?lugarEnManual(base,c):null;
  const reg=reglaDeEntrada(c,c.id?0:0.6);
  if(reg&&(c.id&&reg.sc===1||!lug||reg.sc>lug.sc)){
    const R=reg.r;S.view='normas';S.filtro=R.estado==='propuesta'?'propuesta':'aceptadas';S.editRule=R.id;S.avisoRegla={id:R.id,txt:aviso};
    Object.assign(S.drafts,{'er-tit':R.titulo||'','er-txt':R.texto||'','er-en':R.en||'','er-es':R.es||'','er-nota':R.nota||''});render();
    setTimeout(()=>{const b=document.querySelector(`[data-act="guardarRegla"][data-id="${CSS.escape(R.id)}"]`);const cd=b&&b.closest('.card');if(cd){cd.scrollIntoView({block:'center'});const f=cd.querySelector('textarea,input');if(f)f.focus({preventScroll:true})}},60);
    return;
  }
  S.view='manual';S.editMan=true;S.drafts.man=base;S.manLugar=lug;
  S.flash.man=lug?aviso:`No encuentro \u00ab${cut(c.entrada||c.titulo||'',60)}\u00bb en el manual base: b\u00fascala a mano (puede estar en lo aprendido, en la pesta\u00f1a Normas).`;
  render();setTimeout(()=>marcarEntrada(),60);
}
/* Selects the place found in the manual's editor and scrolls it to the top third (lines wrap: measured, not counted). */
function marcarEntrada(){
  const ta=document.querySelector('textarea[data-draft=man]'),L=S.manLugar;if(!ta||!L)return;
  const v=ta.value;ta.value=v.slice(0,L.a);ta.scrollTop=0;const h=ta.scrollHeight;ta.value=v;
  ta.focus({preventScroll:true});ta.setSelectionRange(L.a,L.z);ta.scrollTop=Math.max(0,h-ta.clientHeight/3);
  ta.scrollIntoView({block:'nearest'});
}
/* Opcional, con coste: la IA corrige solo los segmentos con avisos, con los avisos como gu\u00eda. */
async function corregirAvisos(t,op={}){
  if(S.run||!sample)return;const AV=avisosDe(t)||[],idx=AV.map((a,i)=>a.length?i:-1).filter(i=>i>=0);if(!idx.length)return;
  const ctl=new AbortController();S.flash[t.id]='';S.run={tid:t.id,ctl,msg:`Corrigiendo ${idx.length} segmentos con avisos\u2026`};render();
  let aviso='';
  try{
    const M=await getMasker(),mk=(x,l)=>M?M.mask(x,l):x;
    // Los avisos citan palabras del original o de la traducci\u00f3n: tambi\u00e9n se enmascaran, y se comprueba que nada se escape.
    const segs=idx.map(i=>`<<<${t.ini+i}>>>\nORIGINAL: ${mk(t.origen[i],'en')}\nTRADUCCI\u00d3N: ${mk(t.borrador[i],'es')}\nAVISOS: ${M?M.guard(AV[i].map(a=>a.msg).join(' | ')):AV[i].map(a=>a.msg).join(' | ')}`).join('\n\n');
    if(M&&!op.sinComprobar){const F=fugasEnvio({segmentos:segs},M);if(F.length){S.run=null;return pararPorFugas(t.id,F,sin=>corregirAvisos(t,{sinComprobar:sin}))}}
    const prompt=`${INSTR}\n\n${M?MK_REGLAS+'\n\n':''}# TAREA\nUn control autom\u00e1tico ha encontrado posibles problemas en estas traducciones. Corrige cada una SOLO en lo que se\u00f1alan sus avisos, si de verdad hay un problema; si el aviso no procede, deja la traducci\u00f3n igual. No cambies nada m\u00e1s.\n\n${segs}\n\n# FORMATO\nUna l\u00ednea por segmento, con su marcador: <<<72>>> traducci\u00f3n corregida. Sin comentarios ni notas.`;
    const mo=modelOpts(),t0=Date.now(),r=await sample(prompt,{signal:ctl.signal,...mo});
    registrar('Corregir avisos',{docId:S.docId,doc:curDoc().nombre,tid:t.id,tanda:etq(t)},prompt,r.text.length,r.usage,mo,quienResp(mo,r),Date.now()-t0);
    const b=t.borrador.slice();let n=0,mal=0;
    for(const m of r.text.matchAll(/^\s*<<<(\d+)>>>\s*(.+)$/gm)){const i=+m[1]-t.ini;if(!idx.includes(i))continue;let x=m[2].trim();
      if(M){if(Masker.tagsDe(x)!==Masker.tagsDe(mk(t.borrador[i],'es'))){mal++;continue}x=M.unmask(x,'es')}
      if(x&&x!==b[i]){b[i]=x;n++}}
    await db.doc(tp(t)).update({borrador:b,borradorAntes:t.borrador,fBorrador:Date.now()});
    aviso=`Corregidos ${n} de ${idx.length} segmentos con avisos.${mal?` En ${mal} la IA cambi\u00f3 las etiquetas y he dejado la traducci\u00f3n anterior.`:''}`;
  }catch(e){if(!(e&&e.code==='cancelled'))aviso=errMsg(e)}
  S.run=null;S.flash[t.id]=aviso;render();
}

/* ---------- Pesta\u00f1a Calidad (fase 6.2 y 6.4) ---------- */
function vCalidad(){
  if(!db)return`<div class="empty">${esc(S.dbMsg)}</div>`;
  const L=S.medidas||[],pct=x=>String(Math.round(x)).replace('.',',');
  const media=(G,k)=>G.reduce((a,m)=>a+(m[k]||0),0)/G.length;
  const grupo=(G,key,lab)=>{const m=new Map();for(const x of G){const k=key(x);if(!m.has(k))m.set(k,[]);m.get(k).push(x)}return[...m].map(([k,g])=>({lab:lab(g[0]),n:g.length,par:media(g,'parecido'),pal:media(g,'pal'),sin:g.reduce((a,x)=>a+x.sin,0)/g.reduce((a,x)=>a+x.n,0)*100}))};
  const docs=new Map();for(const m of L){if(!docs.has(m.docId))docs.set(m.docId,[]);docs.get(m.docId).push(m)}
  const avT=L.reduce((a,m)=>a+(m.segAvisos||0),0),avC=L.reduce((a,m)=>a+(m.avisosCambiados||0),0);
  const porCtl={};for(const m of L)for(const[k,[a,c]]of Object.entries(m.porControl||{})){porCtl[k]=porCtl[k]||[0,0];porCtl[k][0]+=a;porCtl[k][1]+=c}
  const exp=S.ajustes.experimento,base=L.filter(m=>(m.revMax||24000)===24000&&m.contexto!=='full'),prueba=L.filter(m=>m.revMax===15000);
  const cmp=G=>G.length?`${pct(media(G,'parecido'))} de parecido \u00b7 ${pct(media(G,'pal'))} palabras cambiadas de cada 100 (${G.length} tandas)`:'sin tandas';
  const expHtml=exp?`<div class="msg"><strong>Experimento en marcha:</strong> la parte revisada que se env\u00eda en modo econ\u00f3mico es de 15.000 bytes en lugar de 24.000. ${prueba.length<5?`Van ${prueba.length} de 5 tandas medidas.`:''}<br>Con 24.000: ${cmp(base)}.<br>Con 15.000: ${cmp(prueba)}.${prueba.length>=5?`<div class="row" style="margin-top:6px"><button class="pri sm" data-act="experimento" data-v="quedar">Quedarme con 15.000</button><button class="sm" data-act="experimento" data-v="volver">Volver a 24.000</button></div>`:`<div class="row" style="margin-top:6px"><button class="sm" data-act="experimento" data-v="volver">Parar el experimento</button></div>`}</div>`
    :base.length>=5&&!prueba.length&&(S.ajustes.revMax||24000)===24000?`<div class="card" style="margin:12px 0"><h3 style="font-size:17px">Un experimento para gastar menos</h3><p class="note">Tienes ${base.length} tandas medidas. En modo econ\u00f3mico, cada tanda lleva hasta 24.000 bytes de tu parte revisada (unos 8.000 tokens). Se puede probar con 15.000 en las pr\u00f3ximas 5 tandas y comparar cu\u00e1nto corriges. No cambio nada sin que lo pidas.</p><button class="sm" data-act="experimento" data-v="probar">Probar con 15.000 bytes</button></div>`
    :(S.ajustes.revMax===15000?`<p class="note">Parte revisada en modo econ\u00f3mico: 15.000 bytes (lo elegiste tras el experimento). <button class="ghost sm" data-act="experimento" data-v="volver">Volver a 24.000</button></p>`:'');
  const fila=m=>`<tr><td>${esc(m.tanda||'')}</td><td class="num">${pct(m.parecido)}</td><td class="num">${pct(m.pal)}</td><td class="num">${m.sin} de ${m.n}</td><td class="num">${m.segAvisos||0}${m.segAvisos?` (${m.avisosCambiados||0} cambiados)`:''}</td><td class="note">${esc(NOMBRE_MOD(m.modelo||''))}${m.esfuerzo?' \u00b7 '+esc(ESF_TXT[m.esfuerzo]||m.esfuerzo):''}${m.contexto?' \u00b7 '+(m.contexto==='full'?'completo':'econ\u00f3mico'):''}</td></tr>`;
  return`<h2>Calidad de las pretraducciones</h2>
  <p class="sub">Al guardar cada revisi\u00f3n, la app mide cu\u00e1nto cambiaste la pretraducci\u00f3n: el <b>parecido</b> (0 a 100; 100 = no tocaste nada), las <b>palabras cambiadas</b> de cada 100 de tu versi\u00f3n y los <b>segmentos sin tocar</b>. Son las mismas cuentas que el medidor de DeepL Assistant. Con pocas tandas, las diferencias no dicen mucho.</p>
  ${expHtml}
  ${L.length?`<div class="row" style="align-items:stretch;margin:12px 0">${[['Tandas medidas',L.length,''],['Parecido medio',pct(media(L,'parecido')),'de 100'],['Palabras cambiadas',pct(media(L,'pal')),'de cada 100'],['Avisos que corregiste',avT?pct(avC/avT*100)+' %':'\u2014',avT?`${avC} de ${avT} segmentos con aviso`:'']].map(([l,v,x])=>`<div class="card" style="flex:1;min-width:160px"><span class="note">${l}</span><strong style="font-size:26px;line-height:1.1">${v}</strong><span class="note">${x}</span></div>`).join('')}</div>
  <section class="panel"><h3>Por modelo, esfuerzo y contexto</h3><div class="scroll"><table class="stack"><thead><tr><th>Configuraci\u00f3n</th><th>Tandas</th><th>Parecido</th><th>Palabras cambiadas</th><th>Sin tocar</th></tr></thead><tbody>${grupo(L,m=>[m.modelo,m.esfuerzo,m.contexto].join('|'),m=>`${NOMBRE_MOD(m.modelo||'')}${m.esfuerzo?' \u00b7 '+(ESF_TXT[m.esfuerzo]||m.esfuerzo):''} \u00b7 ${m.contexto==='full'?'completo':'econ\u00f3mico'}`).map(g=>`<tr><td>${esc(g.lab)}</td><td class="num">${g.n}${g.n<5?' <span class="note">(pocas)</span>':''}</td><td class="num">${pct(g.par)}</td><td class="num">${pct(g.pal)}</td><td class="num">${pct(g.sin)} %</td></tr>`).join('')}</tbody></table></div></section>
  ${Object.keys(porCtl).length?`<section class="panel"><h3>Los avisos del control, \u00bfaciertan?</h3><p class="note">Cu\u00e1ntos segmentos con cada aviso cambiaste luego t\u00fa. Un control que casi nunca coincide con tus cambios se puede silenciar.</p><div class="scroll"><table class="stack"><thead><tr><th>Control</th><th>Segmentos con aviso</th><th>Los cambiaste</th></tr></thead><tbody>${Object.entries(porCtl).sort((a,b)=>b[1][0]-a[1][0]).map(([k,[a,c]])=>`<tr><td>${esc(CONTROLES[k]||k)}</td><td class="num">${a}</td><td class="num">${c} (${pct(c/a*100)} %)</td></tr>`).join('')}</tbody></table></div></section>`:''}
  ${[...docs].map(([id,G])=>`<section class="panel"><h3>${esc(G[0].doc||'(sin nombre)')}</h3><div class="scroll"><table class="stack"><thead><tr><th>Tanda</th><th>Parecido</th><th>Palabras cambiadas</th><th>Sin tocar</th><th>Avisos</th><th>Pretraducida con</th></tr></thead><tbody>${G.sort((a,b)=>(a.tn||0)-(b.tn||0)).map(fila).join('')}</tbody></table></div></section>`).join('')}`
  :'<p class="empty">Todav\u00eda no hay ninguna tanda medida. La medida se hace al guardar tu revisi\u00f3n de una tanda pretraducida.</p>'}`;
}

/* ---------- Consolidar normas (fase 6.3), a petici\u00f3n y con coste ---------- */
async function consolidar(){
  if(S.run||!sample)return;
  const L=S.reglas.filter(r=>r.estado==='activa'&&(r.tipo==='norma'||r.tipo==='preferencia'));
  if(L.length<2){S.flash.normas='Hacen falta al menos dos normas o preferencias para consolidar.';render();return}
  const ctl=new AbortController();S.run={tid:'normas',ctl,msg:`Revisando ${L.length} normas y preferencias\u2026`};S.consol=null;render();
  try{
    const lista=L.map(r=>`[${r.id}] ${r.tipo==='norma'?'NORMA':'PREFERENCIA'} \u00b7 ${r.titulo||''} (vista ${r.apariciones||1} ${(r.apariciones||1)>1?'veces':'vez'})\n${String(r.texto||'').slice(0,1500)}`).join('\n\n');
    const prompt=`Mantienes el manual de estilo de un traductor de las Naciones Unidas (ingl\u00e9s\u2192espa\u00f1ol). Estas son las normas y preferencias que ha ido aceptando. Busca:
1. DUPLICADOS: dos o m\u00e1s que dicen lo mismo o casi. Prop\u00f3n una sola, que recoja todo lo de las fusionadas (ejemplos incluidos), redactada como ellas.
2. CONTRADICCIONES: dos que piden cosas opuestas. Di cu\u00e1l parece mandar (la m\u00e1s reciente, la m\u00e1s vista o la m\u00e1s concreta) y por qu\u00e9.
No propongas cambios de estilo ni normas nuevas. Si no hay nada, devuelve listas vac\u00edas.

Devuelve SOLO un objeto JSON: {"fusiones":[{"ids":["id1","id2"],"tipo":"norma"|"preferencia","titulo":"...","texto":"...","motivo":"..."}],"contradicciones":[{"ids":["id1","id2"],"manda":"id1","motivo":"..."}]}

${lista}`;
    const mo=modelOpts('apr'),t0=Date.now();let oL=0;
    const res=await sample.json(prompt,{signal:ctl.signal,...mo,onText:({text})=>{oL=text.length}});
    registrar('Consolidar normas',{docId:'',doc:''},prompt,oL,(sample.last||{}).usage,mo,null,Date.now()-t0);
    const ok=new Set(L.map(r=>r.id)),bien=x=>Array.isArray(x.ids)&&x.ids.length>=2&&x.ids.every(id=>ok.has(id));
    S.consol={fusiones:(res&&Array.isArray(res.fusiones)?res.fusiones:[]).filter(bien),contradicciones:(res&&Array.isArray(res.contradicciones)?res.contradicciones:[]).filter(bien)};
    S.flash.normas=S.consol.fusiones.length||S.consol.contradicciones.length?'':'No hay duplicados ni contradicciones entre tus normas y preferencias.';
  }catch(e){if(!(e&&e.code==='cancelled'))S.flash.normas=errMsg(e)}
  S.run=null;render();
}
async function consolAplicar(v,k){
  const C=S.consol;if(!C)return;
  if(v==='fno'){C.fusiones.splice(k,1)}
  else if(v==='cno'){C.contradicciones.splice(k,1)}
  else if(v==='fsi'){const f=C.fusiones[k];if(!f)return;const R0=S.reglas.filter(r=>f.ids.includes(r.id)),ap=R0.reduce((a,r)=>a+(r.apariciones||1),0);
    const id='r'+Date.now().toString(36);
    await db.doc('reglas/'+id).set({tipo:f.tipo==='preferencia'?'preferencia':'norma',titulo:String(f.titulo||R0[0].titulo||''),texto:String(f.texto||''),estado:'activa',fecha:Date.now(),apariciones:ap,codigo:(R0.find(r=>r.codigo)||{}).codigo||'',origen:{doc:'Consolidaci\u00f3n',tanda:R0.map(r=>r.codigo||r.titulo).join(' + ')},fusionDe:f.ids});
    for(const r of R0)await db.doc('reglas/'+r.id).update({estado:'fusionada',fusionadaEn:id});
    C.fusiones.splice(k,1);S.flash.normas=`Fusionadas ${R0.length} en una.`}
  else if(v==='csi'){const c=C.contradicciones[k];if(!c)return;for(const id of c.ids.filter(x=>x!==c.manda))await db.doc('reglas/'+id).update({estado:'rechazada'});C.contradicciones.splice(k,1);S.flash.normas='Quitada del manual la que no manda (est\u00e1 en Descartadas por si la quieres recuperar).'}
  if(!C.fusiones.length&&!C.contradicciones.length)S.consol=null;
  render();
}
function vConsol(){
  const C=S.consol;if(!C)return'';const tit=id=>{const r=S.reglas.find(x=>x.id===id);return r?(r.codigo?r.codigo+'. ':'')+(r.titulo||r.en||''):id};
  return`<div class="card" style="margin:12px 0"><h3 style="font-size:17px">Propuestas de consolidaci\u00f3n</h3>
  ${C.fusiones.map((f,k)=>`<div class="card" style="margin:8px 0"><b>Fusionar:</b> ${f.ids.map(id=>'\u00ab'+esc(tit(id))+'\u00bb').join(' + ')}<br><span class="note">${esc(f.motivo||'')}</span><div class="txt" style="margin-top:6px"><b>${esc(f.titulo||'')}</b><br>${md(String(f.texto||''))}</div><div class="row"><button class="pri sm" data-act="consol" data-v="fsi" data-k="${k}">Fusionar</button><button class="sm" data-act="consol" data-v="fno" data-k="${k}">Descartar</button></div></div>`).join('')}
  ${C.contradicciones.map((c,k)=>`<div class="card" style="margin:8px 0"><b>Se contradicen:</b> ${c.ids.map(id=>'\u00ab'+esc(tit(id))+'\u00bb').join(' y ')}<br>Manda: \u00ab${esc(tit(c.manda))}\u00bb. <span class="note">${esc(c.motivo||'')}</span><div class="row"><button class="pri sm" data-act="consol" data-v="csi" data-k="${k}">Quedarme con la que manda</button><button class="sm" data-act="consol" data-v="cno" data-k="${k}">Descartar</button></div></div>`).join('')}</div>`;
}

/* ---------- Puente con DeepL Assistant (extensi\u00f3n 7.18.0 o posterior: Ajustes \u203a IA \u203a Pretraducciones de Claude) ---------- */
let daListo=false;
window.addEventListener('message',e=>{if(e.source===window&&e.data&&e.data.__da==='da-pretrad/1'&&e.data.type==='ready')daListo=true});
/* Una petici\u00f3n a DeepL Assistant. Un puente que se qued\u00f3 en la p\u00e1gina tras actualizar la extensi\u00f3n contesta \u00abupdated\u00bb,
   con retraso: se espera por si responde uno nuevo y, si no, se dice que hay que recargar. */
function daPedir(m,ms){return new Promise(r=>{const id=Math.random().toString(36).slice(2);let fin=false,viejo=null;const f=e=>{const d=e.data;if(e.source===window&&d&&d.__da==='da-pretrad/1'&&d.id===id){if(d.reason==='updated'){viejo=d;return}fin=true;removeEventListener('message',f);r(d)}};addEventListener('message',f);try{postMessage({__pretrad:'pt/1',id,...m},'*')}catch{}setTimeout(()=>{if(!fin){removeEventListener('message',f);r(viejo||{ok:false,reason:'timeout'})}},Math.max(ms||2500,2200))})}
const DA_ERR={timeout:()=>`No encuentro DeepL Assistant en esta p\u00e1gina. Comprueba que tienes la versi\u00f3n 7.18.0 o posterior y que en Ajustes \u203a IA \u203a Pretraducciones de Claude est\u00e1 marcado \u00abRecibir pretraducciones de la app\u00bb; despu\u00e9s, recarga esta p\u00e1gina.${' Si es la primera vez que la usas en UMBRA, pulsa all\u00ed tambi\u00e9n \u00abPermitir tambi\u00e9n UMBRA\u00bb.'}`,
  off:()=>'En DeepL Assistant est\u00e1 desactivado: m\u00e1rcalo en Ajustes \u203a IA \u203a Pretraducciones de Claude.',
  token:()=>'El c\u00f3digo de enlace no coincide con el de DeepL Assistant: c\u00f3pialo de nuevo de Ajustes \u203a IA \u203a Pretraducciones de Claude.',
  empty:()=>'La tanda no tiene ning\u00fan segmento pretraducido que enviar.',
  no_extension:()=>'DeepL Assistant se ha actualizado o reiniciado: recarga esta p\u00e1gina y vuelve a intentarlo.',
  updated:()=>'DeepL Assistant se ha actualizado: recarga esta p\u00e1gina.',
  blocked:()=>'DeepL Assistant ha dejado de responder a esta p\u00e1gina durante diez minutos, tras varios c\u00f3digos de enlace equivocados. Comprueba el c\u00f3digo y vuelve a intentarlo m\u00e1s tarde.',
  origin:()=>'DeepL Assistant no acepta mensajes desde esta direcci\u00f3n.',
  too_many:()=>'DeepL Assistant acepta como mucho 15 nombres por petici\u00f3n cuando investiga.',
  perm:()=>'En DeepL Assistant no est\u00e1 permitida esa funci\u00f3n: m\u00e1rcala en Ajustes \u203a IA \u203a Pretraducciones de Claude.'};
/* Qu\u00e9 necesita cada funci\u00f3n y por qu\u00e9 est\u00e1 desactivada, para decirlo junto al bot\u00f3n. */
const DA_FUNC={encargo:'Leer el encargo abierto',pull:'Leer mis revisiones',names:'Leer los t\u00e9rminos de mis glosarios',quotes:'Buscar citas en mis bitextos',manual:'Leer mis reglas y giros',glossary_put:'Un glosario propio de la app',tags:'Un glosario propio de la app'};
const DA_VER={tags:'7.23.0',quotes:'7.28.0',lookup:'7.29.0',encargo:'7.38.0'},verNum=v=>String(v||'').split('.').map(n=>+n||0).reduce((a,n,i)=>a+n*Math.pow(1000,2-i),0);
const daPuede=f=>!!(S.da&&S.da.estado==='ok'&&(S.da.features||[]).includes(f));
function daPorque(f){
  const d=S.da;if(!S.ajustes.daToken)return'Falta el c\u00f3digo de enlace de DeepL Assistant (Ajustes de IA \u203a DeepL Assistant).';
  if(!d||d.estado==='comprobando')return'Comprobando el enlace con DeepL Assistant\u2026';
  if(d.estado!=='ok')return daEstadoTxt();
  if(!(d.features||[]).includes(f))return`DeepL Assistant ${d.version&&verNum(d.version)<verNum(DA_VER[f]||'7.20.0')?'es la versi\u00f3n '+d.version+': hace falta la '+(DA_VER[f]||'7.20.0')+' o posterior':'no lo permite'}: marca \u00ab${DA_FUNC[f]}\u00bb en Ajustes \u203a IA \u203a Pretraducciones de Claude.`;
  return'';
}
function daEstadoTxt(){
  const d=S.da;if(!S.ajustes.daToken)return'DeepL Assistant: sin c\u00f3digo de enlace.';
  if(!d||d.estado==='comprobando')return'DeepL Assistant: comprobando\u2026';
  if(d.estado==='ok')return`DeepL Assistant: enlazado \u00b7 bitexto \u00ab${d.name||'(el de la memoria)'}\u00bb \u00b7 versi\u00f3n ${d.version||'?'}`;
  if(d.estado==='token')return'DeepL Assistant: c\u00f3digo incorrecto. C\u00f3pialo de nuevo de Ajustes \u203a IA \u203a Pretraducciones de Claude.';
  if(d.estado==='off')return'DeepL Assistant: el puente est\u00e1 desactivado (Ajustes \u203a IA \u203a Pretraducciones de Claude).';
  if(d.estado==='updated')return'DeepL Assistant se ha actualizado: recarga esta p\u00e1gina.';
  if(d.estado==='blocked')return DA_ERR.blocked();
  return`DeepL Assistant: no encontrado en esta p\u00e1gina.${' Si acabas de activarlo, recarga esta p\u00e1gina.'}`;
}
/* Al abrir la app y al pedirlo: \u00bfest\u00e1 DeepL Assistant, con qu\u00e9 versi\u00f3n y qu\u00e9 funciones permite? */
async function daComprobar(){
  if(!S.ajustes.daToken){S.da=null;return}
  S.da={estado:'comprobando'};render();
  const r=await daPedir({type:'ping',token:S.ajustes.daToken},3000);
  S.da=r.ok?{estado:'ok',version:r.version||'',name:r.name||'',features:Array.isArray(r.features)?r.features:['send','terms'],t:Date.now()}:{estado:r.reason||'timeout',t:Date.now()};
  render();
  if(S.da.estado==='ok'&&daPuede('names'))daNombres(false).catch(()=>{});
  if(S.da.estado==='ok'&&daPuede('tags'))daEtiquetas().catch(()=>{});
}
/* Los nombres de tus glosarios de DeepL Assistant, una vez al d\u00eda como mucho (o con el bot\u00f3n): alimentan la detecci\u00f3n
   y la resoluci\u00f3n autom\u00e1tica de etiquetas. */
async function daNombres(forzar){
  const c=S.nombresDAcfg||{},todos=daPuede('names_all');
  // DeepL Assistant 7.28.0 also gives the terms in lower case (`common`): they go to the AI as terminology, never masked.
  if(!forzar&&c.fecha&&Date.now()-c.fecha<864e5&&(!todos||c.todos))return;
  const r=await daPedir({type:'names',token:S.ajustes.daToken,...(todos?{all:true}:{})},12000);
  if(!r.ok){if(forzar)S.flash.da=(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido responder.'))();render();return}
  const L=(r.names||[]).filter(x=>x&&x.term&&x.es).slice(0,20000).map(x=>({t:String(x.term),e:String(x.es),w:String(x.where||''),...(x.common?{c:1}:{})}));
  try{await db.doc('config/nombresDA').set({L,fecha:Date.now(),...(todos?{todos:true}:{})})}catch{}
  if(forzar){const nc=L.filter(x=>x.c).length;S.flash.da=`Tra\u00eddos ${fN(L.length)} t\u00e9rminos de tus glosarios de DeepL Assistant${nc?` (${fN(L.length-nc)} nombres y ${fN(nc)} t\u00e9rminos corrientes)`:''}.`;render()}
}
/* The quotations of a batch (DeepL Assistant 7.28.0, box "Buscar citas en mis bitextos"): what its section Citas would show
   for each original, the passages of the translator's bitexts it reuses with their official translation. Kept in the batch
   (`citas`: {index: [{b: bitext, s, t, sh: share, sp: [[start, end]]}]}); they go to the AI as references. */
async function daCitas(t,M){
  if(!S.ajustes.daToken||!daPuede('quotes'))return null;
  if(S.run&&S.run.tid===t.id){S.run.msg='Buscando citas en tus bitextos (DeepL Assistant)\u2026';updRun()}
  await daConsulta(t,M).catch(()=>null);
  const r=await daPedir({type:'quotes',token:S.ajustes.daToken,originals:t.origen.slice(0,300)},45000);
  if(!r.ok)return null;
  const k=x=>String(x||'').replace(/[\s\u00a0\u202f]+/g,' ').trim(),by=new Map((r.results||[]).map(x=>[k(x.source),x])),citas={};
  t.origen.forEach((o,i)=>{const x=by.get(k(o));if(!x||!Array.isArray(x.quotes)||!x.quotes.length)return;
    const igual=k(o)===o;citas[i]=x.quotes.slice(0,4).map(q=>({b:String(q.name||''),s:String(q.s||''),t:String(q.t||''),sh:+q.share||0,sp:igual&&Array.isArray(q.spans)?q.spans.filter(p=>Array.isArray(p)&&p[1]>p[0]):[]}))});
  t.citas=citas;
  try{await db.doc(tp(t)).update({citas})}catch{}
  return citas;
}
/* What a batch asks DeepL Assistant to look up in its bitexts (7.29.0, `lookup`): the names, terms and short quotations
   of the batch, read from the MASKED text as the references are, so that no hidden name is asked for and none comes back
   because of it. */
function consultaQs(t,M){
  const all=t.origen.map(o=>M?Masker.sinEtiquetas(M.mask(o,'en')):o).join('\n');
  return[...new Set([...terminos(all).slice(0,30),...comillasDe(all)])].slice(0,40);
}
const comillasDe=x=>[...String(x).matchAll(/[\u201c"\u2018]([^\u201d"\u2019]{12,200})[\u201d"\u2019]/g)].map(m=>m[1].trim());
async function daConsulta(t,M){
  if(!daPuede('lookup'))return null;
  const queries=consultaQs(t,M);if(!queries.length){t.consulta=[];return t.consulta}
  const r=await daPedir({type:'lookup',token:S.ajustes.daToken,queries},20000);
  if(!r.ok)return null;
  t.consulta=(r.results||[]).filter(x=>x&&x.q&&Array.isArray(x.hits)&&x.hits.length).map(x=>({q:String(x.q),n:+x.n||x.hits.length,hits:x.hits.slice(0,3).map(h=>({b:String(h.name||''),s:String(h.s||''),t:String(h.t||'')}))}));
  try{await db.doc(tp(t)).update({consulta:t.consulta})}catch{}
  return t.consulta;
}
/* DeepL Assistant's bitexts for the prompt, in one block (open, as the references): first the quotations of these segments,
   then the segments found by the live lookup, without those already given as a quotation. -> { txt, cit, con } */
function citasPrompt(t,idxs){
  const C=t.citas||{},cits=[],cons=[],ya=new Set(),k=x=>String(x||'').replace(/\s+/g,' ').trim().toLowerCase();let b=0,nc=0;
  for(const i of idxs)for(const q of C[i]||[]){const l=`[${t.ini+i}] \u00ab${q.b}\u00bb\nEN: ${q.s}\nES: ${q.t}`;if(b+l.length>15000)break;cits.push(l);ya.add(k(q.s));b+=l.length+2}
  for(const x of t.consulta||[]){const H=x.hits.filter(h=>!ya.has(k(h.s)));if(!H.length)continue;
    const l=`\u00ab${x.q}\u00bb${x.n>1?` (en ${x.n} segmentos)`:''}\n`+H.map(h=>{ya.add(k(h.s));return`  EN (${h.b}): ${h.s}\n  ES: ${h.t}`}).join('\n');if(b+l.length>25000)break;cons.push(l);nc++;b+=l.length+2}
  const txt=(cits.length?`### Citas que reutilizan estos segmentos ([n\u00ba] bitexto, original y traducci\u00f3n oficial): reproduce la traducci\u00f3n oficial del pasaje citado y adapta solo el tiempo, la persona o la concordancia\n\n${cits.join('\n\n')}`:'')
    +(cits.length&&cons.length?'\n\n':'')+(cons.length?`### Consulta: segmentos de mis bitextos con los nombres, t\u00e9rminos y citas cortas de esta tanda (mandan en terminolog\u00eda)\n\n${cons.join('\n\n')}`:'');
  return{txt,cit:idxs.filter(i=>C[i]&&C[i].length).length,con:nc};
}
/* Tu revisi\u00f3n, tra\u00edda de DeepL Assistant: la versi\u00f3n final de su registro o la de la memoria (al pulsar \u00abCopiar\u00bb en DeepL). */
async function daTraer(t){
  const tok=S.ajustes.daToken;if(!tok||!daPuede('pull'))return flash(t.id,daPorque('pull'));
  flash(t.id,'Pidiendo tu revisi\u00f3n a DeepL Assistant\u2026');
  const res=[];
  for(let i=0;i<t.origen.length;i+=2000){const r=await daPedir({type:'pull',token:tok,originals:t.origen.slice(i,i+2000)},8000);if(!r.ok)return flash(t.id,(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido responder ('+(r.reason||'error')+').'))());res.push(...(r.results||[]))}
  const by=new Map(res.map(x=>[norm(x.source||'').trim(),x]));
  let n=0,cam=0;const falt=[];
  const lineas=t.origen.map((o,i)=>{const x=by.get(norm(o).trim());if(x&&x.target){n++;if(x.changed)cam++;return x.target}falt.push(t.ini+i);return String(t.borrador?.[i]||'')});
  S.drafts['rev-'+t.id]=lineas.join('\n');S.forceRender=true;
  flash(t.id,`Tra\u00eddos de DeepL Assistant ${n} de ${t.origen.length} segmentos (${cam} cambiados respecto a la pretraducci\u00f3n).${falt.length?` Faltan ${falt.length} que no encuentro revisados (${falt.slice(0,8).join(', ')}${falt.length>8?'\u2026':''}): se quedan con la pretraducci\u00f3n.`:''} Revisa el recuadro y pulsa \u00abGuardar revisi\u00f3n\u00bb.`);
}
/* Tu glosario de etiquetas, a un glosario propio de DeepL Assistant (\u00abPretraducciones (etiquetas)\u00bb), nunca a otro. */
async function daGlosario(){
  const tok=S.ajustes.daToken;if(tok&&!daPuede('glossary_put')){S.flash.datos='Comprobando el enlace con DeepL Assistant\u2026';render();await daComprobar().catch(()=>{})}
  if(!tok||!daPuede('glossary_put')){S.flash.datos='No se ha enviado nada. '+daPorque('glossary_put');render();return}
  const txt=S.tandas.map(t=>t.origen.join('\n')).join('\n');
  const caso=k=>{const i=norm(txt).indexOf(k);return i>=0&&norm(txt.slice(i,i+k.length))===k?txt.slice(i,i+k.length):k};
  const entries=Object.entries(S.glosEtq||{}).map(([k,v])=>({source:(S.glosOrig||{})[k]||caso(k),target:v}));
  if(!entries.length){S.flash.datos='Tu glosario de etiquetas est\u00e1 vac\u00edo.';render();return}
  const r=await daPedir({type:'glossary_put',token:tok,entries},8000);
  S.flash.datos=r.ok?`DeepL Assistant: ${r.added} entradas nuevas y ${r.updated} actualizadas en su glosario \u00ab${r.name}\u00bb (lo ves en sus Ajustes \u203a Glosarios).`:(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido guardarlas.'))();render();
}
/* The encargo open in DeepL Assistant (its window \u00abEncargo\u00bb): its name, the sentences of the original and the blocks it was
   cut into, for a new document with those same cuts (plan() uses them while the pending segments are still those). */
async function daEncargo(){
  const tok=S.ajustes.daToken;if(!tok||!daPuede('encargo'))return flash('nuevo',daPorque('encargo'));
  const r=await daPedir({type:'encargo',token:tok},8000);
  if(!r.ok)return flash('nuevo',(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido responder ('+(r.reason||'error')+').'))());
  const e=r.encargo;
  if(!e||!Array.isArray(e.segments)||!e.segments.length)return flash('nuevo','En DeepL Assistant no hay ning\u00fan encargo abierto con bloques: cr\u00e9alo con el bot\u00f3n \u00abEncargo\u00bb del panel y recorta sus bloques en \u00abPretraducir\u00bb.');
  const seg=e.segments.map(x=>clean(String(x).replace(/[\t\r\n]+/g,' '))).filter(Boolean);
  S.drafts['n-nom']=clean(e.name)||S.drafts['n-nom']||'';
  S.drafts['n-pen']=seg.join('\n');
  const cuts=(e.cuts||[]).map(n=>+n||0).filter(n=>n>0);
  S.daCortes=cuts.reduce((a,n)=>a+n,0)===seg.length?{name:clean(e.name),cuts,first:seg[0],last:seg[seg.length-1]}:null;
  S.flash.nuevo='';render();
}
/* El manual de tus reglas y giros, tra\u00eddo de DeepL Assistant: el mismo camino que el archivo (ves el plan y confirmas). */
async function daManual(){
  const tok=S.ajustes.daToken;if(!tok||!daPuede('manual')){S.flash.dpl=daPorque('manual');S.dplErr=true;render();return}
  S.flash.dpl='Pidiendo el manual a DeepL Assistant\u2026';S.dplErr=false;render();
  const r=await daPedir({type:'manual',token:tok},8000);
  if(!r.ok){S.flash.dpl=(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido responder.'))();S.dplErr=true;render();return}
  try{S.dpl=await dplLeer({name:'Manual de DeepL Assistant ('+(r.date||'')+').md',text:async()=>String(r.manual||'')});if(r.date&&!S.dpl.fechaOrigen)S.dpl.fechaOrigen=r.date;S.flash.dpl=''}
  catch(err){S.dpl=null;S.dplErr=true;S.flash.dpl=err&&err.message||'No he podido leer el manual.'}
  render();
}
function vDA(){
  const d=S.da,ok=d&&d.estado==='ok',tok=S.ajustes.daToken;
  return`<h3>DeepL Assistant</h3>
  <p class="note">${esc(daEstadoTxt())}</p>
  ${S.flash.da?`<div class="msg">${esc(S.flash.da)}</div>`:''}
  <div class="row"><input type="text" data-draft="da-token-aj" placeholder="${tok?esc(tok):'C\u00f3digo de enlace: XXXX-XXXX-XXXX'}" aria-label="C\u00f3digo de enlace de DeepL Assistant" style="flex:1;min-width:160px"><button class="sm" data-act="daAj" data-v="token">${tok?'Cambiar el c\u00f3digo':'Guardar el c\u00f3digo'}</button><button class="sm" data-act="daAj" data-v="ping"${tok?'':' disabled'}>Comprobar</button></div>
  ${ok?`<p class="note" style="margin:6px 0 2px">Funciones permitidas en DeepL Assistant: ${['send','terms','pull','names','manual','glossary_put','tags','quotes'].map(f=>`${(d.features||[]).includes(f)?'\u2713':'\u2717'} ${esc({send:'recibir tandas',terms:'buscar nombres',pull:'leer tus revisiones',names:'leer los t\u00e9rminos de tus glosarios',manual:'leer tus reglas y giros',glossary_put:'escribir en su glosario de etiquetas',tags:'darme las etiquetas que marcas',quotes:'buscar citas en tus bitextos'}[f])}`).join(' \u00b7 ')}.</p>
  ${!(d.features||[]).includes('quotes')?`<p class="note" style="margin:2px 0">Para que cada tanda lleve las citas de tus bitextos con su traducci\u00f3n oficial, activa en DeepL Assistant (versi\u00f3n ${DA_VER.quotes} o posterior), en Ajustes, la casilla \u00abBuscar citas en mis bitextos\u00bb.</p>`:''}
  ${!(d.features||[]).includes('tags')&&verNum(d.version)>=verNum(DA_VER.tags)?`<p class="note" style="margin:2px 0">Para que la app enmascare lo que marques en DeepL Assistant, activa all\u00ed, en Ajustes, la casilla \u00abUn glosario propio de la app\u00bb.</p>`:''}
  ${S.daTagsErr?`<div class="msg err">${esc(S.daTagsErr)}</div>`:''}
  <div class="row"><button class="sm" data-act="daAj" data-v="nombres"${daPuede('names')?'':` disabled title="${esc(daPorque('names'))}"`}>Traer los t\u00e9rminos de mis glosarios</button>${S.nombresDAcfg&&S.nombresDAcfg.fecha?`<span class="note">${fN((S.nombresDAcfg.L||[]).length)} t\u00e9rmino${(S.nombresDAcfg.L||[]).length===1?'':'s'}, del ${esc(new Date(S.nombresDAcfg.fecha).toLocaleDateString('es-ES'))}</span>`:''}</div>`:''}`;
}

async function daEnviar(t){
  const tok=S.ajustes.daToken;
  if(!tok){S.daAsk=t.id;render();return}
  // Con enmascaramiento, cada par lleva lo que la IA no vio (el nombre del original y la forma que se repuso), para que
  // DeepL Assistant lo marque como placa met\u00e1lica y lo revises con cuidado.
  let M=null;try{if(mkCfg(curDoc()).on)M=await getMasker()}catch{}
  const L=M?M.list():[],byTag=new Map(L.map(e=>[e.tag,e])),NO=new Set(['NUM','FECHA','SIMB','URL']);
  const ocultos=(o,b)=>{if(!M)return[];const out=[],ya=new Set(),oN=o.toLowerCase();
    for(const m of M.mask(o,'en').matchAll(Masker.tagRe())){const e=byTag.get(Masker.tagBase(m[0]));if(!e||NO.has(e.cat)||ya.has(e.tag))continue;ya.add(e.tag);
      const src=[...(e.todas||e.forms)].filter(f=>oN.includes(String(f).toLowerCase())).sort((x,y)=>y.length-x.length)[0]||e.orig;
      out.push({src,es:e.unk?'':String(e.es||'')})}
    return out};
  const pairs=t.origen.map((o,i)=>{const b=String(t.borrador?.[i]||''),n=ocultos(o,b);return n.length?{source:o,target:b,names:n}:{source:o,target:b}}).filter(p=>p.target.trim());
  if(!pairs.length)return flash(t.id,DA_ERR.empty());
  flash(t.id,'Enviando a DeepL Assistant\u2026');
  // En trozos de 500 pares; la extensi\u00f3n registra adem\u00e1s cada tanda como primera traducci\u00f3n (para su medidor).
  let r={ok:true,added:0,updated:0,skipped:0};
  for(let i=0;i<pairs.length;i+=500){const x=await daPedir({type:'send',token:tok,pairs:pairs.slice(i,i+500),label:(curDoc()||{}).nombre+' \u00b7 '+etq(t),docId:S.docId,docName:(curDoc()||{}).nombre||''},6000);if(!x.ok){r=x;break}r={...x,added:r.added+(x.added||0),updated:r.updated+(x.updated||0),skipped:r.skipped+(x.skipped||0)}}
  if(r.ok){S.daAsk=null;flash(t.id,`Enviados a DeepL Assistant: ${r.added} segmentos nuevos${r.updated?`, ${r.updated} actualizados`:''}${r.skipped?`, ${r.skipped} ya estaban`:''}. Bitexto \u00ab${r.name}\u00bb, ahora con ${fN(r.total)} segmentos.`);return}
  if(r.reason==='token')S.daAsk=t.id;
  flash(t.id,(DA_ERR[r.reason]||(()=>'DeepL Assistant no ha podido guardarlos ('+(r.reason||'error')+').'))());
}

/* ---------- Copiar y descargar ---------- */
/* ---------- Adapt an existing translation to the learnt style ----------
   A translation made elsewhere (by another translator, an engine, an older version) is pasted into a batch; "Adaptar
   al estilo" sends it with everything a pretranslation sends (manual, rules, your models, Legacy, references), masked
   the same way, and asks for the fewest changes that make it follow your style. The answer is the batch's draft. */
function vAdaptar(t){
  if(t.borrador&&!t.existente)return'';
  if(t.existente)return`<p class="note" style="margin-top:0">Traducci\u00f3n existente guardada (${t.existente.filter(Boolean).length} de ${t.origen.length} segmentos): ${t.borrador?'el borrador es su adaptaci\u00f3n a tu estilo':'\u00abAdaptar al estilo\u00bb la ajusta a tu manual, tus normas y tus modelos, con los menos cambios posibles'}. <button class="lnk" data-act="adpQuitar" data-id="${esc(t.id)}">Quitarla</button>${hb('pretrad-adapt')}</p>`;
  if(S.adp!==t.id)return'';
  return`<div class="card" style="margin:8px 0"><b>Adaptar una traducci\u00f3n existente</b>${hb('pretrad-adapt')}<p class="note" style="margin:4px 0">Pega la traducci\u00f3n que ya existe: el bitexto (original TAB traducci\u00f3n) o solo la columna en espa\u00f1ol, una l\u00ednea por segmento (${t.origen.length}). La IA la adaptar\u00e1 a tu estilo cambiando solo lo necesario; va enmascarada, como el original.</p><textarea rows="6" data-draft="adp-${esc(t.id)}" aria-label="Traducci\u00f3n existente" placeholder="Una l\u00ednea por segmento"></textarea><div class="row" style="margin-top:6px"><button class="sm ghost" data-act="adpAbrir" data-id="${esc(t.id)}">Cancelar</button><span class="sp"></span><button class="sm pri" data-act="adpGuardar" data-id="${esc(t.id)}">Guardar</button></div></div>`;
}
async function adpGuardar(t){
  const txt=String(S.drafts['adp-'+t.id]||'').replace(/\r/g,'').replace(/\n+$/,'');
  if(!txt.trim())return flash(t.id,'Pega primero la traducci\u00f3n existente.');
  const lines=txt.split('\n');
  if(lines.length!==t.origen.length)return flash(t.id,`La traducci\u00f3n tiene ${lines.length} l\u00edneas y la tanda ${t.origen.length}. Tiene que haber una por segmento, en el mismo orden.`);
  const ex=lines.map(l=>{const i=l.indexOf('\t');return(i>=0?l.slice(i+1).split('\t')[0]:l).trim()});
  try{await db.doc(tp(t)).update({existente:ex})}catch(e){return flash(t.id,'No se pudo guardar ('+(e&&e.code||'error')+').')}
  delete S.drafts['adp-'+t.id];S.adp=null;
  flash(t.id,'Traducci\u00f3n existente guardada. Pulsa \u00abAdaptar al estilo\u00bb para que la IA la ajuste a tu manual, tus normas y tus modelos.');
}
/* ---------- A batch, in order (proposal A, the owner's choice 2026-12-10) ----------
   One bar: the action that comes next, the ways to take the text out (\u25be), the other actions (\u22ef). One grey line with
   what went to the AI. The three steps as tabs. */
function menuDD(label,items,title,cls){
  const L=items.filter(Boolean);if(!L.length)return'';
  return`<details class="dd${cls?' '+cls:''}"><summary class="ddb" title="${esc(title||label)}" aria-label="${esc(title||label)}">${label}</summary><div class="ddm">${L.join('')}</div></details>`;
}
function barraTanda(t,busy,corriendo){
  const id=esc(t.id),dis=busy||!sample?' disabled':'',etqOn=mkCfg(curDoc()).on&&Masker,falt=t.borrador?t.borrador.filter(x=>!x).length:0;
  let pri='',sec='',saca=[];const mas=[];
  if(t.lote){}
  else if(!t.borrador){
    pri=`<button class="pri" data-act="pretrad" data-id="${id}"${dis}>${t.existente?'Adaptar al estilo':'Pretraducir esta tanda'}</button>`;
    if(!t.existente)sec=`<button data-act="adpAbrir" data-id="${id}" aria-expanded="${S.adp===t.id?'true':'false'}">Adaptar una traducci\u00f3n existente\u2026</button>`;
    if(siguientesLibres(t).length&&!S.cola)mas.push(`<button data-act="serie" data-id="${id}" aria-expanded="${S.serie===t.id?'true':'false'}"${dis}>Esta y las siguientes\u2026</button>`);
  }else{
    const priCopia=!falt&&!t.revisada;
    pri=falt?`<button class="pri" data-act="faltan" data-id="${id}"${busy?' disabled':''}>Completar los ${falt} que faltan</button>`
      :!t.revisada?`<button class="pri" data-act="copiar" data-id="${id}" data-c="solo">Copiar para DeepL</button>`
      :t.estado==='revisada'?`<button class="pri" data-act="destilar" data-id="${id}"${dis}>Aprender de la revisi\u00f3n</button>`
      :`<button class="pri" data-act="copiar" data-id="${id}" data-c="rev">Copiar revisi\u00f3n</button>`;
    saca=[priCopia?'':`<button data-act="copiar" data-id="${id}" data-c="solo">Copiar solo la traducci\u00f3n</button>`,`<button data-act="daEnviar" data-id="${id}" title="A\u00f1ade los pares de esta tanda al bitexto elegido en DeepL Assistant">Enviar a DeepL Assistant</button>`,`<button data-act="copiar" data-id="${id}" data-c="bor">Copiar bitexto</button>`,`<button data-act="bajar" data-id="${id}" data-c="bor">Descargar .txt</button>`,t.revisada&&t.estado==='revisada'?`<button data-act="copiar" data-id="${id}" data-c="rev">Copiar revisi\u00f3n</button>`:''];
    sec=`<button data-act="pretrad" data-id="${id}"${dis}>${t.existente?'Volver a adaptar':'Volver a pretraducir'}</button>`;
  }
  if(etqOn)mas.unshift(`<button data-act="revEtq" data-id="${id}"${busy?' disabled':''}>Revisar etiquetas</button>`);
  mas.push(`<button class="dan" data-act="borrarTanda" data-id="${id}"${corriendo?' disabled title="Espera a que termine o detenla"':''}>Borrar tanda</button>`);
  return`<div class="tbar">${pri}${saca.filter(Boolean).length?menuDD('\u25be',saca,'Otras formas de sacar el texto','saca'):''}${sec}${menuDD('\u22ef',mas,'M\u00e1s acciones','mas')}</div>`;
}
/* One grey line: what goes (or went) to the AI with this batch. */
function estadoEnvio(t){
  if(t.modelo)return'';
  const nRefs=refsActivas().length,mkOn=mkCfg(curDoc()).on,x=t.envio,P=[];
  if(t.borrador&&x)P.push(x.mk?`<span class="ok">\u2713 Enviada enmascarada \u00b7 ${x.n===1?'1 dato oculto':x.n+' datos ocultos'}</span>`:'<span class="no">Enviada sin enmascarar</span>');
  else P.push(mkOn?'<span class="ok">Enmascarado</span>':'<span class="no">Sin enmascarar</span>');
  if(t.modeloIA)P.push(`${esc(t.modeloIA)}${t.esfuerzoIA?' \u00b7 esfuerzo '+esc(t.esfuerzoIA):''}`);
  if(t.borrador&&t.dur>=1000)P.push(t.diferido?`lleg\u00f3 en ${seg(t.dur)}`:`${seg(t.dur)}`);
  if(t.borrador&&t.tokEnv)P.push(`${t.tokReal?'':'\u2248 '}${fN(t.tokEnv)} \u2192 ${fN(t.tokSal||0)} tokens`);
  P.push(`contexto ${t.borrador&&t.ctxModo?esc(t.ctxModo):ECO()?'econ\u00f3mico':'completo'}`);
  const rx=t.borrador&&x&&x.rx;
  if(!rx)P.push(`${nRefs?nRefs+' referencia'+(nRefs>1?'s':''):'sin referencias'} <button class="lnk" data-act="view" data-v="refs">${nRefs?'Ver':'A\u00f1adir'}</button>`);
  return`<div class="tstat">${P.join('<span class="dot">\u00b7</span>')}<span class="fin">${t.borrador&&x?`<button class="lnk" data-act="verEnviado" data-id="${esc(t.id)}">Ver lo enviado</button>`:''}${hb('pretrad-privacy')}</span></div>${rx?`<div class="tstat rx"><b>La IA recibi\u00f3:</b> ${rxTxt(rx)}</div>`:''}`;
}
/* What a batch's prompt carried, in words: how much of the model translation, the revisions, the manual, the learnt
   rules, the DeepL Assistant glossaries, Legacy and the references. */
function rxTxt(r){
  const P=[],cuanto=(a,b)=>a>=b?fN(b):`<span class="amb">${fN(a)} de ${fN(b)}</span>`;
  if(r.mod)P.push(`tu traducci\u00f3n modelo ${r.mod[0]>=r.mod[1]?'entera ('+fN(r.mod[1])+' segmentos)':cuanto(r.mod[0],r.mod[1])+' segmentos'}`);
  else P.push('<span class="amb">ninguna traducci\u00f3n modelo</span>');
  if(r.rev&&r.rev[1])P.push(`tus revisiones (${cuanto(r.rev[0],r.rev[1])} segmentos)`);
  if(r.man)P.push(`${fN(r.man)} entradas del manual`);
  if(r.apr)P.push(`${fN(r.apr)} normas y t\u00e9rminos aprendidos`);
  if(r.da)P.push(`${fN(r.da)} t\u00e9rmino${r.da>1?'s':''} de tus glosarios de DeepL Assistant`);
  if(r.leg)P.push(`${fN(r.leg)} coincidencia${r.leg>1?'s':''} de Legacy`);
  if(r.pas)P.push(`${r.pas} pasaje${r.pas>1?'s':''} de Legacy como modelo de estilo`);
  if(r.est)P.push(`${r.est} modelo${r.est>1?'s':''} de estilo`);
  if(r.ref)P.push(`${r.ref} referencia${r.ref>1?'s':''}`);
  if(r.cit)P.push(`citas de tus bitextos en ${r.cit} segmento${r.cit>1?'s':''}`);
  if(r.con)P.push(`${r.con} consulta${r.con>1?'s':''} en tus bitextos`);
  return P.join(' \u00b7 ');
}
/* What went to the AI with this batch, in one line: masked or not, how many names it did not see. */
function selloEnvio(t){
  const x=t.envio;if(!t.borrador||!x)return'';
  return`<p class="sello ${x.mk?'ok':'no'}">${x.mk?`<b>Enviado enmascarado</b>: la IA no vio ${x.n===1?'1 dato oculto':x.n+' datos ocultos'} (nombres, cifras, fechas\u2026), solo sus etiquetas.`:'<b>Enviado sin enmascarar</b>: el documento est\u00e1 marcado como ya publicado.'} Tu Legacy y tus referencias van tal cual. <button class="lnk" data-act="verEnviado" data-id="${esc(t.id)}">Ver lo enviado</button>${hb('pretrad-privacy')}</p>`;
}
/* ---------- Terms still "Por decidir" in the drafts (no AI) ----------
   resyncBorradores rebuilds, from the answer with its tags (borradorMk), every segment of a batch not yet revised
   whose draft is still the text that came out last time (borradorSync): a Spanish form written in the tag table
   (by hand, from DeepL or learnt from a revision) reaches it at once. A segment edited by hand is left alone; older
   batches without borradorMk keep the text replacement (mkFix). It also notes which terms are still pending. */
async function resyncBorradores(lista,M0){
  let M=M0||null;
  if(!M){try{M=await getMasker()}catch(e){M=null}}
  if(!M)return 0;
  S.pendForms={doc:S.docId,L:M.list().filter(e=>e.unk).map(e=>({orig:e.orig,tag:e.tag}))};
  const T=(lista||S.tandas).filter(t=>t&&t.borradorMk&&t.borrador&&!t.revisada&&!t.modelo&&!t.lote);
  const ix=BS.indice(M);let n=0;
  for(const t of T){
    const b=t.borrador.slice(),sync=(t.borradorSync||[]).slice(),pend=t.origen.map((_,i)=>(t.borradorPend||[])[i]||[]);let cambio=false;
    t.borradorMk.forEach((mk,i)=>{
      if(!mk||b[i]!==sync[i])return;
      const r=BS.sustituir(mk,(t.borradorEnt||[])[i]||{},M,ix);if(!r)return;
      if(r.text!==b[i]){b[i]=r.text;sync[i]=r.text;n++;cambio=true}
      if(JSON.stringify(r.pend)!==JSON.stringify(pend[i])){pend[i]=r.pend;cambio=true}
    });
    if(cambio)try{await db.doc(tp(t)).update({borrador:b,borradorSync:sync,borradorPend:pend})}catch(e){}
  }
  return n;
}
const pendForms=()=>S.pendForms&&S.pendForms.doc===S.docId?S.pendForms.L:[];
const pendDe=t=>BS.pendientesDe(t,pendForms());
/* The draft of a segment with its pending terms in amber. */
function bordHtml(t,i,b){
  if(t.revisada||t.modelo)return esc(b);
  let P=BS.vigente(t,i)?((t.borradorPend||[])[i]||[]).slice():[];
  if(!BS.vigente(t,i))for(const x of pendForms()){if(!x.orig||x.orig.length<3)continue;const re=new RegExp('(?<![\\p{L}\\p{N}])'+x.orig.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','gu');for(const m of b.matchAll(re))P.push({s:m.index,e:m.index+m[0].length,tag:x.tag})}
  if(!P.length)return esc(b);
  P.sort((x,y)=>x.s-y.s);let h='',pos=0;
  for(const p of P){if(p.s<pos||p.e>b.length)continue;h+=esc(b.slice(pos,p.s))+`<mark class="pend" title="Sin traducir: ${esc(p.tag)}">${esc(b.slice(p.s,p.e))}</mark>`;pos=p.e}
  return h+esc(b.slice(pos));
}
/* One notice per batch: how many terms are still without a Spanish form, each one a link to its row. */
function pendAvisoHtml(t){
  if(!t.borrador||t.revisada||t.modelo||t.lote)return'';
  const P=pendDe(t);if(!P.length)return'';
  return`<div class="msg pendmsg"><span><strong>${P.length===1?'Queda 1 t\u00e9rmino sin traducir':'Quedan '+P.length+' t\u00e9rminos sin traducir'} en esta tanda:</strong> ${P.map(p=>`<button class="lnk" data-act="pendIr" data-id="${esc(t.id)}" data-v="${esc(p.orig)}" title="Ir a su fila en la tabla de etiquetas">${esc(p.orig)}</button>`).join(', ')}. ${t.borradorMk?'En cuanto escribas su forma espa\u00f1ola en la tabla de etiquetas, se pone sola en la pretraducci\u00f3n.':'Cuando escribas su forma espa\u00f1ola en la tabla de etiquetas, te propondr\u00e9 cambiarla en esta pretraducci\u00f3n.'}</span>${hb('pretrad-pend')}</div>`;
}
/* Export, copy or send: what each button does once it is clear there is nothing pending, or the translator said yes. */
async function sacarTexto(a,T,c,b){
  if(a==='bajarDoc'){const d=curDoc();const txt=S.tandas.map(x=>x.origen.map((o,i)=>o+'\t'+(x.revisada?.[i]||x.borrador?.[i]||'')).join('\n')).join('\n');return bajar(fname(d.nombre)+'_completo.txt',txt,'doc')}
  if(!T)return;
  if(a==='copiar')return copiar(c==='solo'?T.origen.map((_,i)=>String(T.borrador?.[i]||'').replace(/[\r\n]+/g,' ')).join('\n'):bitexto(T,c),b);
  if(a==='bajar')return bajar(`${fname(curDoc().nombre)}_${fname(etq(T))}${c==='rev'?'_revisada':''}.txt`,bitexto(T,c),T.id);
  if(a==='daEnviar')return daEnviar(T);
}
/* Before exporting a draft with terms still "Por decidir": a question, not a block. -> true when it asked. */
function pendPreguntar(a,T,c,b){
  if(c==='rev')return false;
  const n=a==='bajarDoc'?new Set(S.tandas.flatMap(x=>pendDe(x).map(p=>p.orig.toLowerCase()))).size:(T?pendDe(T).length:0);
  if(!n)return false;
  S.pendAsk={a,id:T?T.id:null,c:c||'',n};render();return true;
}
function pendAskHtml(where){
  const x=S.pendAsk;if(!x||(where==='doc'?x.id:x.id!==where))return'';
  const verbo=x.a==='copiar'?'copiar':x.a==='daEnviar'?'enviar':'exportar';
  return`<div class="confirm pendask"><span>${x.n===1?'Queda 1 t\u00e9rmino sin traducir':'Quedan '+x.n+' t\u00e9rminos sin traducir'} en ${x.id?'esta tanda':'el documento'}: \u00bf${verbo} igualmente?</span><span class="sp"></span><button data-act="pendNo">Cancelar</button><button class="pri" data-act="pendSi">${verbo[0].toUpperCase()+verbo.slice(1)} igualmente</button></div>`;
}
async function copiar(txt,btn){
  const o=btn.textContent;
  try{await navigator.clipboard.writeText(txt)}catch{const ta=document.createElement('textarea');ta.value=txt;document.body.append(ta);ta.select();try{document.execCommand('copy')}catch{}ta.remove()}
  btn.textContent='Copiado';setTimeout(()=>{btn.textContent=o},1500);
}
async function bajar(nombre,txt,k){
  if(!downloads)return flash(k,'Esta vista no permite descargar archivos: usa \u00abCopiar\u00bb.');
  try{await downloads.save({filename:nombre,data:'\ufeff'+txt.replace(/\r?\n/g,'\r\n')+'\r\n'})}
  catch(e){if(!(e&&e.code==='declined'))flash(k,'No se pudo descargar ('+(e&&e.code||'error')+').')}
}

/* ---------- Eventos ---------- */
document.addEventListener('input',e=>{
  // \u00abPor decidir\u00bb: en cuanto escribes o pegas la forma espa\u00f1ola, la fila se pone verde (sin repintar: el cursor sigue donde est\u00e1).
  if(e.target.dataset&&e.target.dataset.etqes&&e.target.dataset.pend){const tr=e.target.closest('tr');if(tr){const v=!!e.target.value.trim();tr.classList.toggle('lista',v);if(v)tr.classList.remove('unk','baja');else tr.classList.add('unk')}}
  const k=e.target.dataset&&e.target.dataset.draft;if(!k)return;
  S.drafts[k]=e.target.value;
  if(k==='lq')pintarBusqueda();
  if(k==='rq')pintarRefs();
  if(k==='mkf-q'){S.mkFilt={...(S.mkFilt||{}),q:e.target.value};clearTimeout(S.mkfT);S.mkfT=setTimeout(()=>{S.forceRender=true;render();const i=$('#mkf-q');if(i){i.focus();i.setSelectionRange(i.value.length,i.value.length)}},350)}
  if(k==='r-txt'||k==='r-tipo'){const el=$('#r-det');if(el){const d=detectar(S.drafts['r-txt'],S.drafts['r-tipo']),c=String(S.drafts['r-txt']||'').split('\n').filter(l=>l.trim()).length;el.textContent=d?`Se guardar\u00e1 como ${d==='bitexto'?'bitexto':'texto en '+({es:'espa\u00f1ol',en:'ingl\u00e9s',otro:'otro idioma'}[d])} \u00b7 ${fN(c)} ${d==='bitexto'?'segmentos':'l\u00edneas'}`:''}}
  if(k==='as-pen'||k==='as-tam'){const el=$('#as-res');if(el)el.textContent=planTxt([],parsePend(S.drafts['as-pen']),S.drafts['as-tam']).replace(/^0 segmentos tuyos \u00b7 /,'')}
  if(k.startsWith('n-')&&k!=='n-nom'){const el=$('#n-res');if(el)el.textContent=planTxt(parseModelo(S.drafts['n-mod']),parsePend(S.drafts['n-pen']),tamNuevo())}
});
document.addEventListener('toggle',e=>{const d=e.target;if(d&&d.classList&&d.classList.contains('dd')&&d.open){const m=d.querySelector('.ddm');if(m){m.classList.remove('r');const r=m.getBoundingClientRect();if(r.right>document.documentElement.clientWidth-8)m.classList.add('r')}}},true);
document.addEventListener('toggle',e=>{if(e.target&&e.target.id==='mk')S.mkOpen=e.target.open;if(e.target&&e.target.dataset&&e.target.dataset.grp)(S.etqGrp||(S.etqGrp={}))[e.target.dataset.grp]=e.target.open;if(e.target&&e.target.dataset&&e.target.dataset.pd)S.provOpen=e.target.open?e.target.dataset.pd:null},true);
document.addEventListener('mouseup',()=>{if(!S.mkRev||!S.mkRevM)return;setTimeout(()=>{const sel=window.getSelection(),txt=String(sel||'').replace(/\s+/g,' ').trim();if(!txt||txt.length<2||txt.length>200)return;const n=sel.anchorNode&&(sel.anchorNode.nodeType===1?sel.anchorNode:sel.anchorNode.parentElement);const mt=n&&n.closest('[data-mktxt]');if(!mt)return;S.mkSel=selOriginal(txt,mt.dataset.mktxt);S.drafts['mk-es']=S.mkSel;render();const i=$('#mk-es');if(i)i.select()},0)});
document.addEventListener('paste',e=>{
  const ta=e.target;if(!(ta&&ta.dataset&&ta.dataset.draft==='etq-imp'))return;
  setTimeout(()=>{S.drafts['etq-imp']=ta.value;if(ta.value.trim())etqPend('usar')},0);
});
document.addEventListener('focusout',()=>{setTimeout(()=>{if(S.pending)render()},150)});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.id==='etq-rell'){(S.etq||(S.etq={})).iaRelleno=el.checked;return}
  if(el.dataset&&el.dataset.mkpreset){const v=el.dataset.mkpreset,c=mkCfg(curDoc());await mkSet(v==='custom'?{preset:'custom'}:{preset:v,cats:PRESETS[v].slice(),npSet:true});return}
  if(el.id==='mk-revisar'){await mkSet({revisar:el.value});return}
  /* La forma espa\u00f1ola con su art\u00edculo: \u00ablas Fuerzas de la Costa Norte\u00bb guarda la forma y \u00ablas\u00bb (femenino plural). */
  if(el.dataset&&el.dataset.pend&&S.mkRev){const L=JSON.parse(el.dataset.etqes||el.dataset.mkgram||'null')||(JSON.parse(el.dataset.etqcat||'{}').f)||[];S.etqBorr=S.etqBorr||new Set();for(const f of L)S.etqBorr.add(String(f).toLowerCase())}
  if(el.dataset&&el.dataset.etqes){const c=mkCfg(curDoc()),F=JSON.parse(el.dataset.etqes||'[]').map(f=>f.toLowerCase()),cat=el.dataset.cat,raw=el.value.trim(),viejo=el.defaultValue.trim();
    const art=SIN_ART.includes(cat)?null:/^(el|la|los|las)\s+(.+)$/.exec(raw),v=art?art[2].trim():raw,va=/^(el|la|los|las)\s+/.exec(viejo);
    const data={over:(c.over||[]).filter(x=>!F.includes(x.f)),auto:(c.auto||[]).filter(x=>!F.includes(x.f))};if(v)for(const f of F)data.over.push({f,v});
    let code=null;if(!SIN_ART.includes(cat)&&v){if(art)code=art[1];else if(va)code='0'+(el.dataset.gn||'s')}
    if(code){data.gram=(c.gram||[]).filter(x=>!F.includes(x.f));for(const f of F)data.gram.push({f,v:code});const g={...(S.glosGram||{})};for(const f of F)g[f]=code;S.glosGram=g}
    // A term still "Por decidir" has no old value here: older drafts show its original form.
    mkFixDe(viejo?[{viejo:viejo.replace(/^(el|la|los|las)\s+/,''),nuevo:v}]:JSON.parse(el.dataset.etqes||'[]').map(f=>({viejo:f,nuevo:v})));await mkCambiar(data);if(v)await glosGuardar(F.map(f=>[f,v]));if(code)try{await db.doc('config/glosEtq').set({o:glosO(),e:S.glosEtq||{},g:S.glosGram,fecha:Date.now()})}catch{}
    return}

  if(el.dataset&&el.dataset.mkgram){const c=mkCfg(curDoc()),F=JSON.parse(el.dataset.mkgram||'[]').map(f=>f.toLowerCase()),v=el.value;let gram=(Array.isArray(c.gram)?c.gram:[]).filter(x=>!F.includes(x.f));if(v)for(const f of F)gram.push({f,v});
    const g={...(S.glosGram||{})};for(const f of F){if(v)g[f]=v;else delete g[f]}S.glosGram=g;try{await db.doc('config/glosEtq').set({o:glosO(),e:S.glosEtq||{},g,fecha:Date.now()})}catch{}
    await mkCambiar({gram});return}
  if(el.dataset&&(el.dataset.etqcat||el.dataset.etqorig)){const x=JSON.parse(el.dataset.etqcat||el.dataset.etqorig),c=mkCfg(curDoc()),low=x.f.map(f=>f.toLowerCase());
    let extra=(c.extra||[]).filter(t=>!low.includes(String(t.en).toLowerCase())),skip=String(c.skip||'');
    if(el.dataset.etqcat){extra.push({en:x.o,alt:x.f.filter(f=>f!==x.o),es:x.k?'':x.es,cat:el.value})}
    else{const v=el.value.trim();if(!v||v===x.o)return;if(!x.u){const sk=skip.split('\n').map(z=>z.trim()).filter(Boolean),vl=v.toLowerCase();
        // Si lo alargas (\u00abCoastal Security Apparatus\u00bb \u2192 \u00ab\u2026 Command\u00bb), el nombre corto sigue enmascarado donde va solo;
        // si lo acortas o lo cambias, el corte de antes deja de valer.
        for(const f of x.f)if(!vl.includes(f.toLowerCase())&&!sk.some(z=>z.toLowerCase()===f.toLowerCase()))sk.push(f);skip=sk.join('\n')}
      skip=skip.split('\n').filter(z=>z.trim()&&z.trim().toLowerCase()!==v.toLowerCase()).join('\n');
      const tr=el.closest('tr'),inp=tr&&tr.querySelector('input[data-etqes]'),esFila=inp&&!inp.readOnly?inp.value.trim().replace(/^(el|la|los|las)\s+/,''):'';
      extra.push({en:v,es:esFila||(x.k?'':(x.es===x.o?v:x.es)),cat:x.c});
      if(S.etqOrden&&S.etqOrden.has(x.o.toLowerCase()))S.etqOrden.set(v.toLowerCase(),S.etqOrden.get(x.o.toLowerCase()));
      if(el.dataset.pend){S.etqBorr=S.etqBorr||new Set();S.etqBorr.add(v.toLowerCase())}}
    S.drafts['mk-skip-'+curDoc().id]=skip;S.forceRender=true;await mkCambiar({extra,skip});return}
  if(el.id==='mk-cat'){S.drafts['mk-cat']=el.value;return}
  if(el.id==='modsel'){if(el.value){S.sel=el.value;S.confirm=null}else{S.sel=(S.tandas.find(t=>!t.modelo&&!t.revisada)||S.tandas.filter(t=>!t.modelo).pop()||{}).id||S.sel}render();return}
  if(el.id==='docsel'){S.mkPrev=null;abrirDoc(el.value);return}
  if(el.dataset&&el.dataset.usoref){try{await db.doc('refs/'+el.dataset.usoref).update({uso:el.value})}catch(e){flash('refs','No se pudo guardar el cambio.')}return}
  if(el.id==='n-mask'){S.drafts['n-mask']=el.checked;S.confirm=null;render();return}
  if(el.id==='n-crec'){S.drafts['n-crec']=el.checked;const t=$('#n-tam');if(t)t.disabled=el.checked;const r=$('#n-res');if(r)r.textContent=planTxt(parseModelo(S.drafts['n-mod']),parsePend(S.drafts['n-pen']),tamNuevo());return}
  if(el.id==='dpl-mod'){if(S.dpl)S.dpl.usarModelos=el.checked;return}
  if(el.dataset&&el.dataset.soloav){(S.soloAv||(S.soloAv={}))[el.dataset.soloav]=el.checked;render();return}
  if(el.dataset&&el.dataset.selr){el.checked?S.selR.add(el.dataset.selr):S.selR.delete(el.dataset.selr);render();return}
  if(el.dataset&&el.dataset.mkcat){const c=mkCfg(curDoc()),k=el.dataset.mkcat;const cats=el.checked?[...new Set([...c.cats,k])]:c.cats.filter(x=>x!==k);await mkSet({cats,npSet:true});return}
  if(el.id==='nm-tipo'){S.filtro=el.value;S.selR.clear();render();return}
  if(['aj-esf','aj-ctx','aj-env','aj-notas'].includes(el.id)){S.ajustes={...S.ajustes,[{'aj-esf':'esfuerzo','aj-ctx':'contexto','aj-env':'envio','aj-notas':'notas'}[el.id]]:el.value};try{await db.doc('config/ajustes').set(S.ajustes)}catch{}render();return}
  if(el.id==='llado'){S.drafts.llado=el.value;pintarBusqueda();return}
  const k=el.dataset&&el.dataset.file;if(!k||!el.files[0])return;
  if(k==='dpl'){const f=el.files[0];el.value='';S.flash.dpl='';S.dplErr=false;try{S.dpl=await dplLeer(f)}catch(err){S.dpl=null;S.dplErr=true;S.flash.dpl=err&&err.message||'No he podido leer el archivo.'}render();return}
  const txt=await el.files[0].text();
  if(k==='importar'){el.value='';importar(txt);return}
  if(k==='legacy'){S.legacyMsg='Indexando el archivo\u2026';render();saveLegacyText(txt).catch(()=>{});setTimeout(()=>buildLegacy(txt,'guardado en este navegador'),30);return}
  S.drafts[k]=txt.replace(/^\ufeff/,'');
  if(k==='r-txt'&&!S.drafts['r-nom'])S.drafts['r-nom']=el.files[0].name.replace(/\.[^.]+$/,'');
  if(k==='n-pen'&&!S.drafts['n-nom'])S.drafts['n-nom']=el.files[0].name.replace(/\.[^.]+$/,'');
  render();
});
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-act]');if(!b)return;
  const a=b.dataset.act,id=b.dataset.id,T=id&&S.tandas.find(x=>x.id===id),R=id&&S.reglas.find(x=>x.id===id),F=id&&S.refs.find(x=>x.id===id);
  const upF=async(data)=>{if(!F)return;try{await db.doc('refs/'+F.id).update(data)}catch(err){flash('refs','No se pudo guardar el cambio ('+(err&&err.code||'error')+').')}};
  const up=async(data)=>{if(!R)return;try{await db.doc('reglas/'+R.id).update(data)}catch(err){alertaRegla(err)}};
  switch(a){
    case'view':S.view=b.dataset.v;S.editRule=null;render();window.scrollTo(0,0);break;
    case'sel':S.sel=id;S.confirm=null;render();break;
    case'nuevo':S.creating=true;render();break;
    case'cancelNuevo':S.creating=false;render();break;
    case'crear':b.disabled=true;await crear();break;
    case'daEncargo':b.disabled=true;await daEncargo();break;
    case'crearSinMascara':S.confirm='nomask-ok';await crear();break;
    case'borrarDoc':S.confirm='doc';render();break;
    case'borrarTanda':S.confirm='tanda:'+id;render();break;
    case'siBorrarTanda':{const t=S.tandas.find(x=>x.id===id),q=!!(document.getElementById('del-props')||{}).checked;b.disabled=true;if(t)await borrarTandas(t,b.dataset.v==='todas',q);render();break}
    case'noConf':S.confirm=null;render();break;
    case'siBorrarDoc':{const did=S.docId,ts=S.tandas.slice();S.confirm=null;try{for(const x of ts)await db.doc(`docs/${did}/tandas/${x.id}`).delete();await db.doc('docs/'+did).delete();abrirDoc(S.docs.find(x=>x.id!==did)?.id||null)}catch(err){flash('doc','No se pudo borrar ('+(err&&err.code||'error')+').')}break}
    case'bajarDoc':if(!pendPreguntar(a,null,'',b))sacarTexto(a,null,'',b);break;
    case'pendSi':{const x=S.pendAsk;S.pendAsk=null;if(x)await sacarTexto(x.a,x.id?S.tandas.find(y=>y.id===x.id):null,x.c,b);render();break}
    case'pendNo':S.pendAsk=null;render();break;
    case'pendIr':{await revisarEtiquetas(id||'__doc');const M=S.mkRevM,v=String(b.dataset.v||'').toLowerCase(),e=M&&M.list().find(x=>String(x.orig||'').toLowerCase()===v||(x.forms||[]).some(f=>String(f).toLowerCase()===v));if(e){S.etqVer=e.tag;render();const r=document.querySelector('[data-fila="'+CSS.escape(e.tag)+'"]');if(r){r.classList.add('hl');r.scrollIntoView({block:'center'})}}break}
    case'loteMirar':b.disabled=true;await lotesRevisar(true);break;
    case'loteOlvidar':{let ok=false;try{if(T.lote.job){await sample.cancel(T.lote.job);ok=true}}catch{}try{await db.doc(tp(T)).update({lote:null})}catch{}flash(T.id,ok?'Env\u00edo diferido cancelado. Si el proveedor ya lo hab\u00eda procesado, se cobrar\u00e1 igualmente.':'He dejado de esperarlo, pero no he podido cancelarlo en el proveedor: si se procesa, se cobrar\u00e1.');break}
    case'pretrad':if(T.borrador&&S.confirm!=='pre:'+id){S.confirm='pre:'+id;render();break}S.confirm=null;iniciarPretrad(T,false);break;
    case'faltan':iniciarPretrad(T,true);break;
    case'mkVer':S.mkVer=b.dataset.v;render();break;
    case'mkFix':if(b.dataset.v==='si')await mkFixAplicar();else{S.mkFix=null;render()}break;
    case'revEtq':{if(b.dataset.v==='doc'&&S.mkRev&&S.mkRev.tid==='__doc'){S.mkRev=null;render();break}b.disabled=true;await revisarEtiquetas(b.dataset.v==='doc'?'__doc':b.dataset.id);break}
    case'serie':{const v=b.dataset.v;if(v==='no'){S.serie=null;render();break}if(v==='parar'){S.cola=null;render();break}
      if(v==='ok'){const t0=S.tandas.find(x=>x.id===b.dataset.id);if(!t0)break;const L=siguientesLibres(t0),n=Math.min(L.length+1,+(document.getElementById('serie-n')||{}).value||3);S.serie=null;S.cola={doc:S.docId,ids:L.slice(0,n-1).map(x=>x.id)};render();iniciarPretrad(t0,false);break}
      S.serie=S.serie===b.dataset.id?null:b.dataset.id;render();break}
    case'mkRev':{const r=S.mkRev;S.mkRev=null;S.mkSel='';S.etq={};if(b.dataset.v!=='ok')S.cola=null;if(b.dataset.v==='ok'&&r){const t2=S.tandas.find(x=>x.id===r.tid);await consolidarAuto().catch(()=>{});if(t2)pretraducir(t2,r.solo)}else{if(r&&r.revisar)await consolidarAuto().catch(()=>{});render()}break}
    case'etqPend':await etqPend(b.dataset.v,b);break;
    case'etqAviso':if(b.dataset.v==='deshacer'){b.disabled=true;await etqDeshacer()}else{S.etqAviso=null;S.etqDeshacer=null;render()}break;
    case'posAdd':{const c=mkCfg(curDoc()),en=b.dataset.v;
      // Si es una palabra de un nombre ya enmascarado (\u00abZarnov\u00bb de \u00abGeneral Ivo Zarnov\u00bb), se oculta como forma corta, sin romper el nombre largo.
      const M0=S.mkRevM||S.mkPrevM,parte=M0&&M0.list().some(e=>e.forms.some(f=>f.includes(' ')&&f.split(/\s+/).includes(en)));
      if(parte){const skip=String(c.skip||'').split('\n').filter(x=>x.trim()&&x.trim().toLowerCase()!==en.toLowerCase()).join('\n');await mkCambiar({cortos:[...new Set([...(c.cortos||[]),en])],skip});flash(S.mkRev&&S.mkRev.tid||'doc',`\u00ab${en}\u00bb enmascarado donde aparece suelto. Est\u00e1 en la lista, en \u00e1mbar, para que le des su forma espa\u00f1ola cuando quieras.`);break}const skip=String(c.skip||'').split('\n').filter(x=>x.trim()&&x.trim().toLowerCase()!==en.toLowerCase()).join('\n');await mkCambiar({extra:[...(c.extra||[]).filter(x=>x.en.toLowerCase()!==en.toLowerCase()),{en,es:'',cat:'NP'}],skip});flash(S.mkRev&&S.mkRev.tid||'doc',`\u00ab${en}\u00bb enmascarado como nombre propio. Est\u00e1 en la lista, en \u00e1mbar, para que le des su forma espa\u00f1ola cuando quieras.`);break}
    case'mkAdd':if(b.dataset.v==='no'){S.mkSel='';render();break}{const c=mkCfg(curDoc()),en=S.mkSel,es0=clean(S.drafts['mk-es']),es=es0&&es0!==en?es0:'',cat=S.drafts['mk-cat']||'X';const skip=String(c.skip||'').split('\n').filter(x=>x.trim()&&x.trim().toLowerCase()!==en.toLowerCase()).join('\n');S.mkSel='';delete S.drafts['mk-es'];await mkCambiar({extra:[...(c.extra||[]).filter(x=>x.en.toLowerCase()!==en.toLowerCase()),{en,es,cat}],skip});break}
    case'mkQuitar':{const c=mkCfg(curDoc()),F=JSON.parse(b.dataset.f||'[]'),low=F.map(x=>x.toLowerCase());
      // Eliminar = no enmascararlo m\u00e1s: todas sus formas (tambi\u00e9n las espa\u00f1olas de tus revisiones) pasan a \u00absin enmascarar\u00bb;
      // si lo hab\u00edas a\u00f1adido t\u00fa, sale adem\u00e1s de tu lista de t\u00e9rminos. \u00abVolver a enmascarar\u00bb lo deshace.
      const sk=String(c.skip||'').split('\n').map(x=>x.trim()).filter(Boolean);for(const f of F)if(!sk.some(x=>x.toLowerCase()===f.toLowerCase()))sk.push(f);
      const data={skip:sk.join('\n')};S.drafts['mk-skip-'+curDoc().id]=data.skip;
      if(b.dataset.u){data.terms=String(c.terms||'').split('\n').filter(l=>!low.includes(l.split('=')[0].trim().toLowerCase())).join('\n');S.drafts['mk-terms-'+curDoc().id]=data.terms;data.extra=(c.extra||[]).filter(x=>!low.includes(String(x.en).toLowerCase()))}
      S.tkSel=null;await mkCambiar(data);flash(S.mkRev&&S.mkRev.tid||'doc',`\u00ab${F[0]||''}\u00bb ya no se enmascara. Para deshacerlo: \u00abNo se enmascaran\u00bb \u203a volver a enmascarar.`);break}
    case'mkVolver':{const c=mkCfg(curDoc()),f=b.dataset.f.toLowerCase();const sk=String(c.skip||'').split('\n').filter(x=>x.trim()&&x.trim().toLowerCase()!==f).join('\n');S.drafts['mk-skip-'+curDoc().id]=sk;await mkCambiar({skip:sk});break}
    case'stop':S.run&&S.run.ctl.abort();break;
    case'copiar':case'bajar':if(!pendPreguntar(a,T,b.dataset.c,b))sacarTexto(a,T,b.dataset.c,b);break;
    case'guardarRev':guardarRev(T);break;
    case'destilar':destilar(T);break;
    case'destilarVarias':destilarVarias(sinAprender());break;
    case'silenciar':{const v=b.dataset.v,L=S.ajustes.silencio||[];S.ajustes={...S.ajustes,silencio:v?[...new Set([...L,v])]:[]};try{await db.doc('config/ajustes').set(S.ajustes)}catch{}render();break}
    case'corregirAv':corregirAvisos(T);break;
    case'abrirEntrada':{const c=(T.contradicciones||[])[+b.dataset.v];if(c)abrirEntrada(c);break}
    case'consolidar':consolidar();break;
    case'consol':await consolAplicar(b.dataset.v,+b.dataset.k);break;
    case'experimento':{const v=b.dataset.v;S.ajustes={...S.ajustes,experimento:v==='probar'?{revMax:15000,desde:Date.now()}:null,...(v==='quedar'?{revMax:15000}:v==='volver'?{revMax:24000}:{})};try{await db.doc('config/ajustes').set(S.ajustes)}catch{}render();break}
    case'acNorma':await up({tipo:'norma',estado:'activa',codigo:R.codigo||codigoSig(),fAcept:Date.now()});break;
    case'acPref':await up({tipo:'preferencia',estado:'activa',fAcept:Date.now()});break;
    case'acTerm':await up({estado:'activa',fAcept:Date.now()});break;
    case'rechazar':await up({estado:'rechazada'});break;
    case'reabrir':await up({estado:'propuesta'});break;
    case'vetar':await up(VETO);break;
    case'verDesc':S.view='normas';S.filtro='rechazada';render();break;
    case'vetarTodas':S.confirm='vetarTodas';render();break;
    case'borrarRegla':try{await db.doc('reglas/'+R.id).delete()}catch(err){alertaRegla(err)}break;
    case'editRegla':S.editRule=R.id;Object.assign(S.drafts,{'er-tit':R.titulo||'','er-txt':R.texto||'','er-en':R.en||'','er-es':R.es||'','er-nota':R.nota||''});render();break;
    case'cancelRegla':S.editRule=null;S.avisoRegla=null;render();break;
    case'guardarRegla':{const dd=S.drafts;const data=R.tipo==='termino'?{en:clean(dd['er-en']),es:clean(dd['er-es']),nota:String(dd['er-nota']||'').trim(),titulo:clean(dd['er-en'])}:{titulo:clean(dd['er-tit']),texto:String(dd['er-txt']||'').trim()};S.editRule=null;S.avisoRegla=null;await up(data);render();break}
    case'addRef':b.disabled=true;await agregarRef();break;
    case'aprModelo':aprenderModelo(T);break;
    case'aprRef':aprenderRef(F);break;
    case'usoRef':await upF({uso:F.uso==='estilo'?'consulta':'estilo'});break;
    case'mkTog':if(mkCfg(curDoc()).on){S.confirm='mkoff';render()}else{S.confirm=null;await mkSet({on:true})}break;
    case'mkOffOk':S.confirm=null;await mkSet({on:false});break;
    case'mkSave':{const d=curDoc();await mkSet({terms:String(S.drafts['mk-terms-'+d.id]||''),skip:String(S.drafts['mk-skip-'+d.id]||'')});flash('doc','Listas del enmascaramiento guardadas.');break}
    case'glosVer':S.glosVer=!S.glosVer;render();if(S.glosVer)glosCasos().then(glosCasosTodos).catch(()=>{});break;
    case'glosQuitar':{const e={...S.glosEtq},g={...(S.glosGram||{})};delete e[b.dataset.v];delete g[b.dataset.v];S.glosEtq=e;S.glosGram=g;try{await db.doc('config/glosEtq').set({o:glosO(),e,g,fecha:Date.now()})}catch{}render();break}
    case'fugaMask':b.disabled=true;await fugaMask();break;
    case'fugaEnviar':{const x=S.fugas;S.fugas=null;if(x)x.seguir(true);break}
    case'fugaNo':S.fugas=null;render();break;
    case'verEnviado':if(S.enviado[id]){S.verEnv=id;(S.tabT||(S.tabT={}))[id]=1;render()}else aUmbra({sentLog:true});break;
    case'etqLuego':{const c=mkCfg(curDoc());let F=[];
      if(b.dataset.v==='todas'){const M=S.mkRevM;if(M)for(const e of M.list()){const o=origenEtq(e,c);if(o.pend&&!o.luego&&!valorEs(e))F.push(...e.forms)}}else F=JSON.parse(b.dataset.f||'[]');
      F=F.map(f=>String(f).toLowerCase());if(!F.length)break;
      await mkCambiar({luego:[...new Set([...(c.luego||[]),...F])]});flash(S.mkRev&&S.mkRev.tid||'doc',F.length===1?'Para despu\u00e9s: la pretraducci\u00f3n dejar\u00e1 el original, marcado en \u00e1mbar.':'Para despu\u00e9s: la pretraducci\u00f3n dejar\u00e1 los originales, marcados en \u00e1mbar.');break}
    case'tabT':(S.tabT||(S.tabT={}))[id]=+b.dataset.v;render();break;
    case'adpAbrir':S.adp=S.adp===id?null:id;render();break;
    case'adpGuardar':await adpGuardar(T);break;
    case'adpQuitar':try{await db.doc(tp(T)).update({existente:null})}catch(e){}flash(T.id,'Traducci\u00f3n existente quitada: la tanda se pretraduce desde cero.');break;
    case'tkSel':S.tkSel=b.dataset.v||null;S.mkSel='';render();break;
    case'etqIr':{S.tkSel=null;S.etqVer=b.dataset.v;render();const r=[...document.querySelectorAll('.mkrev .tkb')].find(x=>x.dataset.v===b.dataset.v);if(r){r.closest('tr').scrollIntoView({block:'center',behavior:'smooth'})}break}
    case'etqVer':S.etqVer=S.etqVer===b.dataset.v?null:b.dataset.v;render();break;
    case'etqMarcar':{const v=b.dataset.v;S.etqMarca=S.etqMarca===v?null:v;render();if(S.etqMarca){const box=document.querySelector('.mkrev .mksegs'),seg=box&&box.querySelector('.mkseg.hl');if(box&&seg){box.scrollTop=seg.offsetTop-box.offsetTop-12;const r=box.getBoundingClientRect();if(r.top<0||r.bottom>innerHeight)box.scrollIntoView({block:'center',behavior:'smooth'})}}break}
    case'etqOk':{const F=JSON.parse(b.dataset.f||'[]').map(f=>f.toLowerCase()),c=mkCfg(curDoc());
      const tr=b.closest('tr'),v=tr&&(tr.querySelector('input[data-etqes]')||(tr.previousElementSibling&&tr.previousElementSibling.querySelector('input[data-etqes]')));
      if(v&&!v.value.trim()){(S.etq||(S.etq={})).msg='Escribe primero la forma espa\u00f1ola (o pulsa \u00abNo enmascarar\u00bb).';render();break}
      const baja=(c.auto||[]).filter(x=>F.includes(x.f)&&x.baja);
      if(baja.length){await mkCambiar({over:(c.over||[]).filter(x=>!F.includes(x.f)).concat(baja.map(x=>({f:x.f,v:x.v}))),auto:(c.auto||[]).filter(x=>!baja.includes(x))});await glosGuardar(baja.map(x=>[x.f,x.v]))}
      for(const f of F)S.etqBorr&&S.etqBorr.delete(f);if(S.etqMarca&&S.etqVer)S.etqVer=null;(S.etq||(S.etq={})).msg='';render();break}
    case'mkPrev':{if(S.mkPrev&&S.mkPrev.doc===S.docId){S.mkPrev=null;render();break}b.disabled=true;S.etq={};S.etqOrden=new Map();const M=await getMasker(true);S.mkPrevM=M;S.mkPrev={doc:S.docId,list:M?M.list():[]};S.mkOpen=true;render();break}
    case'datos':S.confirm='datos:'+b.dataset.v;render();break;
    case'siDatos':{const k=b.dataset.v;S.confirm=null;borrarDatos(k);break}
    case'exportar':exportar();break;
    case'borrarGasto':S.confirm='gasto';render();break;
    case'siGasto':S.confirm=null;try{for(const u of S.uso.slice())await db.doc('uso/'+u.id).delete();S.flash.gasto='Registro borrado.'}catch{}render();break;
    case'mkPanel':S.mkOpen=!S.mkOpen;render();break;
    case'ajPanel':S.ajOpen=!S.ajOpen;render();break;
    case'usaTog':e.preventDefault();S.usaOpen=!S.usaOpen;render();break;
    case'addMod':S.addMod=!S.addMod;S.flash.addMod='';if(S.addMod)S.usaOpen=true;render();break;
    case'addModOk':b.disabled=true;await addModelo();break;
    case'ayuda':{const r=b.getBoundingClientRect();S.ayuda=true;aUmbra({help:b.dataset.help,rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}});break}
    case'pickModel':{const m=PRETRAD_MODULES.find(x=>x.id===b.dataset.v);if(!m)break;const r=b.getBoundingClientRect();aUmbra({pickModel:m.id,role:m.role,title:m.label,rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom}});break}
    case'umbraAjustes':aUmbra({go:'settings',sec:'providers'});break;
    case'revisarUmbra':await revisarEnUmbra();break;
    case'grp':S.grpOpen=!S.grpOpen;render();break;
    case'selGrp':S.sel=id;S.grpOpen=false;S.confirm=null;render();break;
    case'addSeg':S.addSeg=!S.addSeg;S.flash.addSeg='';render();break;
    case'addSegOk':b.disabled=true;await anadirSeg();break;
    case'daEnviar':if(!pendPreguntar(a,T,'',b))sacarTexto(a,T,'',b);break;
    case'daTraer':daTraer(T);break;
    case'daAj':{const v=b.dataset.v;if(v==='ping'){S.flash.da='';await daComprobar();break}if(v==='nombres'){b.disabled=true;await daNombres(true);break}if(v==='glos'){b.disabled=true;await daGlosario();break}if(v==='manual'){await daManual();break}
      if(v==='token'){const x=String(S.drafts['da-token-aj']||'').trim().toUpperCase();if(!/^[A-Z0-9]{4}-?[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(x)){S.flash.da='El c\u00f3digo tiene doce letras y n\u00fameros, como ABCD-EFGH-JKLM.';render();break}S.ajustes={...S.ajustes,daToken:x.replace(/^(.{4})-?(.{4})-?(.{4})$/,'$1-$2-$3')};delete S.drafts['da-token-aj'];try{await db.doc('config/ajustes').set(S.ajustes)}catch{}S.flash.da='C\u00f3digo guardado.';await daComprobar()}break}
    case'daNo':S.daAsk=null;render();break;
    case'daToken':{const v=String(S.drafts['da-token']||'').trim().toUpperCase();if(!/^[A-Z0-9]{4}-?[A-Z0-9]{4}-?[A-Z0-9]{4}$/.test(v)){flash(T.id,'El c\u00f3digo tiene doce letras y n\u00fameros, como ABCD-EFGH-JKLM.');break}const tok=v.replace(/^(.{4})-?(.{4})-?(.{4})$/,'$1-$2-$3');S.ajustes={...S.ajustes,daToken:tok};delete S.drafts['da-token'];try{await db.doc('config/ajustes').set(S.ajustes)}catch{}S.daAsk=null;await daEnviar(T);daComprobar();break}
    case'togRef':await upF({activo:F.activo===false});break;
    case'verRef':S.verRef=S.verRef===id?null:id;render();break;
    case'ambRef':await upF({ambito:F.ambito==='global'?S.docId:'global'});break;
    case'borrarRef':S.confirm='ref:'+id;render();break;
    case'siBorrarRef':S.confirm=null;try{await db.doc('refs/'+id).delete();S.refCache.delete(id)}catch(err){flash('refs','No se pudo borrar ('+(err&&err.code||'error')+').')}break;
    case'filtro':S.filtro=b.dataset.v;S.selR.clear();S.flash.normas='';render();break;
    case'selTodo':{const ids=b.dataset.ids.split(',').filter(Boolean);const all=ids.every(x=>S.selR.has(x));for(const x of ids)all?S.selR.delete(x):S.selR.add(x);render();break}
    case'bulk':b.disabled=true;await bulk(b.dataset.v,b.dataset.ids.split(',').filter(Boolean),b.dataset.k);break;
    case'bajarMan':bajar('Manual_de_estilo_y_terminologia.md',manualEfectivo(),'man');break;
    case'copiarMan':copiar(manualEfectivo(),b);break;
    case'editMan':S.editMan=true;S.flash.man='';S.manLugar=null;S.drafts.man=S.manualBase??S.manualFile;render();break;
    case'cancelMan':S.editMan=false;S.flash.man='';S.manLugar=null;render();break;
    case'guardarMan':{const txt=String(S.drafts.man||'');if(bytes(txt)>250000){flash('man','El manual es demasiado largo para guardarlo aqu\u00ed.');break}S.editMan=false;try{await db.doc('config/manual').set({texto:txt,fecha:Date.now()})}catch(err){flash('man','No se pudo guardar ('+(err&&err.code||'error')+').')}break}
    case'dplNo':S.dpl=null;render();break;
    case'dplSi':b.disabled=true;await dplAplicar();break;
    case'restMan':try{await db.doc('config/manual').delete()}catch{}break;
  }
});
function alertaRegla(err){S.flash.doc='No se pudo guardar el cambio ('+(err&&err.code||'error')+').';render()}

/* ---------- Datos ---------- */
function abrirDoc(id){
  if(unT){unT();unT=null}
  S.docId=id;S.tandas=[];S.sel=null;
  if(id){
    try{localStorage.setItem('pt-doc',id)}catch{}
    unT=db.collection(`docs/${id}/tandas`).onSnapshot(s=>{
      S.tandas=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>a.n-b.n);
      if(S.tandas.some(t=>t.lote)&&lotesRevisar.doc!==id){lotesRevisar.doc=id;setTimeout(()=>lotesRevisar(false),500)}
      if(S.pendDoc!==id&&S.tandas.length){S.pendDoc=id;setTimeout(()=>resyncBorradores().then(()=>render()).catch(()=>{}),400)}
      if(!S.sel||!S.tandas.find(t=>t.id===S.sel))S.sel=(S.tandas.find(t=>!t.modelo&&!t.revisada)||S.tandas.filter(t=>!t.modelo).pop()||S.tandas[S.tandas.length-1]||{}).id||null;
      render();
    },e=>{S.flash.doc=dbErr(e);render()});
  }
  render();
}
function suscribir(){
  loteArrancar();setTimeout(()=>lotesRevisar(false),3000);
  let prim=true;
  const timer=setTimeout(()=>{if(!S.loaded){S.dbMsg='Tus datos tardan en llegar: puede que no haya conexi\u00f3n.';render()}},10000);
  db.collection('docs').onSnapshot(s=>{
    clearTimeout(timer);S.loaded=true;
    S.docs=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>(b.creado||0)-(a.creado||0));
    if(prim){prim=false;let k=null;try{k=localStorage.getItem('pt-doc')}catch{}abrirDoc((S.docs.find(d=>d.id===k)||S.docs[0]||{}).id||null);return}
    // Sin documento abierto (la app estaba vac\u00eda y acaban de llegar, por ejemplo al importar una copia): se abre el primero.
    if(S.docId?!S.docs.find(d=>d.id===S.docId):S.docs.length)abrirDoc(S.docs[0]?.id||null);else render();
  },e=>{clearTimeout(timer);S.loaded=true;S.dbMsg=dbErr(e);db=null;render()});
  db.collection('reglas').onSnapshot(s=>{S.reglas=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>(a.fecha||0)-(b.fecha||0));render()},()=>{});
  db.collection('refs').onSnapshot(s=>{S.refs=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>(a.fecha||0)-(b.fecha||0));render()},()=>{});
  db.collection('medidas').onSnapshot(s=>{S.medidas=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>(a.fecha||0)-(b.fecha||0));if(S.view==='calidad')render()},()=>{});
  db.collection('uso').onSnapshot(s=>{S.uso=s.docs.map(x=>({id:x.id,...x.data()})).sort((a,b)=>a.fecha-b.fecha);if(S.view==='gasto')render()},()=>{});
  db.doc('config/ajustes').onSnapshot(s=>{if(s.exists){const a=s.data();S.ajustes={esfuerzo:ESFUERZOS.some(e=>e[0]===a.esfuerzo)?a.esfuerzo:'high',contexto:a.contexto==='full'?'full':'eco',envio:a.envio==='diferido'?'diferido':'inmediato',daToken:typeof a.daToken==='string'?a.daToken:'',notas:NOTAS_TXT[a.notas]?a.notas:'breves',silencio:Array.isArray(a.silencio)?a.silencio.filter(k=>CONTROLES[k]):[],revMax:a.revMax===15000?15000:24000,experimento:a.experimento&&a.experimento.revMax===15000?a.experimento:null};render();if(S.ajustes.daToken&&!S.daInit){S.daInit=true;setTimeout(()=>daComprobar().catch(()=>{}),800)}}},()=>{});
  db.doc('config/nombresDA').onSnapshot(s=>{const d=s.exists?s.data():null;S.nombresDAcfg=d&&Array.isArray(d.L)?d:null;S.nombresDA=S.nombresDAcfg?S.nombresDAcfg.L.filter(x=>!x.c).map(x=>x.t):[];S.nombresDAmap=new Map((S.nombresDAcfg?S.nombresDAcfg.L:[]).filter(x=>!x.c).map(x=>[x.t.toLowerCase(),x]))},()=>{});
  db.doc('config/glosEtq').onSnapshot(s=>{const d=s.exists?s.data():{};S.glosEtq=d.e&&typeof d.e==='object'?d.e:{};S.glosGram=d.g&&typeof d.g==='object'?d.g:{};S.glosOrig=d.o&&typeof d.o==='object'?d.o:{};render()},()=>{});
  db.doc('config/manual').onSnapshot(s=>{const d=s.exists?s.data():null;S.manualBase=d?String(d.texto||''):null;S.manualMeta=d?{origen:d.origen||'',fechaOrigen:d.fechaOrigen||'',archivo:d.archivo||''}:null;render()},()=>{});
}

render();
loadLegacy();
(async()=>{
  db=openDB();
  suscribir();
  await db.ready;
  refreshAI().catch(e=>console.error(e));
  onAIChanged(()=>refreshAI().catch(()=>{}));
  loteArrancar();
})();

/* ---------- In UMBRA: the frame, the hand-off to Revisar and the safety net ---------- */
/* The page runs in a frame of UMBRA (same address): a message asks UMBRA to show a screen or to open a bitext
   as a review project. Opened on its own, it does what it can by itself. */
function aUmbra(msg){
  if(window.parent&&window.parent!==window){window.parent.postMessage(Object.assign({umbra:'pretrad'},msg),location.origin);return true}
  if(msg.go==='settings'){location.href='index.html#ajustes';return true}
  return false;
}
/* \u00abRevisar en UMBRA\u00bb: the whole document as a bitext (your own translated part, and of every other segment your latest
   version: the revised one, else the pretranslation), opened in UMBRA as a review project. Nothing goes to any AI here. */
async function revisarEnUmbra(){
  const d=curDoc();if(!d)return;
  const T=S.tandas.slice().sort((a,b)=>a.ini-b.ini);
  const filas=[];let faltan=0;
  for(const t of T)t.origen.forEach((o,i)=>{const es=(t.revisada&&t.revisada[i])||(t.borrador&&t.borrador[i])||'';if(!o)return;if(!es){faltan++;return}filas.push(o.replace(/[\t\r\n]+/g,' ')+'\t'+es.replace(/[\t\r\n]+/g,' '))});
  if(!filas.length){flash('doc','Todav\u00eda no hay ning\u00fan segmento traducido que revisar.');return}
  const name=fname(d.nombre||'documento')+'.txt';
  if(!aUmbra({open:'bitext',name,text:filas.join('\n')}))flash('doc','Abre Pretraducir dentro de UMBRA para mandar el documento a Revisar.');
  else flash('doc',`Enviado a UMBRA para revisar: ${filas.length} segmentos${faltan?` (${faltan} sin traducir todav\u00eda no van)`:''}.`);
}
/* The "?" of UMBRA's contextual help (ui/help.js): UMBRA shows it over this frame. A click elsewhere here closes it. */
function hb(topic){return`<button class="hb" type="button" data-act="ayuda" data-help="${topic}" title="C\u00f3mo se usa" aria-label="C\u00f3mo se usa">?</button>`}
document.addEventListener('mousedown',e=>{if(S.ayuda&&!(e.target.closest&&e.target.closest('[data-act="ayuda"]'))){S.ayuda=false;aUmbra({help:null})}},true);
document.addEventListener('keydown',e=>{if(e.key==='F1'){e.preventDefault();S.ayuda=true;aUmbra({help:'pretrad'})}else if(e.key==='Escape'&&S.ayuda){S.ayuda=false;aUmbra({help:null})}});
{const h=document.querySelector('header h1');if(h)h.insertAdjacentHTML('beforeend',hb('pretrad'))}
/* The meter of UMBRA's header counts what this frame spends. */
onRecorded(entry=>{try{if(window.parent&&window.parent!==window)window.parent.postMessage({umbra:'pretrad',usage:entry},location.origin)}catch{}});
/* And UMBRA's "Lo enviado a la IA" shows what this frame sent (memory only, as UMBRA's own calls). The safety net of
   Pretraducir is its own check before sending (fugasEnvio: it stops and asks), so this frame sets no gateway net. */
onSent(entry=>{try{if(window.parent&&window.parent!==window){const e={...entry};delete e.id;delete e.at;window.parent.postMessage({umbra:'pretrad',sent:e},location.origin)}}catch{}});

