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
    await page.click('#demo'); await page.locator('.lift').first().waitFor(); await shot('2-list'); assert.match(await page.locator('.ask').innerText(), /Yes[\s\S]*stronger[\s\S]*\+1\d%[\s\S]*\+1\.\d kg[\s\S]*Same[\s\S]*Nothing\. Keep going/);
    await page.locator('.ask').click(); await page.locator('#working h1').waitFor(); await page.locator('#working .head', { hasText: 'Your lifts' }).click(); assert.equal(await page.locator('#w-lifts .liftline').count(), 6); await page.locator('#working .head', { hasText: 'weight and waist' }).click(); await page.locator('#working .head', { hasText: 'How it decides' }).click(); await page.locator('#working .head', { hasText: 'Your sets per week' }).click(); assert.match(await page.locator('#w-before').innerText(), /Since then: strength/); assert.equal(await page.locator('.trousers').count(), 0); await shot('2-working');
    await page.fill('[name=waist]', '9'); await page.click('#working form button'); assert.match(await page.locator('#working .error').innerText(), /does not look right/); await page.fill('[name=waist]', '90,5'); await page.click('#working form button');
    assert.match(await page.locator('#working .verdict').innerText(), /Yes, but/); await page.locator('#working td button').click(); assert.match(await page.locator('#working .verdict').innerText(), /^Yes, your workout is working\.$/); await page.click('#working a'); await page.locator('#list h1').waitFor();
    assert.equal(await page.locator('.routine.lifts').count(), 3); assert.equal(await page.locator('.lift:visible').count(), 3);
    const legs = page.locator('.routine.lifts', { hasText: 'Legs' }); assert.match(await legs.locator('.head').innerText(), /1 go lighter/); await legs.locator('.head').click(); assert.equal(await page.locator('.lift:visible').count(), 5); await shot('2-open');
    await legs.locator('.lift', { hasText: 'Squat' }).locator('.open').click(); await page.locator('#why h1').waitFor(); await page.goBack(); await page.locator('#list h1').waitFor(); assert.equal(await legs.locator('.lift:visible').count(), 2, 'an open card stays open'); await legs.locator('.head').click(); assert.equal(await page.locator('.lift:visible').count(), 3);
    const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor), first = await bg(); await page.click('#theme'); assert.notEqual(await bg(), first); await page.goto(app.url + '/privacy'); assert.notEqual(await bg(), first, 'the privacy page follows'); await page.goto(app.url); await page.locator('#welcome').waitFor(); assert.notEqual(await bg(), first, 'the choice is kept'); await page.click('#theme'); assert.equal(await bg(), first);
    await page.click('#demo'); await page.locator('.lift').first().waitFor();
    await page.click('#who'); assert.match(await page.locator('.ask').innerText(), /Holding, your strength is the same\.[\s\S]*back gets only 3 sets a week[\s\S]*Make it 6 sets a week for your back/); await page.locator('.trousers').waitFor(); await shot('2-stuck'); await page.click('.trousers button:has-text("Looser")'); assert.match(await page.locator('.ask').innerText(), /Yes[\s\S]*trousers get looser/); await page.click('.trousers button:has-text("Tighter")'); assert.match(await page.locator('.ask').innerText(), /Not really[\s\S]*Eat a little less/);
    await page.click('#who'); assert.match(await page.locator('.ask .verdict').innerText(), /^Yes, your workout is working\.$/);
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.locator('#why h1').waitFor(); assert.match(await page.locator('.hero .next').innerText(), /82\.5 kg/); await shot('3-why');
    assert.equal(await page.locator('.chart .dot').count(), 8); await page.locator('.chart g').first().click({ position: { x: 5, y: 60 } }); assert.match(await page.locator('.readout').innerText(), /72\.5 kg × 8, 8, 8/);
    assert.equal(await page.locator('#why table').isVisible(), false); await page.locator('#why .head', { hasText: 'The sets it used' }).click(); assert.ok(await page.locator('#why table').isVisible()); await page.locator('#why .head', { hasText: 'Your sets and reps' }).click(); await shot('3-why-open');
    await page.fill('[name=hi]', '3'); await page.click('text=Save'); assert.match(await page.locator('.error').innerText(), /lowest first/);
    await page.fill('[name=hi]', '10'); await page.fill('[name=step]', '1,25'); await page.click('text=Save'); assert.match(await page.locator('.hero .next').innerText(), /80 kg/); await page.click('text=Forget my choice'); assert.match(await page.locator('.hero .next').innerText(), /82\.5/);
    await page.goBack(); await page.locator('#list h1').waitFor(); assert.equal(await page.locator('.lift .idea').count(), 1);
    await page.locator('.lift', { hasText: 'Lateral Raise' }).click(); await page.locator('.offer').waitFor(); assert.match(await page.locator('.offer .title').innerText(), /8–16/); await shot('6-offer'); await page.click('text=Use it');
    assert.equal(await page.locator('#offer').count(), 0); assert.match(await page.locator('#saved').innerText(), /Next workout: 10 kg, 8–16 reps/); assert.match(await page.locator('#fit').innerText(), /8–16 reps, chosen by you/); await page.goBack();
    const undoTrip = async (what, to) => {
      const push = page.locator('.routine.lifts', { hasText: 'Push' }), ohp = page.locator('#list .lift', { hasText: 'Overhead' }), send = push.locator('button.big').first();
      assert.match(await ohp.locator('.did').innerText(), /3 sets\s+10, 10, 10 reps/); assert.match(await ohp.locator('.next').innerText(), /3 sets\s+6–10 reps/); assert.match(await send.innerText(), /Update 2 weights in Hevy/); await ohp.locator('.foot input').uncheck(); assert.match(await send.innerText(), /Update 1 weight in Hevy/); await shot(what + '-list');
      await send.click(); await page.locator('#send .pick').first().waitFor(); assert.equal(await page.locator('.pick', { hasText: 'Overhead' }).locator('input').isChecked(), false); await shot(what); await page.click('text=Send 1 weight to Hevy'); await page.locator('.message', { hasText: 'Sent.' }).waitFor(); await shot(what + '-sent');
      assert.equal(await page.locator('.pick', { hasText: 'Bench' }).count(), 0);
      await page.locator('#send button.second').click(); await page.locator('.message', { hasText: 'Undone' }).waitFor(); assert.match(await page.locator('.pick', { hasText: 'Bench' }).innerText(), to); await page.click('#send a'); await page.locator('#list h1').waitFor(); await page.locator('#list .lift', { hasText: 'Overhead' }).locator('.foot input').check();
    };
    await undoTrip('7-send', /→/);
    const pull = page.locator('.routine.lifts', { hasText: 'Pull' }); await pull.locator('.head').click(); await pull.locator('button.big').click(); await page.check('#warm'); assert.match(await page.locator('#send button[type=submit]').innerText(), /2 weights and 1 warm-up set/); await shot('9-warm'); await page.click('#send button[type=submit]'); await page.locator('.message', { hasText: 'new weights and warm-up sets' }).waitFor(); assert.equal(await page.locator('#warm').count(), 0);
    await page.locator('#send button.second').click(); await page.locator('.message', { hasText: 'as it was before' }).waitFor(); assert.equal(await page.locator('#warm').count(), 1); await page.click('#send a'); await page.locator('#list h1').waitFor(); await pull.locator('.head').click();
    assert.equal(await page.evaluate(() => localStorage.length), 0, 'the example must not save'); await page.locator('#list h1').waitFor(); await page.click('#exit'); await page.locator('#welcome').waitFor();
    app.hevy.st.fail['/v1/body_measurements'] = 403; await page.check('[name=consent]'); await page.click('text=Connect Hevy'); await page.locator('.lift').first().waitFor();
    assert.match(await page.locator('.lift', { hasText: 'Bench Press' }).innerText(), /lbs/); await page.locator('.trousers').waitFor(); await shot('4-connected'); await page.click('.trousers button:has-text("Tighter")'); assert.match(await page.locator('.ask .verdict').innerText(), /Yes, but/); await page.reload(); assert.match(await page.locator('.ask .line').first().innerText(), /trousers got tighter/); await page.click('.trousers button:has-text("The same")'); assert.match(await page.locator('.ask .verdict').innerText(), /^Yes, your workout is working\.$/); await shot('4-trousers');
    const before = structuredClone(app.hevy.st.routines[0]); await undoTrip('8-real', /176\.5 → 182 lbs/); assert.ok(equal(app.hevy.st.routines[0], before), 'undo must give back the same routine');
    await page.locator('.lift', { hasText: 'Bench Press' }).click(); await page.locator('#why .head', { hasText: 'Your sets and reps' }).click(); await page.click('text=Save'); await page.reload(); await page.locator('#why h1').waitFor();
    assert.ok(await page.evaluate(() => localStorage.getItem('settings').includes('bench')));
    // a target far above what you do: the app asks, and one tap settles it
    const pd = app.hevy.st.routines.flatMap(r => r.exercises).find(x => x.title === 'Lat Pulldown (Cable)'), rangesNow = () => app.hevy.st.routines.flatMap(r => r.exercises).find(x => x.title === 'Lat Pulldown (Cable)').sets.filter(x => x.type === 'normal').map(x => x.rep_range.start + '-' + x.rep_range.end).join(), kept = structuredClone(pd.sets); pd.sets.forEach(x => { if (x.type === 'normal') x.rep_range = { start: 15, end: 30 }; });
    await page.goto(app.url); await page.reload(); await page.locator('.routine.lifts', { hasText: 'Pull' }).locator('.head').click(); const lat = page.locator('.lift', { hasText: 'Lat Pulldown' });
    // two equal buttons that never leave: choose and switch. The same in the list, after a reload and on the page of the lift.
    const two = where => ({ a: where.locator('.two button').nth(0), b: where.locator('.two button').nth(1) });
    const state = async t => [await t.a.getAttribute('aria-pressed'), await t.b.getAttribute('aria-pressed')].join();
    const tryTargets = async where => {
      const t = two(where), at = async () => { const [a, b] = [await t.a.boundingBox(), await t.b.boundingBox()]; assert.ok(Math.abs(a.width - b.width) < 1 && Math.abs(a.height - b.height) < 1 && a.y === b.y, 'the buttons must be equal'); return a; };
      await t.b.scrollIntoViewIfNeeded(); assert.equal(await state(t), 'false,false'); assert.match(await t.a.innerText(), /8–12 reps\s+at 115\.7 lbs/); assert.match(await t.b.innerText(), /15–30 reps\s+at 99\.2 lbs/);
      const start = await at(), still = async what => { const p = await at(); for (const k of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(p[k] - start[k]) < 2, what + ' moved the buttons'); };
      await t.a.click(); assert.equal(await state(t), 'true,false'); await still('choosing'); assert.match(await where.locator('.next').first().innerText(), /115\.7[\s\S]*8–12/);
      await t.b.click(); assert.equal(await state(t), 'false,true'); await still('switching'); assert.match(await where.locator('.next').first().innerText(), /99\.2[\s\S]*15–30/);
      await page.evaluate(() => localStorage.removeItem('settings'));
    };
    assert.match(await lat.innerText(), /target is 15–30 reps, but you do 10/); assert.equal(await lat.locator('.foot input').count(), 0); await tryTargets(lat);
    await two(lat).a.click(); await shot('10-target-list'); await page.reload(); await page.locator('.routine.lifts', { hasText: 'Pull' }).locator('.head').click(); assert.equal(await state(two(lat)), 'true,false'); assert.equal(await page.locator('text=Undo').count(), 0);
    // a choice saved by the version before this one
    await page.evaluate(() => localStorage.setItem('settings', JSON.stringify({ pd: { range: [15, 30], kept: true } }))); await page.reload(); await page.locator('.routine.lifts', { hasText: 'Pull' }).locator('.head').click(); assert.equal(await state(two(lat)), 'false,true'); await two(lat).a.click(); assert.equal(await state(two(lat)), 'true,false');
    // the picked target goes to Hevy, and Undo brings the old one back
    const wasPull = structuredClone(app.hevy.st.routines.find(r => r.title === 'Pull')); await two(lat).a.click(); assert.match(await lat.locator('.foot').innerText(), /Update my Hevy routine[\s\S]*15–30 → 8–12 reps/); await shot('11-reps-list'); const pullCard = page.locator('.routine.lifts', { hasText: 'Pull' }); await pullCard.locator('button.big').first().click(); await page.locator('#send .pick').first().waitFor();
    assert.match(await page.locator('.pick', { hasText: 'Lat Pulldown' }).innerText(), /15–30 → 8–12 reps/); await shot('11-reps-send'); await page.click('#send button[type=submit]'); await page.locator('.message', { hasText: 'new reps' }).waitFor(); assert.equal(rangesNow(), '8-12,8-12,8-12'); await shot('11-reps-sent');
    await page.locator('#send button.second').click(); await page.locator('.message', { hasText: 'as it was before' }).waitFor(); assert.equal(rangesNow(), '15-30,15-30,15-30'); assert.ok(equal(app.hevy.st.routines.find(r => r.title === 'Pull'), wasPull), 'undo must give back the same routine'); await page.click('#send a'); await page.locator('#list h1').waitFor();
    await page.evaluate(() => localStorage.removeItem('settings')); await page.reload(); await page.locator('.routine.lifts', { hasText: 'Pull' }).locator('.head').click(); await lat.locator('button').first().click(); await page.locator('#why h1').waitFor(); await tryTargets(page.locator('.answer').last()); await shot('10-target'); app.hevy.st.routines.flatMap(r => r.exercises).find(x => x.title === 'Lat Pulldown (Cable)').sets = kept;
    await page.click('#why a'); await page.locator('#list h1').waitFor(); await page.locator('.lift', { hasText: 'Bench Press' }).locator('button').first().click(); await page.locator('#why h1').waitFor();
    // a page left open: nothing after 10 minutes, loaded again after 31, still on the same lift
    const back = min => page.evaluate(m => { window.old = true; const real = Date.now; Date.now = () => real() + m * 60e3; document.dispatchEvent(new Event('visibilitychange')); Date.now = real; }, min);
    await back(10); await page.waitForTimeout(400); assert.equal(await page.evaluate(() => window.old), true);
    await back(31); await page.waitForFunction(() => !window.old); await page.locator('#why h1').waitFor();
    await page.click('#menu'); await page.locator('#welcome').waitFor(); assert.match(await page.locator('#notice').innerText(), /Disconnected/);
    assert.equal(await page.evaluate(() => localStorage.length), 0); await page.reload(); await page.locator('#welcome').waitFor();
    await page.goto(app.url + '/privacy'); await shot('5-privacy');
    assert.deepEqual(bad, []);
  }
  console.log('browser check: PASS');
} finally { await browser.close(); app.close(); }
