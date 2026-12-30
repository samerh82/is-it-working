// web/ -> dist/. Code and style go inside the page itself: one file that is either old or new.
// Separate files can be mixed, or be missing for some seconds, right after an update.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const at = p => new URL(p, import.meta.url), dist = at('dist/');
const swap = (text, from, to) => { if (text.split(from).length !== 2) throw new Error(`expected once: ${from}`); return text.replace(from, () => to); };
const allow = text => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;      // the browser runs exactly this text and nothing else

export async function make() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  const { outputFiles: [out] } = await build({ entryPoints: [at('web/app.js').pathname], bundle: true, format: 'esm', target: 'es2022', charset: 'utf8', write: false });
  const js = out.text, css = await readFile(at('web/style.css'), 'utf8');
  if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('a closing tag inside the code would end it early');
  let html = await readFile(at('web/index.html'), 'utf8'), headers = await readFile(at('web/_headers'), 'utf8');
  html = swap(html, '<script type="module" src="/app.js"></script>', `<script type="module">${js}</script>`);
  html = swap(html, '<link rel="stylesheet" href="/style.css">', `<style>${css}</style>`);
  headers = swap(headers, "script-src 'self'; style-src 'self'", `script-src ${allow(js)}; style-src ${allow(css)}`);
  await writeFile(new URL('index.html', dist), html);
  await writeFile(new URL('_headers', dist), headers);
  for (const f of ['style.css', 'icon.svg']) await cp(at('web/' + f), new URL(f, dist));       // for the privacy page
  return { html, headers };
}
if (process.argv[1] === new URL(import.meta.url).pathname) console.log('page', Math.round((await make()).html.length / 1024) + ' KB');
