// Opens the live page several times and tries the example: node tests/live-check.js https://address [times]
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright-core'), [, , address, times = 5] = process.argv;
const b = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--incognito', '--no-sandbox'] });
let bad = 0;
for (let i = 0; i < times; i++) {
  const p = await (await b.newContext({ viewport: { width: 384, height: 832 } })).newPage(), seen = [], err = [];
  p.on('response', r => { if (/\.(js|css)/.test(r.url()) || r.status() >= 400) seen.push(r.status() + ' ' + r.url().split('/').pop()); });
  p.on('pageerror', e => err.push(e.message)); p.on('console', m => { if (m.type() === 'error') err.push(m.text()); });
  await p.goto(address);
  try { await p.click('#demo', { timeout: 6000 }); await p.locator('.lift').first().waitFor({ timeout: 6000 }); if (/undefined|NaN/.test(await p.innerText('body'))) err.push('undefined on the page'); } catch { err.push('the example did not open'); }
  if (err.length) bad++;
  console.log(err.length ? 'BAD ' : 'ok  ', seen.join(', '), err.join(' | '));
  await p.context().close();
}
await b.close();
console.log(bad ? `live check: ${bad} of ${times} BAD` : 'live check: PASS');
process.exit(bad ? 1 : 0);
