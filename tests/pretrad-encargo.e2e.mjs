#!/usr/bin/env node
/**
 * pretrad-encargo.e2e.mjs - Pretraducir > Nuevo documento: "Traer el encargo de DeepL Assistant" (DeepL Assistant 7.38.0).
 *   - the button brings the name and the segments of the encargo open in DeepL Assistant (a fake bridge in the page);
 *   - the plan says the batches are the encargo's blocks, and the document is created with those same cuts;
 *   - with the pending segments changed, the encargo's cuts are no longer used;
 *   - without the box "Leer el encargo abierto" in DeepL Assistant, the button says why.
 * All the sentences are invented. Exit code 1 on failure.
 */

import { createRequire } from 'node:module';
import { startServer } from '../tools/serve.mjs';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

let failures = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures++; };

const SEG = ['The committee met in the spring.', 'It discussed the annual plan.', 'It asked for a shorter report.', 'The chair thanked the members.', 'The next meeting will be in the autumn.'];

async function run(features) {
  const srv = await startServer({ port: 0 });
  const browser = await chromium.launch();
  const errors = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript(([SEG, features]) => {
      window.addEventListener('message', (ev) => {
        const d = ev.data; if (ev.source !== window || !d || d.__pretrad !== 'pt/1') return;
        const reply = (m) => window.postMessage(Object.assign({ __da: 'da-pretrad/1', id: d.id, ok: true, version: '7.38.0' }, m), '*');
        if (d.type === 'ping') reply({ type: 'pong', name: 'Encargo: Informe inventado', total: 0, features });
        else if (d.type === 'encargo') reply({ type: 'encargo', encargo: { id: 'enc-1', name: 'Informe inventado', segments: SEG, cuts: [3, 2], states: ['enviado', 'pendiente'], ficha: [] } });
      });
    }, [SEG, features]);
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    await page.goto('http://localhost:' + srv.port + '/app/index.html');
    await page.waitForSelector('.modal', { timeout: 15000 });
    await page.click('.modal-foot .btn');
    await page.evaluate(async () => { const { openDB } = await import('/app/js/pretrad/db.js'); await openDB().doc('config/ajustes').set({ daToken: 'TEST-TEST-TEST' }); });
    await page.click('.step[data-view="pretrad"]');
    const f = await (await page.waitForSelector('#pretrad-frame', { timeout: 10000 })).contentFrame();
    await f.waitForSelector('#tabs .tab', { timeout: 20000 });
    await f.click('#tabs .tab[data-tab="doc"]');
    await f.waitForSelector('[data-act="daEncargo"]', { timeout: 10000 });
    return { srv, browser, f, errors };
  } catch (e) { await browser.close(); await srv.close?.(); throw e; }
}

async function main() {
  // 1) With the box: the encargo comes, with its cuts.
  let t = await run(['send', 'terms', 'encargo']);
  try {
    const { f } = t;
    await f.waitForTimeout(800);
    await f.click('[data-act="daEncargo"]');
    await f.waitForFunction(() => /Informe inventado/.test(document.querySelector('[data-draft="n-nom"]').value), null, { timeout: 8000 }).catch(() => {});
    ok(await f.$eval('[data-draft="n-nom"]', n => n.value) === 'Informe inventado', 'The name of the encargo fills the name of the document');
    ok(await f.$eval('[data-draft="n-pen"]', n => n.value.split('\n').length) === 5, 'Its sentences are the pending segments, one per line');
    const plan = await f.$eval('#n-res', n => n.textContent);
    ok(/2 tandas: los bloques del encargo de DeepL Assistant/.test(plan), 'The plan uses the blocks of the encargo (' + plan + ')');
    ok(/mismos cortes que en DeepL Assistant/.test(await f.textContent('main')), 'The form says the cuts are those of DeepL Assistant');
    await f.click('[data-act="crear"]');
    await f.waitForSelector('[data-act="pretrad"]', { timeout: 15000 });
    const sizes = await f.evaluate(async () => {
      const { openDB } = await import('/app/js/pretrad/db.js');
      const docs = await openDB().collection('docs').get();
      const id = docs.docs[0].id;
      const ts = await openDB().collection('docs/' + id + '/tandas').get();
      return ts.docs.map(x => x.data()).sort((a, b) => a.n - b.n).map(x => x.origen.length);
    }).catch(e => 'error ' + e.message);
    ok(JSON.stringify(sizes) === '[3,2]', 'The document is created with the same cuts: ' + JSON.stringify(sizes));

    // 2) The pending segments changed: the encargo's cuts are no longer used.
    await f.click('#tabs .tab[data-tab="doc"]').catch(() => {});
    const nuevo = await f.$('[data-act="nuevo"]');
    if (nuevo) await nuevo.click();
    await f.waitForSelector('[data-act="daEncargo"]', { timeout: 10000 });
    await f.click('[data-act="daEncargo"]'); await f.waitForTimeout(500);
    await f.fill('[data-draft="n-pen"]', SEG.slice(0, 4).join('\n'));
    await f.fill('#n-tam', '2');
    await f.waitForTimeout(300);
    const plan2 = await f.$eval('#n-res', n => n.textContent);
    ok(!/bloques del encargo/.test(plan2) && /2 tandas de 2 segmentos/.test(plan2), 'Changed segments: the usual plan (' + plan2 + ')');
    ok(t.errors.length === 0, 'No page errors (' + t.errors.join(' | ') + ')');
  } finally { await t.browser.close(); await t.srv.close?.(); }

  // 3) Without the box: the button says why.
  t = await run(['send', 'terms']);
  try {
    const { f } = t;
    await f.waitForTimeout(800);
    const title = await f.$eval('[data-act="daEncargo"]', b => b.title);
    ok(/Leer el encargo abierto/.test(title), 'Without the box, the button says what to tick (' + title + ')');
    await f.click('[data-act="daEncargo"]');
    await f.waitForTimeout(400);
    ok(/Leer el encargo abierto/.test(await f.textContent('main')) && !(await f.$eval('[data-draft="n-pen"]', n => n.value)), 'Pressed: nothing is brought, and it says why');
  } finally { await t.browser.close(); await t.srv.close?.(); }

  console.log(failures ? '\n' + failures + ' FAIL' : '\nAll passed');
  process.exit(failures ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
