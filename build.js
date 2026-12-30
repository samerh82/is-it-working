// web/ -> dist/. All page code becomes one file, and code and style get a name made from their content:
// a phone can then never mix an old file with a new one after an update.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';

const at = p => new URL(p, import.meta.url), dist = at('dist/');
export async function make() {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  const { outputFiles: [js] } = await build({ entryPoints: [at('web/app.js').pathname], bundle: true, format: 'esm', target: 'es2022', charset: 'utf8', write: false });
  const css = await readFile(at('web/style.css'));
  const name = (base, data, ext) => `${base}-${createHash('sha256').update(data).digest('hex').slice(0, 10)}.${ext}`;
  const app = name('app', js.contents, 'js'), style = name('style', css, 'css');
  let html = await readFile(at('web/index.html'), 'utf8');
  for (const [from, to] of [['/app.js', '/' + app], ['/style.css', '/' + style]]) {
    if (!html.includes(`"${from}"`)) throw new Error(from + ' is missing in index.html');
    html = html.replace(`"${from}"`, `"${to}"`);
  }
  await writeFile(new URL(app, dist), js.contents);
  await writeFile(new URL(style, dist), css);
  await writeFile(new URL('index.html', dist), html);
  for (const f of ['style.css', 'icon.svg', '_headers']) await cp(at('web/' + f), new URL(f, dist));       // the privacy page uses the plain style name
  return { app, style };
}
if (process.argv[1] === new URL(import.meta.url).pathname) console.log(Object.values(await make()).join(' '));
