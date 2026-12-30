// The whole flow in a real browser at phone width, against the made-up Hevy. node tests/browser-check.js [folder for screenshots]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { equal } from '../web/routine.js';
import { devServer } from './dev-server.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const out = process.argv[2], app = await devServer(0, { unit: 'lbs' });
const exe = ['/opt/pw-browsers/chromium', '/usr/bin/chromium'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, args: ['--incognito', '--no-sandbox'] });
try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await (await browser.newContext({ viewport: { width: 384, height: 832 }, deviceScaleFactor: 2, colorScheme })).newPage(), bad = [];
    page.on('console', m => m.type() === 'error' && bad.push(m.text())); page.on('pageerror', e => bad.push(e.message)); page.on('dialog', d => d.accept());
    const shot = async n => { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ' scrolls sideways'); assert.deepEqual(await page.locator('.side:visible').evaluateAll(a => a.filter(e => e.scrollWidth > e.clientWidth).map(e => e.innerText)), [], n + ': a number does not fit its box'); assert.doesNotMatch(await page.innerText('body'), /undefined|NaN|null|\[object/, n); if (out) await page.screenshot({ path: `${out}/${n}-${colorScheme}.png`, fullPage: true }); };
    await page.goto(app.url); await page.locator('#welcome').waitFor(); await shot('1-welcome');
    await page.click('#demo'); await page.locator('.lift').first().waitFor(); await shot('2-list');
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.locator('#why h1').waitFor(); assert.match(await page.locator('.hero .next').innerText(), /82\.5 kg/); await shot('3-why');
    assert.equal(await page.locator('.chart .dot').count(), 5); await page.locator('.chart g').first().click({ position: { x: 5, y: 60 } }); assert.match(await page.locator('.readout').innerText(), /75 kg × 8, 8, 8/);
    await page.fill('[name=hi]', '3'); await page.click('text=Save'); assert.match(await page.locator('.error').innerText(), /lowest first/);
    await page.fill('[name=hi]', '10'); await page.fill('[name=step]', '1,25'); await page.click('text=Save'); assert.match(await page.locator('.hero .next').innerText(), /80 kg/); await page.click('text=Forget my choice'); assert.match(await page.locator('.hero .next').innerText(), /82\.5/);
    await page.goBack(); await page.locator('#list h1').waitFor(); assert.equal(await page.locator('.lift .idea').count(), 1);
    await page.locator('.lift', { hasText: 'Lateral Raise' }).click(); await page.locator('.offer').waitFor(); assert.match(await page.locator('.offer .range').innerText(), /8–16/); await shot('6-offer'); await page.click('text=Use it');
    assert.equal(await page.locator('.offer').count(), 0); assert.match(await page.locator('#why').innerText(), /8–16 reps, chosen by you/); await page.goBack();
    const undoTrip = async (what, to) => {
      const ohp = page.locator('#list .lift', { hasText: 'Overhead' }), send = page.locator('#list button.big').first();
      assert.match(await ohp.locator('.did').innerText(), /3 sets\s+10, 10, 10 reps/); assert.match(await ohp.locator('.next').innerText(), /3 sets\s+6–10 reps/); assert.match(await send.innerText(), /Send 2 to Hevy/); await ohp.locator('.foot input').uncheck(); assert.match(await send.innerText(), /Send 1 to Hevy/); await shot(what + '-list');
      await send.click(); await page.locator('#send .pick').first().waitFor(); assert.equal(await page.locator('.pick', { hasText: 'Overhead' }).locator('input').isChecked(), false); await shot(what); await page.click('text=Send 1 weight to Hevy'); await page.locator('.message', { hasText: 'Sent.' }).waitFor(); await shot(what + '-sent');
      assert.equal(await page.locator('.pick', { hasText: 'Bench' }).count(), 0);
      await page.locator('#send button.second').click(); await page.locator('.message', { hasText: 'Undone' }).waitFor(); assert.match(await page.locator('.pick', { hasText: 'Bench' }).innerText(), to); await page.click('#send a'); await page.locator('#list h1').waitFor(); await page.locator('#list .lift', { hasText: 'Overhead' }).locator('.foot input').check();
    };
    await undoTrip('7-send', /→/);
    assert.equal(await page.evaluate(() => localStorage.length), 0, 'the example must not save'); await page.locator('#list h1').waitFor(); await page.click('#menu'); await page.locator('#welcome').waitFor();
    await page.check('[name=consent]'); await page.click('text=Connect Hevy'); await page.locator('.lift').first().waitFor();
    assert.match(await page.locator('.lift', { hasText: 'Bench Press' }).innerText(), /lbs/); await shot('4-connected');
    const before = structuredClone(app.hevy.st.routines[0]); await undoTrip('8-real', /176\.5 → 181\.5 lbs/); assert.ok(equal(app.hevy.st.routines[0], before), 'undo must give back the same routine');
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.click('text=Save'); await page.reload(); await page.locator('#why h1').waitFor();
    assert.ok(await page.evaluate(() => localStorage.getItem('settings').includes('bench')));
    await page.click('#menu'); await page.locator('#welcome').waitFor(); assert.match(await page.locator('#notice').innerText(), /Disconnected/);
    assert.equal(await page.evaluate(() => localStorage.length), 0); await page.reload(); await page.locator('#welcome').waitFor();
    await page.goto(app.url + '/privacy'); await shot('5-privacy');
    assert.deepEqual(bad, []);
  }
  console.log('browser check: PASS');
} finally { await browser.close(); app.close(); }
