import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { make } from '../build.js';

test('one code file with a versioned name, nothing left to mix', async () => {
  const { app, style } = await make(), dist = new URL('../dist/', import.meta.url), html = await readFile(new URL('index.html', dist), 'utf8'), js = await readFile(new URL(app, dist), 'utf8');
  assert.match(app, /^app-[0-9a-f]{10}\.js$/); assert.ok(html.includes(`"/${app}"`) && html.includes(`"/${style}"`)); assert.ok(!html.includes('"/app.js"'));
  assert.doesNotMatch(js, /^\s*import\s/m); assert.deepEqual((await readdir(dist)).sort(), ['_headers', app, 'icon.svg', 'index.html', style, 'style.css'].sort());
  assert.deepEqual(await make(), { app, style });
});
