#!/usr/bin/env node
/**
 * pretrad.e2e.mjs - Pretraducir, the screen of UMBRA that pretranslates with the translator's style
 * (app/pretrad.html in a frame, js/pretrad/*):
 *   - the side bar opens it; its "?" shows UMBRA's help over the frame; Ajustes > Modulos has its models;
 *   - its Legacy and its manual are kept in this browser; a new document starts masked, and turning the
 *     masking off is asked first;
 *   - a pretranslation goes through UMBRA's gateway: the document masked (tags, no real names), the
 *     translator's Legacy as it is (the third exception), streamed, with the AI's own search of Legacy
 *     (Anthropic tools); the answer comes back with the real names; the call counts in UMBRA's meter, in
 *     the record of AI use (module Pretraducir) and in "Lo enviado a la IA";
 *   - the names table: only institutional names travel (a person is refused by the gateway);
 *   - "Revisar en UMBRA" opens the document as a review project.
 * All the sentences are invented. Uses the mock provider (Anthropic Messages and OpenAI-compatible).
 * Screenshots go to tests/out/pretrad/. Exit code 1 on failure.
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
const OUT = path.join(HERE, 'out', 'pretrad');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

// Invented texts: a small Legacy, a small manual and three segments to translate.
const LEGACY = [
  'The humanitarian reset is under way.\tEl reseteo humanitario est\u00e1 en marcha.',
  'We welcome the report of the Secretary-General.\tAcogemos con benepl\u00e1cito el informe del Secretario General.',
  'The meeting took place in Geneva.\tLa reuni\u00f3n se celebr\u00f3 en Ginebra.',
  'Life-saving assistance must reach every community.\tLa asistencia vital debe llegar a todas las comunidades.',
  'Donors are urged to step up their support.\tSe insta a los donantes a intensificar su apoyo.',
  'Access must remain open at all times.\tEl acceso debe permanecer abierto en todo momento.'
].join('\n');
const MANUAL = '# Manual de estilo y terminolog\u00eda\n\n## 1. Normas\n\n### N1. Prueba\n\nTraducir *welcome* por \u00abacoger con benepl\u00e1cito\u00bb.\n';
const SEGMENTS = [
  'Mr. Pedro Alvarez of Chile welcomed the humanitarian reset.',
  'The Office for the Coordination of Humanitarian Affairs met in Geneva.',
  'Life-saving assistance must reach every community in Chile.'
];

async function main() {
  fs.writeFileSync(path.join(OUT, 'legacy.txt'), LEGACY);
  fs.writeFileSync(path.join(OUT, 'Manual_de_estilo_y_terminologia.md'), MANUAL);
  const srv = await startServer({ port: 0 });
  const mock = await startMockAI(8790);
  const base = 'http://localhost:' + srv.port;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto(base + '/app/index.html');
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.click('.modal-foot .btn');
    // Two providers: an Anthropic one (searches, streaming) for Pretraducir, an OpenAI-compatible one for the rest.
    await page.evaluate(async () => {
      const reg = await import('/app/js/ai/registry.js');
      const a = await reg.saveProvider({ name: 'Claude simulado', adapter: 'anthropic', baseUrl: 'http://localhost:8790/v1', trust: 'external',
        models: [{ id: 'claude-sim', label: 'Claude simulado' }] });
      await reg.setApiKey(a.id, 'k');
      const o = await reg.saveProvider({ name: 'Simulador', adapter: 'openai-compatible', baseUrl: 'http://localhost:8790/v1', trust: 'external',
        models: [{ id: 'mock-small', label: 'Simulado' }] });
      await reg.setApiKey(o.id, 'k');
      await reg.setGeneralModel({ provider: o.id, model: 'mock-small' });
      await reg.setModuleModel('pretrad', 'deep', { provider: a.id, model: 'claude-sim' });
    });

    // 1) The side bar opens Pretraducir: its own page in a frame, without UMBRA's view bar.
    await page.click('.step[data-view="pretrad"]');
    await page.waitForSelector('#pretrad-frame', { timeout: 10000 });
    const frame = await (await page.$('#pretrad-frame')).contentFrame();
    await frame.waitForSelector('#tabs .tab', { timeout: 20000 });
    const shell = await page.evaluate(() => ({ vbar: getComputedStyle(document.querySelector('#topbar')).display, on: document.querySelector('#view-pretrad').classList.contains('on'),
      step: document.querySelector('.step[data-view="pretrad"]').classList.contains('on') }));
    ok(shell.on && shell.step && shell.vbar === 'none', 'Pretraducir opens from the side bar, in its own frame, without the view bar (' + JSON.stringify(shell) + ')');
    ok(await frame.$eval('header h1', h => h.textContent.trim().startsWith('Pretraducir')), 'Its header says Pretraducir');

    // Its "?" shows UMBRA's help over the frame; a click inside the frame closes it.
    await frame.click('header h1 button.hb');
    const pop = await page.waitForSelector('.help-pop[data-topic="pretrad"]', { timeout: 5000 }).catch(() => null);
    ok(!!pop, 'The "?" of Pretraducir opens UMBRA\'s help (pretrad)');
    await frame.click('main', { position: { x: 5, y: 5 } });
    await page.waitForTimeout(300);
    ok(!(await page.$('.help-pop')), 'A click inside the frame closes the help');

    // 2) Legacy and the manual, loaded once, kept in this browser.
    await frame.click('#tabs .tab[data-tab="refs"]'); await frame.click('.subtab[data-v="legacy"]');
    await frame.setInputFiles('input[data-file="legacy"]', path.join(OUT, 'legacy.txt'));
    await frame.waitForFunction(() => /Legacy: 6 segmentos/.test(document.querySelector('#lgst').textContent), null, { timeout: 10000 });
    ok(true, 'Legacy loaded (6 segments)');
    await frame.click('#tabs .tab[data-tab="normas"]'); await frame.click('.subtab[data-v="manual"]');
    ok(/Todav.a no hay manual/.test(await frame.textContent('main')), 'Without a manual, the Manual tab says so');
    await frame.setInputFiles('input[data-file="dpl"]', path.join(OUT, 'Manual_de_estilo_y_terminologia.md'));
    await frame.waitForSelector('[data-act="dplSi"]', { timeout: 10000 });
    await frame.click('[data-act="dplSi"]');
    await frame.waitForFunction(() => /acoger con benepl/.test(document.querySelector('pre.man') ? document.querySelector('pre.man').textContent : ''), null, { timeout: 10000 });
    ok(true, 'The manual is loaded from a .md');

    // 3) A new document starts masked; without masking it asks first.
    await frame.click('#tabs .tab[data-tab="doc"]');
    await frame.waitForSelector('[data-draft="n-nom"]', { timeout: 10000 });
    ok(await frame.isChecked('#n-mask'), 'A new document starts masked');
    await frame.fill('[data-draft="n-nom"]', 'Prueba de Pretraducir');
    await frame.fill('[data-draft="n-pen"]', SEGMENTS.join('\n'));
    await frame.uncheck('#n-mask');
    await frame.click('[data-act="crear"]');
    await frame.waitForSelector('[data-act="crearSinMascara"]', { timeout: 5000 });
    ok(true, 'Creating it without masking asks first');
    await frame.click('[data-act="noConf"]');
    await frame.check('#n-mask');
    await frame.click('[data-act="crear"]');
    await frame.waitForSelector('[data-act="pretrad"]', { timeout: 15000 });
    ok(/enmascarado/.test(await frame.textContent('.sumtxt')) && /salvo Legacy y referencias/.test(await frame.textContent('.sumtxt')),
      'The document is masked, and the summary says Legacy and references go as they are');

    // The masking is not turned off without asking.
    await frame.click('[data-act="ajPanel"]');
    await frame.click('[data-act="mkTog"]');
    ok(!!(await frame.$('[data-act="mkOffOk"]')), 'Turning the masking off asks first');
    await frame.click('[data-act="noConf"]');
    ok(/enmascarado/.test(await frame.textContent('.sumtxt')), 'Cancelled: still masked');
    // The AI settings: the models are UMBRA's (Pretraducir con: the Anthropic one), the full context with searches.
    ok(/Claude simulado/.test(await frame.textContent('[data-act="pickModel"][data-v="pretrad"]')), 'Pretraducir con: the model chosen in UMBRA for the module');
    await frame.selectOption('#aj-ctx', 'full');
    await frame.click('[data-act="ajPanel"]');
    await page.screenshot({ path: path.join(OUT, '01-documento.png') });

    // 4) Pretranslate the first batch: masked, Legacy open, streamed, with a search of Legacy.
    Object.assign(mock.state, { log: [], def: 'FIN 0' });
    mock.state.rules = [{ match: 'Segmentos que debes traducir ahora', echoSegments: true, tool: { name: 'buscar_legacy', input: { consultas: ['humanitarian reset'] } } }];
    await frame.click('[data-act="pretrad"]');
    const go = await frame.waitForSelector('[data-act="mkRev"][data-v="ok"]', { timeout: 8000 }).catch(() => null);
    if (go) await go.click();
    await frame.waitForFunction(() => /\[ES\]/.test(document.querySelector('main').textContent), null, { timeout: 20000 });
    const calls = mock.state.log.filter(x => x.kind === 'anthropic');
    const first = calls[0] || { prompt: '', body: {} }, second = calls[1] || { prompt: '', body: {} };
    ok(calls.length === 2, 'Two calls to the model: the search of Legacy, then the answer (' + calls.length + ')');
    ok(first.stream === true, 'The answer is streamed');
    ok(Array.isArray(first.body.tools) && first.body.tools.some(t => t.name === 'buscar_legacy'), 'The AI can search Legacy (tools)');
    ok(/\{PER\d+\}/.test(first.prompt) && !/Alvarez|Pedro/.test(first.prompt), 'The document goes masked: tags, no real name of a person');
    ok(/asistencia vital/.test(first.prompt), 'The Legacy match goes as it is (the third exception)');
    ok(/Pasajes de mi Legacy/.test(first.prompt) && /\u00bb ES: La asistencia vital/.test(first.prompt) && /intensificar su apoyo/.test(first.prompt), 'A Legacy segment very like one of the batch goes with the lines around it, as a style model');
    ok(/\[tool_result\][\s\S]*reseteo humanitario/.test(second.prompt), 'The search of Legacy goes back to the model');
    const draft = await frame.textContent('main');
    const line = (draft.match(/\[ES\][^\n]{0,60}/) || [''])[0];
    ok(/^\[ES\] Mr\. Pedro Alvarez of Chile welcomed/.test(line), 'The draft comes back with the real names (' + line + ')');
    await page.screenshot({ path: path.join(OUT, '02-pretraducida.png') });

    // In UMBRA: the meter, the record of AI use and "Lo enviado a la IA".
    const umbra = await page.evaluate(async () => {
      const lg = await import('/app/js/ai/leak-guard.js');
      const us = await import('/app/js/ai/usage.js');
      const rows = await us.readUsageRows();
      const sent = lg.sentLog().filter(e => e.module === 'pretrad');
      return { chip: document.querySelector('#cost-chip').textContent, rows: rows.filter(r => r.module === 'pretrad').length, sent: sent.length,
        open: sent.length ? sent[0].open : null, totals: us.getSessionTotals().calls };
    });
    ok(umbra.rows >= 1 && umbra.totals >= 1 && !/ 0 tokens/.test(umbra.chip), 'The call counts in UMBRA: meter and record of AI use, module Pretraducir (' + JSON.stringify(umbra) + ')');
    ok(umbra.sent >= 1 && Array.isArray(umbra.open) && umbra.open.includes('legacy'), '"Lo enviado a la IA" has the call, marked with Legacy as it is');

    // 4b) Cards learned from a tanda belong to that tanda of that document: a deleted tanda does not leave its cards
    // in a new tanda that reuses the same id (t001), and deleting can also remove the undecided ones.
    const pretranslate = async () => {
      mock.state.rules = [{ match: 'Segmentos que debes traducir ahora', echoSegments: true }];
      await frame.click('[data-act="pretrad"]');
      const g = await frame.waitForSelector('[data-act="mkRev"][data-v="ok"]', { timeout: 8000 }).catch(() => null);
      if (g) await g.click();
      await frame.waitForSelector('.ttab[data-v="1"].done', { timeout: 20000 });   // step 1 done: the draft is there
    };
    const saveRev = async (lines) => {
      await frame.click('[data-act="tabT"][data-v="2"]');
      await frame.fill('[data-draft="rev-t001"]', lines.join('\n'));
      await frame.click('[data-act="guardarRev"]');
      await frame.waitForFunction(() => document.querySelector('.ttab.done'), null, { timeout: 10000 });
      await frame.click('[data-act="tabT"][data-v="3"]');
    };
    const learn = async (title) => {
      await frame.waitForSelector('[data-act="destilar"]', { timeout: 10000 });
      mock.state.rules = [];
      mock.state.def = JSON.stringify({ resumen: 'Resumen inventado.', contradicciones: [],
        propuestas: [{ tipo: 'preferencia', titulo: title, calco: 'Una frase de prueba.', correccion: 'Otra frase de prueba.', segmentos: [1] }] });
      await frame.click('[data-act="destilar"]');
      await frame.waitForFunction(t => document.querySelector('.tanda .cards') && document.querySelector('.tanda .cards').textContent.includes(t), title, { timeout: 15000 });
    };
    const addTanda = async (lines) => {
      await frame.click('[data-act="addSeg"]');
      await frame.fill('[data-draft="as-pen"]', lines.join('\n'));
      await frame.click('[data-act="addSegOk"]');
      await frame.waitForFunction(() => document.querySelector('[data-act="pretrad"]'), null, { timeout: 10000 });
    };
    const delTanda = async (quitar) => {
      await frame.click('details.dd.mas > summary');   // the "..." menu of the tanda
      await frame.click('[data-act="borrarTanda"][data-id="t001"]');
      await frame.waitForSelector('#del-props', { timeout: 5000 });
      if (quitar) await frame.check('#del-props');
      await frame.click('[data-act="siBorrarTanda"]');
      await frame.waitForFunction(() => !document.querySelector('.tanda'), null, { timeout: 10000 });
    };
    await saveRev(SEGMENTS.map((x, i) => '[ES] ' + (i === 0 ? 'Revisado: ' : '') + x));
    await learn('Preferencia inventada uno');
    ok(true, 'A card learned from the tanda shows in its panel');
    await delTanda(false);
    ok(true, 'Deleting a tanda with undecided cards offers to remove them too');
    // A new tanda gets the id t001 again; once revised, its Aprender tab must not show the old card.
    await addTanda(['The Coordinator thanked the delegation of Chile.', 'The meeting took place in Geneva.', 'The text was adopted.']);
    await pretranslate();
    await saveRev(['[ES] Revisado: a', '[ES] b', '[ES] c']);
    await frame.waitForSelector('[data-act="destilar"]', { timeout: 10000 });
    const reuse = await frame.$$eval('.tanda .cards .card', c => c.length);
    ok(reuse === 0, 'A new tanda with the same id does not inherit the cards of the deleted one (' + reuse + ')');
    await frame.click('#tabs .tab[data-tab="normas"]');
    await frame.click('.subtab[data-v="normas"]');
    await frame.waitForFunction(() => /Preferencia inventada uno/.test(document.querySelector('main').textContent), null, { timeout: 5000 });
    ok(true, 'The card stays in Normas: what was learned is not lost with the tanda');
    await frame.click('#tabs .tab[data-tab="doc"]');
    // Second round, on that same tanda: this time the undecided cards go with it.
    await frame.click('[data-act="tabT"][data-v="3"]');
    await learn('Preferencia inventada dos');
    await delTanda(true);
    await frame.click('#tabs .tab[data-tab="normas"]');
    await frame.click('.subtab[data-v="normas"]');
    await frame.waitForFunction(() => /Preferencia inventada uno/.test(document.querySelector('main').textContent), null, { timeout: 5000 });
    const gone = !/Preferencia inventada dos/.test(await frame.textContent('main'));
    ok(gone, 'With "Quitar tambien sus propuestas", the undecided cards of that tanda are removed (the earlier one stays)');
    await frame.click('#tabs .tab[data-tab="doc"]');
    // Back to a document with a pretranslated tanda for the rest of the test.
    await addTanda(SEGMENTS);
    await pretranslate();
    mock.state.def = 'FIN 0';
    mock.state.rules = [];

    // 5) The names table: institutional names go, a person never.
    const names = await frame.evaluate(async () => {
      const { sample } = await import('/app/js/pretrad/ai.js');
      let refused = '';
      try { await sample.names([{ n: 1, cat: 'PER', src: 'Pedro Alvarez' }], { module: 'pretradNames' }); } catch (e) { refused = e.code + ':' + (e.umbraMsg || ''); }
      const r = await sample.names([{ n: 1, cat: 'ORG', src: 'Office for the Coordination of Humanitarian Affairs' }], { module: 'pretradNames', system: 'Devuelve JSON.' });
      return { refused, text: r.text };
    });
    const nameCall = mock.state.log.filter(x => x.kind === 'openai').pop() || { prompt: '' };
    ok(/^unmasked:/.test(names.refused), 'A person is not sent in the names table (' + names.refused.slice(0, 60) + ')');
    ok(/Office for the Coordination/.test(nameCall.prompt) && !/Alvarez/.test(nameCall.prompt), 'An institutional name goes alone, in the names table');

    // 6) Ajustes > Modulos: Pretraducir's own models.
    await page.click('.step[data-view="settings"]');
    await page.click('.settings-nav button[data-sec="modules"]');
    await page.waitForSelector('.modsel select[data-module="pretradLearn"]', { timeout: 10000 });
    const sel = await page.$$eval('.modsel select[data-module^="pretrad"]', s => s.map(x => x.dataset.module));
    ok(sel.length === 3, 'Ajustes > Modulos has a model for each Pretraducir task (' + sel.join(', ') + ')');

    // 7) "Revisar en UMBRA": the document as a review project.
    await page.click('.step[data-view="pretrad"]');
    await frame.click('[data-act="revisarUmbra"]');
    await page.waitForFunction(() => document.querySelector('#view-mask').classList.contains('on'), null, { timeout: 15000 });
    const proj = await page.evaluate(async () => {
      const { state } = await import('/app/js/state.js');
      return state.project ? { name: state.project.name, unmasked: !!state.project.unmasked, src: state.project.srcName, tgt: state.project.tgtName } : null;
    });
    ok(!!proj && /Prueba/.test(proj.name) && /\(original\)\.docx$/.test(proj.src) && !proj.unmasked, '"Revisar en UMBRA" opens the document as a masked review project (' + JSON.stringify(proj) + ')');
    await page.screenshot({ path: path.join(OUT, '03-revisar.png') });

    // 8) pretrad.html on its own goes to UMBRA.
    const p2 = await ctx.newPage();
    await p2.goto(base + '/app/pretrad.html');
    await p2.waitForSelector('#pretrad-frame', { timeout: 15000 });
    ok(/index\.html/.test(p2.url()), 'pretrad.html on its own opens UMBRA at Pretraducir (' + p2.url() + ')');
    // 9) And what was loaded stays in this browser: the document, Legacy and the manual.
    const f2 = await (await p2.$('#pretrad-frame')).contentFrame();
    await f2.waitForFunction(() => /Legacy: 6 segmentos/.test(document.querySelector('#lgst').textContent), null, { timeout: 15000 }).catch(() => {});
    const kept = await f2.evaluate(() => ({ lg: document.querySelector('#lgst').textContent, doc: (document.querySelector('#docsel') || {}).textContent || '' }));
    ok(/Legacy: 6 segmentos/.test(kept.lg) && /Prueba de Pretraducir/.test(kept.doc), 'Another visit finds the document and Legacy (' + JSON.stringify(kept) + ')');
    await f2.click('#tabs .tab[data-tab="normas"]'); await f2.click('.subtab[data-v="manual"]');
    ok(/acoger con benepl/.test(await f2.textContent('main')), '...and the manual');
    await p2.close();

    const real = errors.filter(e => !/favicon|ERR_CONNECTION_REFUSED|Failed to load resource/.test(e));
    ok(!real.length, 'No page errors (' + real.slice(0, 3).join(' | ') + ')');
  } finally {
    await browser.close();
    await mock.close();
    await srv.close();
  }
  console.log(failures ? failures + ' FAILED' : 'ALL PASSED');
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
