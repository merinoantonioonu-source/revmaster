#!/usr/bin/env node
/**
 * pretrad-pend.e2e.mjs - Pretraducir: terms still "Por decidir" (no Spanish form yet) in the drafts.
 *   - the draft keeps the answer with its tags (borradorMk) and the text that came out (borradorSync);
 *   - a pending term is marked in amber ("Sin traducir: {ORG1}"), one notice per batch links to its row;
 *   - copying, downloading or sending a draft with pending terms asks first (and can go on);
 *   - writing the Spanish form in the tag table rebuilds every batch not yet revised, without AI, except a
 *     segment edited by hand; a batch from before this change (no borradorMk) gets the text replacement
 *     (mkFix), which now also works for a pending term (its old value in the table was empty);
 *   - a form learnt from a saved revision (etqDeRevision) reaches the other batches the same way, also when
 *     the Spanish form starts in lower case.
 * All the sentences are invented. Uses the mock provider. Exit code 1 on failure.
 */

import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { startServer } from '../tools/serve.mjs';
import { startMockAI } from './mock-ai.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'out', 'pretrad-pend');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

const SEGMENTS = [
  'The Northern Audit Bureau published its findings.', 'Delegates thanked the Northern Audit Bureau for the report.',
  'The Northern Audit Bureau will meet again in March.', 'Its next review covers the coastal provinces.',
  'The Northern Audit Bureau thanked the Eastbrook Council.', 'Its members met the Northern Audit Bureau twice.',
  'The Eastbrook Council approved the plan.', 'Nothing else changed in the coastal provinces.',
  'The Westvale Agency opened an office.', 'Nothing new was said about it.',
  'The Ridgeport Forum met in the spring.', 'It adopted no decision.',
  'The members reviewed the budget in detail.', 'They made two recommendations.'
];

async function main() {
  const srv = await startServer({ port: 0 });
  const mock = await startMockAI(8790);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto('http://localhost:' + srv.port + '/app/index.html');
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.click('.modal-foot .btn');
    await page.evaluate(async () => {
      const reg = await import('/app/js/ai/registry.js');
      const a = await reg.saveProvider({ name: 'Claude simulado', adapter: 'anthropic', baseUrl: 'http://localhost:8790/v1', trust: 'external', models: [{ id: 'claude-sim', label: 'Claude simulado' }] });
      await reg.setApiKey(a.id, 'k');
      await reg.setGeneralModel({ provider: a.id, model: 'claude-sim' });
      await reg.setModuleModel('pretrad', 'deep', { provider: a.id, model: 'claude-sim' });
    });
    await page.click('.step[data-view="pretrad"]');
    let f = await (await page.waitForSelector('#pretrad-frame', { timeout: 10000 })).contentFrame();
    await f.waitForSelector('#tabs .tab', { timeout: 20000 });
    await f.click('#tabs .tab[data-tab="doc"]');
    await f.waitForSelector('[data-draft="n-nom"]', { timeout: 10000 });
    await f.fill('[data-draft="n-nom"]', 'Pendientes de prueba');
    await f.fill('[data-draft="n-pen"]', SEGMENTS.join('\n'));
    await f.fill('#n-tam', '2');
    await f.click('[data-act="crear"]');
    await f.waitForSelector('[data-act="pretrad"]', { timeout: 15000 });
    mock.state.rules = [{ match: 'Segmentos que debes traducir ahora', echoSegments: true }];

    // The app repaints on its own (a document opened, a change saved): click by selector, again if it moved.
    const sel = async (id) => {
      for (let k = 0; k < 4; k++) {
        try {
          if (await f.$('[data-act="sel"][data-id="' + id + '"]')) await f.click('[data-act="sel"][data-id="' + id + '"]', { timeout: 3000 });
          else { if (!(await f.$('[data-act="selGrp"][data-id="' + id + '"]'))) await f.click('[data-act="grp"]', { timeout: 3000 }); await f.click('[data-act="selGrp"][data-id="' + id + '"]', { timeout: 3000 }); }
          break;
        } catch (e) { await f.waitForTimeout(400); }
      }
      await f.waitForTimeout(200);
    };
    const pretrad = async (id) => {
      await sel(id);
      await f.click('[data-act="pretrad"][data-id="' + id + '"]');
      const go = await f.waitForSelector('[data-act="mkRev"][data-v="ok"]', { timeout: 8000 }).catch(() => null);
      if (go) { await f.waitForTimeout(500); await f.click('[data-act="mkRev"][data-v="ok"]', { timeout: 5000 }).catch(() => {}); }
      await f.waitForFunction((i) => !!document.querySelector('td.bor') && /\[ES\]/.test(document.querySelector('main').textContent) && !document.querySelector('[data-act="mkRev"]'), id, { timeout: 20000 });
      await f.waitForTimeout(700);
    };
    // The bar keeps the less frequent actions in menus (details): open them before clicking an item; the steps are tabs.
    const abre = (sel) => f.evaluate((q) => { for (const b of document.querySelectorAll(q)) { const d = b.closest('details'); if (d) d.open = true; } }, sel);
    const paso = async (id, n) => { await f.click('[data-act="tabT"][data-id="' + id + '"][data-v="' + n + '"]'); await f.waitForTimeout(200); };
    const tanda = (id) => f.evaluate(async (tid) => {
      const { openDB } = await import('/app/js/pretrad/db.js');
      const d = localStorage.getItem('pt-doc');
      return (await openDB().doc('docs/' + d + '/tandas/' + tid).get()).data();
    }, id);
    const patch = (id, v) => f.evaluate(async ([tid, val]) => {
      const { openDB } = await import('/app/js/pretrad/db.js');
      const d = localStorage.getItem('pt-doc');
      await openDB().doc('docs/' + d + '/tandas/' + tid).update(val);
    }, [id, v]);

    // 1) A batch pretranslated with a pending term: the tags are kept, the term is marked, a notice links to it.
    await pretrad('t001');
    let t1 = await tanda('t001');
    ok(Array.isArray(t1.borradorMk) && /\{[A-Z]+\d+\}/.test(t1.borradorMk[0]) && t1.borradorSync[0] === t1.borrador[0],
      'The draft keeps the answer with its tags and the text that came out (' + (t1.borradorMk || [''])[0] + ')');
    ok(/Northern Audit Bureau/.test(t1.borrador[0]), 'Without a Spanish form, the original comes back in the draft');
    const mark = await f.$eval('td.bor mark.pend', m => ({ t: m.textContent, title: m.title })).catch(() => null);
    ok(!!mark && mark.t === 'Northern Audit Bureau' && /^Sin traducir: \{[A-Z]+\d+\}$/.test(mark.title), 'The pending term is marked in the draft (' + JSON.stringify(mark) + ')');
    const notice = await f.$eval('.pendmsg', n => n.textContent).catch(() => '');
    ok(/Queda 1 t.rmino sin traducir en esta tanda/.test(notice) && !!(await f.$('.pendmsg [data-act="pendIr"]')) && !!(await f.$('.pendmsg .hb[data-help="pretrad-pend"]')),
      'One notice for the batch, with a link to the row and its "?" (' + notice.slice(0, 80) + ')');
    const sello = await f.$eval('.tstat', n => n.textContent).catch(() => '');
    ok(/Enviada enmascarada . 1 dato oculto/.test(sello) && !!(await f.$('.tstat [data-act="verEnviado"]')), 'The batch says, in one grey line, that it went masked (' + sello.slice(0, 70) + ')');
    ok(!!(await f.$('.tbar [data-act="copiar"][data-c="solo"].pri')) && !!(await f.$('.tbar details.saca [data-act="daEnviar"]')) && !!(await f.$('.tbar details.mas [data-act="borrarTanda"]')) && (await f.$$('.ttab')).length === 3,
      'One bar: Copiar para DeepL first, the other ways out under the arrow, the rest under the dots; the steps as three tabs');
    await page.screenshot({ path: path.join(OUT, '01-pendiente.png') });

    // 2) Copying, downloading and sending ask first; Cancel leaves everything as it was.
    await f.click('[data-act="copiar"][data-id="t001"][data-c="solo"]');
    const ask = await f.$eval('.pendask', n => n.textContent).catch(() => '');
    ok(/Queda 1 t.rmino sin traducir en esta tanda: .copiar igualmente\?/.test(ask) && !!(await f.$('.pendask [data-act="pendSi"]')), 'Copying the translation asks first (' + ask.slice(0, 70) + ')');
    await f.click('[data-act="pendNo"]');
    ok(!(await f.$('.pendask')), 'Cancel closes the question');
    await abre('[data-act="bajar"][data-id="t001"][data-c="bor"]');
    await f.click('[data-act="bajar"][data-id="t001"][data-c="bor"]');
    ok(/exportar igualmente/.test(await f.$eval('.pendask', n => n.textContent).catch(() => '')), 'Downloading the bitext asks "exportar igualmente"');
    await f.click('[data-act="pendNo"]');
    await f.click('[data-act="bajarDoc"]');
    ok(/en el documento: .exportar igualmente/.test(await f.$eval('.pendask', n => n.textContent).catch(() => '')), 'Downloading the whole document asks too');
    await f.click('[data-act="pendNo"]');
    await f.click('[data-act="copiar"][data-id="t001"][data-c="solo"]');
    await f.click('[data-act="pendSi"]');
    await f.waitForFunction(() => !document.querySelector('.pendask'), null, { timeout: 4000 }).catch(() => {});
    ok(!(await f.$('.pendask')), '"Copiar igualmente" goes on');

    // 3) Three more batches; one segment edited by hand; one batch as it was before this change (no tags kept).
    await pretrad('t002'); await pretrad('t003'); await pretrad('t004');
    const t3 = await tanda('t003');
    await patch('t003', { borrador: [t3.borrador[0], 'Its members met the Northern Audit Bureau twice, by hand.'] });
    await patch('t002', { borradorMk: null, borradorEnt: null, borradorSync: null, borradorPend: null });
    // Written behind the app's back: open Pretraducir again so that it reads them.
    await page.reload();
    await page.waitForSelector('.step[data-view="pretrad"]', { timeout: 15000 });
    const m0 = await page.$('.modal .modal-foot .btn'); if (m0) await m0.click();
    await page.click('.step[data-view="pretrad"]');
    f = await (await page.waitForSelector('#pretrad-frame', { timeout: 10000 })).contentFrame();
    await f.waitForSelector('[data-act="pretrad"],td.bor', { timeout: 20000 });
    await f.waitForTimeout(1200);
    mock.state.log = [];

    // 4) The Spanish form written in the tag table: every batch not yet revised follows, without AI.
    await sel('t001');
    await f.click('.pendmsg [data-act="pendIr"]');
    const inp = await f.waitForSelector('input[data-etqes][aria-label*="Northern Audit Bureau"]', { timeout: 8000 });
    ok(!!(await f.$('h3 .hb[data-help="pretrad-tags"]')), 'The tag table has its "?"');
    await inp.fill('la Oficina Norte de Auditoria');
    await inp.dispatchEvent('change');
    await f.waitForTimeout(1500);
    t1 = await tanda('t001');
    const t2 = await tanda('t002'), t3b = await tanda('t003');
    ok(/Oficina Norte de Auditoria/.test(t1.borrador[0]) && /Oficina Norte de Auditoria/.test(t1.borrador[1]) && t1.borrador[0] === t1.borradorSync[0],
      'The drafts of the first batch now carry the Spanish form (' + t1.borrador[0] + ')');
    ok(/Oficina Norte de Auditoria/.test(t3b.borrador[0]) && /Northern Audit Bureau twice, by hand/.test(t3b.borrador[1]),
      'Another batch follows too, but a segment edited by hand is left alone (' + t3b.borrador[1] + ')');
    ok(/Northern Audit Bureau/.test(t2.borrador[0]), 'A batch from before this change is not rebuilt (no tags kept)');
    ok(!mock.state.log.length, 'No call to the AI for any of it (' + mock.state.log.length + ')');
    const fix = await f.$eval('[data-act="mkFix"][data-v="si"]', b => b.closest('.confirm').textContent).catch(() => '');
    ok(/Northern Audit Bureau.{0,3} aparece 1 vez/.test(fix), 'For that older batch, the text replacement is offered even though the term was pending (' + fix.slice(0, 80) + ')');
    await f.click('[data-act="mkFix"][data-v="si"]');
    await f.waitForTimeout(800);
    ok(/Oficina Norte de Auditoria/.test((await tanda('t002')).borrador[0]), '...and it changes the older batch when accepted');
    await f.click('[data-act="mkRev"][data-v="no"]').catch(() => {});
    await f.waitForTimeout(300);
    await sel('t001');
    ok(!(await f.$('td.bor mark.pend')) && !(await f.$('.pendmsg')), 'Nothing is marked as pending any more in that batch');
    await page.screenshot({ path: path.join(OUT, '02-actualizada.png') });

    // 5) A form learnt from a saved revision (lower case, between unchanged words) reaches the other batches.
    await sel('t003');
    const d3 = (await tanda('t003')).borrador;
    ok(/Eastbrook Council/.test(d3[0]) && /Eastbrook Council/.test((await tanda('t004')).borrador[0]), 'The second pending term is in two batches');
    await paso('t003', 2);
    await f.fill('[data-draft="rev-t003"]', d3[0].replace('Eastbrook Council', 'consejo municipal de Eastbrook') + '\n' + d3[1]);
    await f.click('[data-act="guardarRev"][data-id="t003"]');
    await f.waitForTimeout(1500);
    const learnt = await f.textContent('main');
    ok(/Eastbrook Council \u2192 consejo municipal de Eastbrook/.test(learnt), 'The Spanish form is learnt from the revision, also in lower case');
    const t4 = await tanda('t004');
    ok(/consejo municipal de Eastbrook approved/.test(t4.borrador[0]) && t4.borrador[0] === t4.borradorSync[0], 'The batch not yet revised follows at once (' + t4.borrador[0] + ')');

    // 6) Nothing pending: copying does not ask.
    await sel('t004');
    await f.click('[data-act="copiar"][data-id="t004"][data-c="solo"]');
    ok(!(await f.$('.pendask')), 'Without pending terms, copying does not ask');

    // 8) A batch translated without pretranslating: the Spanish of its tags is read from the translation, to confirm.
    await sel('t005');
    await paso('t005', 2);
    ok(!!(await f.$('[data-draft="rev-t005"]')), 'A batch not pretranslated accepts your translation ("Tu traduccion")');
    mock.state.log = [];
    await paso('t005', 2);
    await f.fill('[data-draft="rev-t005"]', 'La Agencia de Westvale abrio una oficina.\nNo se dijo nada nuevo al respecto.');
    await f.click('[data-act="guardarRev"][data-id="t005"]');
    await f.waitForTimeout(1500);
    const prop = await f.textContent('main');
    ok(/En tu traducci.n he encontrado la forma espa.ola de 1 etiqueta/.test(prop) && /Westvale Agency \u2192 la Agencia de Westvale/.test(prop),
      'The Spanish form is read from the translation, without AI, to confirm (' + ((prop.match(/Westvale Agency[^\n]{0,40}/) || [''])[0]) + ')');
    ok(!mock.state.log.length, '...with no call to the AI');
    await f.click('[data-act="revEtq"][data-v="doc"]');
    const row = await f.waitForSelector('input[data-etqes][aria-label*="Westvale Agency"]', { timeout: 8000 }).catch(() => null);
    ok(!!row && /Agencia de Westvale/.test(await row.inputValue()) && /tu traducci/.test(await f.$eval('tr:has(input[aria-label*="Westvale Agency"])', r => r.textContent).catch(() => '')),
      'In the tag table it is waiting for confirmation, from "tu traduccion"');
    await f.click('[data-act="mkRev"][data-v="no"]').catch(() => {});

    // 7) Unmasking from the text: click a tag, "No enmascarar"; it can be masked again.
    await sel('t004');
    await abre('[data-act="revEtq"][data-id="t004"]');
    await f.click('[data-act="revEtq"][data-id="t004"]');
    await f.waitForSelector('.mksegs [data-act="tkSel"]', { timeout: 8000 });
    await f.click('.mksegs [data-act="tkSel"][title*="Eastbrook"]');
    ok(/Eastbrook Council/.test(await f.$eval('.mkselbar', n => n.textContent).catch(() => '')) && !!(await f.$('.mkselbar [data-act="mkQuitar"]')), 'A click on a tag in the text offers "No enmascarar"');
    await f.click('.mkselbar [data-act="mkQuitar"]');
    await f.waitForTimeout(800);
    ok(/Eastbrook Council/.test(await f.$eval('.g-no', n => n.textContent).catch(() => '')) && !(await f.$('.mksegs [data-act="tkSel"][title*="Eastbrook"]')), 'It is no longer masked and shows under "No se enmascaran"');
    await f.click('.g-no [data-act="mkVolver"]');
    await f.waitForTimeout(800);
    ok(!(await f.$('.g-no')) && !!(await f.$('.mksegs [data-act="tkSel"][title*="Eastbrook"]')), '"volver a enmascarar" undoes it');
    await f.click('[data-act="mkRev"][data-v="no"]').catch(() => {});

    // 9) The tag table: a suggestion is in the row, to accept; a pending term can be left for later; the rest is under Mas.
    await sel('t006');
    await abre('[data-act="revEtq"][data-id="t006"]');
    await f.click('[data-act="revEtq"][data-id="t006"]');
    await f.waitForSelector('.g-pend', { timeout: 8000 });
    ok(!!(await f.$('.g-pend [data-act="etqLuego"][data-v="todas"]')) && !(await f.$('.g-pend > .tools [data-v="copiar"]')), 'Por decidir: "Dejar ... para despues"; Copiar para DeepL moved under Mas');
    const rp = await f.$('tr[data-fila]:has(input[aria-label*="Ridgeport Forum"]) [data-act="etqLuego"]');
    ok(!!rp, 'A pending row offers Aceptar, Despues and No enmascarar');
    await rp.click();
    await f.waitForTimeout(800);
    ok(/Ridgeport Forum/.test(await f.$eval('.g-luego', n => n.textContent).catch(() => '')), 'Left for later: it moves to "Para despues"');
    await f.click('[data-act="mkRev"][data-v="no"]').catch(() => {});
    await f.click('[data-act="revEtq"][data-v="doc"]');
    const sug = await f.waitForSelector('tr:has(input[aria-label*="Westvale Agency"]) .sug', { timeout: 8000 }).catch(() => null);
    ok(!!sug && /tu traducci/.test(await sug.textContent()), 'A suggestion says where it comes from, in its row');
    await f.click('tr:has(input[aria-label*="Westvale Agency"]) [data-act="etqOk"]');
    await f.waitForTimeout(800);
    ok(!(await f.$('tr:has(input[aria-label*="Westvale Agency"]) .sug')), 'Accepted: no longer a suggestion');
    await f.click('[data-act="mkRev"][data-v="no"]').catch(() => {});

    // 10) Four tabs; each groups its views; Normas is an inbox with Mas.
    ok(await f.$$eval('#tabs .tab', L => L.map(b => b.textContent.trim()).join('|')) === 'Documento|Normas|Referencias|Ajustes', 'Four tabs: Documento, Normas, Referencias, Ajustes');
    await f.click('#tabs .tab[data-tab="ajustes"]');
    ok(await f.$$eval('.subtab', L => L.map(b => b.textContent.trim()).join('|')) === 'Gasto|Calidad|Datos', 'Ajustes holds Gasto, Calidad and Datos');
    await f.click('#tabs .tab[data-tab="normas"]');
    const nm = await f.textContent('main');
    ok(/Por decidir \(\d+\)/.test(nm) && /Aceptadas \(\d+\)/.test(nm) && !!(await f.$('.subtab[data-v="manual"]')) && !!(await f.$('details.box [data-act="consolidar"]')),
      'Normas: Por decidir and Aceptadas, the Manual beside it, Consolidar under Mas');
    await f.click('#tabs .tab[data-tab="doc"]');

    // 11) Adapting an existing translation to the learnt style: it goes masked beside each segment; the answer is the draft.
    await sel('t007');
    await f.click('[data-act="adpAbrir"][data-id="t007"]');
    await f.fill('[data-draft="adp-t007"]', 'Los miembros revisaron el presupuesto con detalle.\nHicieron dos recomendaciones.');
    await f.click('[data-act="adpGuardar"][data-id="t007"]');
    await f.waitForTimeout(600);
    ok(/Adaptar al estilo/.test(await f.$eval('[data-act="pretrad"][data-id="t007"]', b => b.textContent).catch(() => '')), 'Saved: the batch offers "Adaptar al estilo"');
    mock.state.log = [];
    mock.state.rules = [{ match: 'Segmentos que debes adaptar ahora', echoSegments: true }, { match: 'Segmentos que debes traducir ahora', echoSegments: true }];
    await f.click('[data-act="pretrad"][data-id="t007"]');
    const go2 = await f.waitForSelector('[data-act="mkRev"][data-v="ok"]', { timeout: 6000 }).catch(() => null);
    if (go2) { await f.waitForTimeout(400); await f.click('[data-act="mkRev"][data-v="ok"]').catch(() => {}); }
    // A form learnt in lower case ("consejo municipal de Eastbrook", step 5) is masked in the revised part too: the
    // safety check finds nothing to stop for.
    const fg = await f.waitForSelector('[data-act="fugaEnviar"]', { timeout: 3000 }).catch(() => null);
    ok(!fg, 'A Spanish form learnt in lower case is hidden in the revision too (no name left visible)');
    if (fg) await f.click('[data-act="fugaEnviar"]').catch(() => {});
    await f.waitForFunction(() => /\[ES\] The members reviewed/.test(document.querySelector('main').textContent), null, { timeout: 20000 }).catch(() => {});
    const call = mock.state.log.filter(x => x.kind === 'anthropic').pop() || { prompt: '' };
    ok(/Segmentos que debes adaptar ahora/.test(call.prompt) && /ACTUAL: Los miembros revisaron el presupuesto con detalle\./.test(call.prompt), 'The existing translation goes beside each segment, with the instruction to adapt it');
    ok(!!(await tanda('t007')).borrador, 'The answer becomes the batch\'s draft');

    const real = errors.filter(e => !/favicon|ERR_CONNECTION_REFUSED|Failed to load resource/.test(e));
    ok(!real.length, 'No page errors (' + real.slice(0, 3).join(' | ') + ')');
  } finally {
    await browser.close();
    await mock.close();
    await srv.close();
  }
  console.log(failures ? failures + ' FAILED' : 'PRETRAD-PEND: ALL PASSED');
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
