import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { make } from '../build.js';

test('the page is one file; only its own code may run', async () => {
  const { html, headers } = await make();
  assert.doesNotMatch(html, /<script[^>]+src=|rel="stylesheet"/); assert.match(html, /See an example first/); assert.doesNotMatch(html, /^\s*import\s.*from/m);
  assert.match(headers, /script-src 'sha256-[^']{44}'; style-src 'sha256-[^']{44}'/); assert.doesNotMatch(headers, /unsafe/);
  assert.deepEqual((await readdir(new URL('../dist/', import.meta.url))).sort(), ['_headers', 'icon.svg', 'index.html', 'style.css']);
});
