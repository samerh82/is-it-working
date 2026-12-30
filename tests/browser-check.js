// The whole flow in a real browser at phone width, against the made-up Hevy. node tests/browser-check.js [folder for screenshots]
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { devServer } from './dev-server.js';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright-core');
const out = process.argv[2], app = await devServer(0, { unit: 'lbs' });
const exe = ['/opt/pw-browsers/chromium', '/usr/bin/chromium'].find(existsSync);
const browser = await chromium.launch({ executablePath: exe, args: ['--incognito', '--no-sandbox'] });
try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await (await browser.newContext({ viewport: { width: 384, height: 832 }, deviceScaleFactor: 2, colorScheme })).newPage(), bad = [];
    page.on('console', m => m.type() === 'error' && bad.push(m.text())); page.on('pageerror', e => bad.push(e.message)); page.on('dialog', d => d.accept());
    const shot = async n => { assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), n + ' scrolls sideways'); if (out) await page.screenshot({ path: `${out}/${n}-${colorScheme}.png`, fullPage: true }); };
    await page.goto(app.url); await page.locator('#welcome').waitFor(); await shot('1-welcome');
    await page.click('#demo'); await page.locator('.lift').first().waitFor(); await shot('2-list');
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.locator('#why h1').waitFor(); assert.match(await page.locator('.hero').innerText(), /82\.5 kg/); await shot('3-why');
    await page.fill('[name=hi]', '3'); await page.click('text=Save'); assert.match(await page.locator('.error').innerText(), /lowest first/);
    await page.fill('[name=hi]', '10'); await page.fill('[name=step]', '1,25'); await page.click('text=Save'); assert.match(await page.locator('.hero').innerText(), /^80 kg/);
    assert.equal(await page.evaluate(() => localStorage.length), 0, 'the example must not save');
    await page.goBack(); await page.locator('#list h1').waitFor(); await page.click('#menu'); await page.locator('#welcome').waitFor();
    await page.check('[name=consent]'); await page.click('text=Connect Hevy'); await page.locator('.lift').first().waitFor();
    assert.match(await page.locator('.lift', { hasText: 'Bench Press' }).innerText(), /lbs/); await shot('4-connected');
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.click('text=Save'); await page.reload(); await page.locator('#why h1').waitFor();
    assert.ok(await page.evaluate(() => localStorage.getItem('settings').includes('bench')));
    await page.click('#menu'); await page.locator('#welcome').waitFor(); assert.match(await page.locator('#notice').innerText(), /Disconnected/);
    assert.equal(await page.evaluate(() => localStorage.length), 0); await page.reload(); await page.locator('#welcome').waitFor();
    await page.goto(app.url + '/privacy'); await shot('5-privacy');
    assert.deepEqual(bad, []);
  }
  console.log('browser check: PASS');
} finally { await browser.close(); app.close(); }
