#!/usr/bin/env node
/**
 * pretrad-ctx.e2e.mjs - Pretraducir: what the AI receives with each batch, and the simpler screen around it.
 *   - the translator's model translation of the document goes WHOLE (not the last 12 segments of the economic context),
 *     in the start of the prompt marked for the provider's cache for an hour;
 *   - the entries of the DeepL Assistant glossaries found in the batch go as "Terminologia" (masked like the rest);
 *   - each batch says what the AI received ("La IA recibio: ...");
 *   - DeepL Assistant 7.28.0 (a fake bridge in the page): the terms in lower case come as terminology and are not masked;
 *     the quotations of the translator's bitexts go with their official translation, pink in the batch, with a warning
 *     (no AI) when the draft does not reproduce one.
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
const OUT = path.join(HERE, 'out', 'pretrad-ctx');
fs.mkdirSync(OUT, { recursive: true });

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

const TOPICS = ['budget', 'review', 'office', 'plan', 'report', 'meeting', 'programme', 'strategy'];
const MODEL = [];
for (let i = 0; i < 60; i++) MODEL.push('Model sentence ' + i + ' on the ' + TOPICS[i % 8] + ' of the season.\tFrase modelo ' + i + ' sobre el tema ' + TOPICS[i % 8] + ' de la temporada.');
const PENDING = [
  'The committee discussed capacity-building in the region.', 'The members agreed on \u201ca new way of working together\u201d.',
  'They asked for \u201ca much shorter annual report\u201d.', 'Nothing else was decided.',
  'The next meeting will be in the autumn.', 'The chair closed the session.'
];

async function main() {
  const srv = await startServer({ port: 0 });
  const mock = await startMockAI(8791);
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    // A fake DeepL Assistant bridge (pretrad-bridge.js answers the same way): link code, names with all, quotations.
    await ctx.addInitScript(() => {
      window.addEventListener('message', (ev) => {
        const d = ev.data; if (ev.source !== window || !d || d.__pretrad !== 'pt/1') return;
        const reply = (m) => window.postMessage(Object.assign({ __da: 'da-pretrad/1', id: d.id, ok: true, version: '7.28.0' }, m), '*');
        (window.__daAsked = window.__daAsked || []).push(d.type + (d.all ? ':all' : ''));
        if (d.type === 'ping') reply({ type: 'pong', name: 'Memoria', total: 1, features: ['send', 'terms', 'names', 'names_all', 'quotes', 'lookup'] });
        else if (d.type === 'names') reply({ type: 'names', names: d.all ? [{ term: 'High Council of Testing', es: 'Alto Consejo de Pruebas', where: 'G' }, { term: 'capacity-building', es: 'creaci\u00f3n de capacidad', where: 'G', common: true }, { term: 'peacebuilding', es: 'consolidaci\u00f3n de la paz', where: 'G', common: true }] : [{ term: 'High Council of Testing', es: 'Alto Consejo de Pruebas', where: 'G' }] });
        else if (d.type === 'lookup') {
          window.__daQueries = d.queries;
          reply({ type: 'lookup', pairs: 9, results: (d.queries || []).filter(q => q === 'a new way of working together').map(q => ({ q, n: 4, hits: [{ name: 'Bitexto inventado', s: 'They spoke of a new way of working together.', t: 'Se aprob\u00f3 el Plan de trabajo anual de prueba.' }, { name: 'Resoluci\u00f3n inventada', s: 'Calls for capacity-building in the region.', t: 'Pide la creaci\u00f3n de capacidad en la regi\u00f3n.' }] })) });
        }
        else if (d.type === 'quotes') {
          const src = 'The committee discussed capacity-building in the region.';
          reply({ type: 'quotes', found: 1, results: (d.originals || []).filter(o => o === src).map(o => ({ source: o, coverage: 70, quotes: [{ name: 'Resoluci\u00f3n inventada', s: 'Calls for capacity-building in the region.', t: 'Pide la creaci\u00f3n de capacidad en la regi\u00f3n.', share: 80, spans: [[24, 55]] }] })) });
        }
      });
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto('http://localhost:' + srv.port + '/app/index.html');
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.click('.modal-foot .btn');
    await page.evaluate(async () => {
      const reg = await import('/app/js/ai/registry.js');
      const a = await reg.saveProvider({ name: 'Claude simulado', adapter: 'anthropic', baseUrl: 'http://localhost:8791/v1', trust: 'external', models: [{ id: 'claude-sim', label: 'Claude simulado' }] });
      await reg.setApiKey(a.id, 'k');
      await reg.setGeneralModel({ provider: a.id, model: 'claude-sim' });
      await reg.setModuleModel('pretrad', 'deep', { provider: a.id, model: 'claude-sim' });
      // The names read from the translator's DeepL Assistant glossaries (Ajustes de IA > DeepL Assistant).
      const { openDB } = await import('/app/js/pretrad/db.js');
      // Two proposals learnt and not accepted yet.
      await openDB().collection('reglas').add({ tipo: 'norma', titulo: 'Norma inventada de prueba', texto: 'Escribe la palabra temporada en cursiva.', estado: 'propuesta', fecha: Date.now() });
      await openDB().collection('reglas').add({ tipo: 'termino', titulo: 'autumn', en: 'autumn', es: 'oto\u00f1o de prueba', texto: '', estado: 'propuesta', fecha: Date.now() });
      await openDB().doc('config/ajustes').set({ daToken: 'TEST-TEST-TEST' });
      await openDB().doc('config/nombresDA').set({ L: [{ t: 'capacity-building', e: 'creaci\u00f3n de capacidad', w: 'Glosario' }, { t: 'peacebuilding', e: 'consolidaci\u00f3n de la paz', w: 'Glosario' }], fecha: Date.now() });
    });
    await page.click('.step[data-view="pretrad"]');
    const f = await (await page.waitForSelector('#pretrad-frame', { timeout: 10000 })).contentFrame();
    await f.waitForSelector('#tabs .tab', { timeout: 20000 });
    await f.click('#tabs .tab[data-tab="doc"]');
    await f.waitForSelector('[data-draft="n-nom"]', { timeout: 10000 });
    await f.fill('[data-draft="n-nom"]', 'Contexto de prueba');
    await f.fill('[data-draft="n-mod"]', MODEL.join('\n'));
    await f.fill('[data-draft="n-pen"]', PENDING.join('\n'));
    await f.fill('#n-tam', '3');
    await f.click('[data-act="crear"]');
    await f.waitForSelector('[data-act="pretrad"]', { timeout: 15000 });
    mock.state.rules = [{ match: 'Segmentos que debes traducir ahora', echoSegments: true }];

    const pretrad = async (id) => {
      mock.state.log = [];
      await f.click('[data-act="pretrad"][data-id="' + id + '"]');
      const go = await f.waitForSelector('[data-act="mkRev"][data-v="ok"]', { timeout: 6000 }).catch(() => null);
      if (go) { await f.waitForTimeout(500); await f.click('[data-act="mkRev"][data-v="ok"]', { timeout: 5000 }).catch(() => {}); }
      await f.waitForFunction(() => !!document.querySelector('td.bor') && /\[ES\]/.test(document.querySelector('main').textContent) && !document.querySelector('[data-act="mkRev"]'), null, { timeout: 20000 });
      await f.waitForTimeout(700);
      return mock.state.log.filter(x => x.kind === 'anthropic').pop() || { prompt: '', body: {} };
    };

    // 1) The model translation goes whole, in the cached start of the prompt (one hour).
    const first = (await f.$$eval('[data-act="pretrad"]', L => L.map(b => b.dataset.id)))[0];
    const call = await pretrad(first);
    const n = new Set(call.prompt.match(/Frase modelo \d+/g) || []).size;
    ok(n === 60, 'The whole model translation goes to the AI in the economic context (' + n + ' of 60)');
    const content = ((call.body && call.body.messages) || [])[0]?.content;
    const cached = Array.isArray(content) ? content.find(c => c.cache_control) : null;
    ok(!!cached && /Frase modelo 59/.test(cached.text) && cached.cache_control.ttl === '1h', 'It is inside the start marked for the cache, for an hour');
    ok(/Mi traducci\u00f3n modelo de este documento/.test(call.prompt), 'Its heading says it is the model translation of the document');

    // 2) The DeepL Assistant glossary entries found in the batch go as terminology; the others do not.
    ok(/Terminolog\u00eda de mis glosarios/.test(call.prompt) && /capacity-building = creaci\u00f3n de capacidad/.test(call.prompt), 'A glossary term found in the batch goes with its Spanish form');
    ok(!/peacebuilding/.test(call.prompt), 'A glossary term not in the batch does not go');
    ok(await f.evaluate(() => (window.__daAsked || []).includes('names:all')), 'With DeepL Assistant 7.28.0 the app asks for every term (names with all)');
    ok(/<<<\d+>>> The committee discussed capacity-building in the region\./.test(call.prompt), 'A term in lower case is terminology: it is not masked as a name');

    // 2b) The quotations of the bitexts (DeepL Assistant): in the prompt with their official translation, pink in the batch.
    ok(/### Citas que reutilizan estos segmentos/.test(call.prompt) && /ES: Pide la creaci\u00f3n de capacidad en la regi\u00f3n\./.test(call.prompt), 'The quotation goes to the AI with its official translation');
    ok(await f.evaluate(() => (window.__daAsked || []).includes('quotes')), 'The app asked DeepL Assistant for the quotations of the batch');
    // 2c) The live lookup (DeepL Assistant 7.29.0): one block with the quotations, without repeating them; a quotation with no source.
    const qs = await f.evaluate(() => window.__daQueries || []);
    ok(qs.includes('a new way of working together') && qs.includes('a much shorter annual report'), 'The names, terms and short quotations of the batch are looked up (' + qs.join(' | ') + ')');
    ok(/### Consulta: segmentos de mis bitextos/.test(call.prompt) && /a new way of working together\u00bb \(en 4 segmentos\)/.test(call.prompt) && /ES: Se aprob\u00f3 el Plan de trabajo anual de prueba\./.test(call.prompt), 'What the lookup found goes to the AI');
    ok((call.prompt.match(/Calls for capacity-building in the region\./g) || []).length === 1, 'A segment already given as a quotation is not repeated');
    ok(/Frases entre comillas sin fuente/.test(call.prompt) && /- a much shorter annual report/.test(call.prompt), 'A quotation found nowhere is pointed out as unconfirmed');
    ok((await f.$eval('mark.cita', n => n.textContent).catch(() => '')) === 'capacity-building in the region', 'The quoted passage is pink in the original');
    ok(/No reproduce la traducci\u00f3n oficial de la cita/.test(await f.textContent('main')), 'A draft that does not reproduce the official translation gets a warning (no AI)');

    // 3) What the AI received, in one line.
    const rx = await f.$eval('.tstat.rx', n => n.textContent).catch(() => '');
    ok(/tu traducci\u00f3n modelo entera \(60 segmentos\)/.test(rx) && /1 t\u00e9rmino de tus glosarios de DeepL Assistant/.test(rx) && /citas de tus bitextos en 1 segmento/.test(rx) && /1 consulta en tus bitextos/.test(rx), 'The batch says what the AI received (' + rx + ')');

    ok(!/temporada en cursiva/.test(call.prompt), 'A proposal not accepted does not go to the AI');

    // The AI line of the header: who translates and who learns (each a menu), masked or not; the rest in Ajustes de IA.
    const sum = await f.textContent('.sumtxt');
    ok(/Pretraduce Claude simulado/.test(sum) && /aprende Claude simulado/.test(sum) && /enmascarado/.test(sum) && !/esfuerzo|contexto|env\u00edo inmediato/.test(sum), 'The AI line is short (' + sum.trim() + ')');
    ok(!!(await f.$('.sumtxt [data-act="pickModel"][data-v="pretradLearn"]')), 'The learning model is chosen from that line');

    // 4) "Lo que usa la IA": one folded line; unfolded, a row per source.
    ok(/traducci\u00f3n modelo entera \(60\)/.test(await f.$eval('.usa summary', n => n.textContent)), 'The folded line says the model translation goes whole');
    ok(/2 propuestas aprendidas a\u00fan no cuentan/.test(await f.$eval('.upend', n => n.textContent).catch(() => '')), 'It warns that two learnt proposals do not count yet');
    await f.click('.usa summary');
    await f.waitForSelector('.ufila[data-u="mod"]', { state: 'visible' });
    ok((await f.$$('.ufila')).length === 8, 'Unfolded: one row per source');
    ok(/los segmentos con sus t\u00e9rminos/.test(await f.$eval('.ufila[data-u="cit"]', n => n.textContent)) && !!(await f.$('.ufila[data-u="cit"] [data-act="daAj"][data-v="ping"]')) && /3 t\u00e9rminos/.test(await f.$eval('.ufila[data-u="da"]', n => n.textContent)), 'The quotations and the terms have their rows');
    await page.screenshot({ path: path.join(OUT, 'uses.png') });

    // 5) Accept them all, each as what it is: the next batch carries them.
    await f.click('.upend [data-v="tal"]');
    await f.waitForFunction(() => !document.querySelector('.upend'), null, { timeout: 8000 });
    ok(true, '"Aceptar todas" accepts them and the warning goes');

    // 6) More model translation, added later: it goes before the batches still to translate, which move down.
    await f.click('[data-act="addMod"]');
    await f.fill('[data-draft="add-mod"]', ['Added sentence one on the season.\tFrase anadida uno.', 'Added sentence two on the season.\tFrase anadida dos.'].join('\n'));
    await f.click('[data-act="addModOk"]');
    await f.waitForFunction(() => /traducci\u00f3n modelo entera \(62\)/.test(document.querySelector('.usa summary').textContent), null, { timeout: 8000 });
    ok(true, 'The model translation now has 62 segments');
    const next = (await f.$$eval('.tchip[data-act="sel"]', L => L.map(b => b.dataset.id))).find(x => x !== first);
    await f.click('.tchip[data-act="sel"][data-id="' + next + '"]');
    await f.waitForTimeout(300);
    ok(/segmentos 66 a 68/.test(await f.$eval('.thead .rng', n => n.textContent)), 'The next batch moved down (' + await f.$eval('.thead .rng', n => n.textContent) + ')');
    const call2 = await pretrad(next);
    ok(/Frase anadida dos/.test(call2.prompt), 'The added model translation goes to the AI');
    ok(/temporada en cursiva/.test(call2.prompt) && /oto\u00f1o de prueba/.test(call2.prompt), 'The accepted rule and term go to the AI');

    // 7) The batch: the v menu opens inside the window; no "Control" line without warnings.
    await f.click('.tbar details.dd > summary');
    const box = await f.$eval('.tbar details.dd[open] .ddm', m => { const r = m.getBoundingClientRect(); return [r.left, r.right, document.documentElement.clientWidth]; });
    ok(box[0] >= 0 && box[1] <= box[2], 'The v menu is not cut by the window (' + box.map(Math.round).join(', ') + ')');
    await f.click('.tbar details.dd > summary');
    ok(!/Control:/.test(await f.textContent('main')), 'No "Control" line when there are no warnings');

    // 8) The Aprender tab before a revision: it says what to do first and leads there.
    await f.click('[data-act="tabT"][data-id="' + next + '"][data-v="3"]');
    ok(/Primero guarda tu revisi\u00f3n/.test(await f.$eval('.futmsg', n => n.textContent).catch(() => '')), 'The Aprender tab says to save the revision first');
    await f.click('.futmsg [data-act="tabT"]');
    await f.waitForSelector('[data-draft="rev-' + next + '"]');
    ok(true, 'Its button opens Tu revision');

    // 9) A revision with a line missing: the error is inside the tab and says where it goes out of step.
    await f.click('[data-act="tabT"][data-id="' + next + '"][data-v="1"]');
    const bor = await f.$$eval('td.bor', L => L.map(n => n.textContent.replace(/\s+/g, ' ').trim()));
    const orig = await f.$$eval('table.bt tbody tr td:nth-child(2)', L => L.map(n => n.textContent.trim()));
    await f.click('[data-act="tabT"][data-id="' + next + '"][data-v="2"]');
    const ini = +(await f.$eval('.thead .rng', n => n.textContent)).match(/segmentos (\d+)/)[1];
    await f.fill('[data-draft="rev-' + next + '"]', [bor[0], bor[2]].join('\n'));
    await f.click('[data-act="guardarRev"][data-id="' + next + '"]');
    const err = await f.$eval('.tbody .msg.err', n => n.textContent).catch(() => '');
    ok(new RegExp('Se descuadra en el segmento ' + (ini + 1)).test(err), 'The error is inside the tab and says where (' + err.slice(0, 140) + ')');
    // A bitext with a line missing is aligned by its original: it names the segment and saves on a second press.
    await f.fill('[data-draft="rev-' + next + '"]', [orig[0] + '\tPrimera revisada.', orig[2] + '\tTercera revisada.'].join('\n'));
    await f.click('[data-act="guardarRev"][data-id="' + next + '"]');
    const err2 = await f.$eval('.tbody .msg.err', n => n.textContent).catch(() => '');
    ok(new RegExp('falta[n]? el segmento ' + (ini + 1)).test(err2), 'A bitext is aligned by the original and names what is missing (' + err2.slice(0, 120) + ')');
    await f.click('[data-act="guardarRev"][data-id="' + next + '"]');
    await f.waitForFunction(() => /Revisi\u00f3n guardada/.test(document.querySelector('main').textContent), null, { timeout: 8000 });
    ok(true, 'Pressed again, it is saved (the missing segment keeps the pretranslation)');

    // 10) A revision that contradicts the manual: "Abrir en el manual" lands on the entry (the owner's request, 2026-12-12).
    const relleno = Array.from({ length: 60 }, (_, i) => 'Linea de relleno numero ' + (i + 1) + ' del manual inventado, sin nada que ver.').join('\n');
    const manual = '# Manual inventado\n\n## 1. Normas\n\n### N1. Una norma cualquiera\n\nNada.\n\n' + relleno + '\n\n### N7. Las cifras de prueba\n\nLas cifras de prueba se escriben siempre con letra.\n\n**Excepciones.** Ninguna.\n\n### N8. Otra norma\n\nNada.\n';
    await f.click('#tabs .tab[data-tab="normas"]'); await f.click('.subtab[data-v="manual"]');
    await f.click('[data-act="editMan"]'); await f.fill('textarea[data-draft="man"]', manual); await f.click('[data-act="guardarMan"]');
    await f.waitForSelector('[data-act="editMan"]');
    const resp = { resumen: '- Nada.', propuestas: [], contradicciones: [
      { entrada: 'escribir siempre las cifras con letra', titulo: 'N7. Las cifras de prueba', id: null, motivo: 'puso cifras, seg. ' + (ini + 2) },
      { entrada: 'la palabra temporada va en cursiva', titulo: 'Norma inventada de prueba', id: null, motivo: 'la dejo en redonda, seg. ' + ini }] };
    mock.state.rules = [{ match: 'mantienes el manual de estilo', response: JSON.stringify(resp) }];
    await f.click('#tabs .tab[data-tab="doc"]');
    await f.click('[data-act="tabT"][data-id="' + next + '"][data-v="3"]');
    await f.click('[data-act="destilar"][data-id="' + next + '"]');
    await f.waitForSelector('[data-act="abrirEntrada"][data-id="' + next + '"]', { timeout: 15000 });
    await f.click('[data-act="abrirEntrada"][data-id="' + next + '"][data-v="0"]');
    await f.waitForSelector('textarea[data-draft="man"]');
    await f.waitForTimeout(200);
    const lug = await f.$eval('textarea[data-draft="man"]', t => ({ sel: t.value.slice(t.selectionStart, t.selectionEnd), top: t.scrollTop, foco: document.activeElement === t }));
    const avisoMan = await f.$eval('main .msg', n => n.textContent).catch(() => '');
    ok(/^### N7\. Las cifras de prueba[\s\S]*con letra[\s\S]*Ninguna\.$/.test(lug.sel) && lug.top > 200 && lug.foco, 'A manual entry the AI paraphrased opens selected whole, scrolled to it (' + JSON.stringify(lug).slice(0, 160) + ')');
    ok(/contradice esta entrada: puso cifras/.test(avisoMan), 'The editor says what the revision did (' + avisoMan.slice(0, 90) + ')');
    await f.click('[data-act="cancelMan"]');
    await f.click('#tabs .tab[data-tab="doc"]');
    await f.click('[data-act="tabT"][data-id="' + next + '"][data-v="3"]');
    await f.click('[data-act="abrirEntrada"][data-id="' + next + '"][data-v="1"]');
    await f.waitForSelector('.card.hot [data-act="guardarRegla"]');
    const reg = await f.$eval('.card.hot', c => ({ txt: (c.querySelector('textarea[data-draft="er-txt"]') || {}).value || '', msg: (c.querySelector('.msg') || {}).textContent || '' }));
    ok(/temporada en cursiva/.test(reg.txt) && /contradice esta entrada: la dejo en redonda/.test(reg.msg), 'A learnt rule opens in Normas, ready to edit (' + JSON.stringify(reg).slice(0, 140) + ')');
    await f.click('[data-act="cancelRegla"]');

    await page.screenshot({ path: path.join(OUT, 'batch.png') });
    const real = errors.filter(e => !/favicon|ERR_|Failed to load resource/.test(e));
    ok(!real.length, 'No page errors (' + real.slice(0, 3).join(' | ') + ')');
  } finally {
    await browser.close();
    await mock.close();
    await srv.close();
  }
  console.log(failures ? 'PRETRAD-CTX: ' + failures + ' FAILED' : 'PRETRAD-CTX: ALL PASSED');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
