/**
 * Draws the diagrams the docs show as pictures, in headless Chrome. Only those whose Source has changed are drawn,
 * or all of them after an upgrade of mariner-js.
 * Set CHROME to its path if it isn't in the Playwright cache. The icons are loaded from cdn.simpleicons.org.
 */
import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { pictureHash } from './importer.mjs';

const docs = join(import.meta.dirname, '..');
const images = join(docs, 'public/images');
const list = join(images, 'pictures.json');
const known = existsSync(list) ? JSON.parse(readFileSync(list, 'utf8')) : {};
const pages = globSync('**/*.md', { cwd: docs, exclude: (name) => name === 'node_modules' });
const wanted = new Set(
  pages.flatMap((page) => [...readFileSync(join(docs, page), 'utf8').matchAll(/\/images\/([\w-]+)\.png/g)].map((m) => m[1])));
const jobs = [...wanted].sort().map((name) => {
  const source = readFileSync(join(docs, 'examples/out', `${name}.mariner`), 'utf8');
  return { name, source, hash: pictureHash(source) };
});
const stale = jobs.filter(({ name, hash }) => known[name] !== hash || !existsSync(join(images, `${name}.png`)));
if (!stale.length) {
  console.log('Every picture is up to date.');
  process.exit(0);
}

const chrome =
  process.env.CHROME ??
  globSync('**/chrome-headless-shell', { cwd: join(homedir(), 'Library/Caches/ms-playwright') })
    .sort().map((path) => join(homedir(), 'Library/Caches/ms-playwright', path)).at(-1);
if (!chrome) throw new Error('Set CHROME to the path of Chrome.');
const { outputFiles } = await build({
  entryPoints: [join(import.meta.dirname, 'picture-page.js')], bundle: true, write: false, format: 'esm', logLevel: 'error',
});
const font = 'departure-mono-latin-400-normal.woff2';
const files = {
  '/': ['text/html', '<!doctype html><meta charset="utf-8"><body><script type="module" src="/page.js"></script>'],
  '/page.js': ['text/javascript', outputFiles[0].contents],
  // Mariner looks for its font here, and its package doesn't have it.
  [`/fonts/${font}`]: ['font/woff2', readFileSync(join(docs, 'node_modules/@fontsource/departure-mono/files', font))],
};
const server = createServer((request, response) => {
  const [type, body] = files[request.url] ?? [];
  response.writeHead(type ? 200 : 404, type && { 'content-type': type }).end(body);
}).listen(0, '127.0.0.1');
await new Promise((done) => server.once('listening', done));

const profile = mkdtempSync(join(tmpdir(), 'mariner-pictures-'));
const browser = spawn(chrome, ['--headless', '--remote-debugging-port=0', '--use-angle=default',
  '--enable-unsafe-swiftshader', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
try {
  const portFile = join(profile, 'DevToolsActivePort');
  for (let tries = 0; tries < 100 && !existsSync(portFile); tries++) await sleep(100);
  const port = readFileSync(portFile, 'utf8').split('\n')[0];
  const draw = async ({ name, source, hash }) => {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?http://127.0.0.1:${server.address().port}/`, { method: 'PUT' })).json();
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((done) => (socket.onopen = done));
    let last = 0;
    const waiting = new Map();
    socket.onmessage = ({ data }) => { const said = JSON.parse(data); waiting.get(said.id)?.(said); };
    const send = (method, params) => new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 760, deviceScaleFactor: 1, mobile: false });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result;
    for (let tries = 0; tries < 100 && (await evaluate('typeof draw')).result.value !== 'function'; tries++) await sleep(100);
    const { result, exceptionDetails } = await evaluate(`draw(${JSON.stringify(source)}, 1280, 760)`);
    socket.close();
    await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`);
    if (exceptionDetails) throw new Error(`${name}: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
    writeFileSync(join(images, `${name}.png`), Buffer.from(result.value, 'base64'));
    known[name] = hash;
    console.log(`Drew ${name}`);
  };
  // Four at a time.
  const queue = [...stale];
  await Promise.all(Array.from({ length: 4 }, async () => { while (queue.length) await draw(queue.shift()); }));
  const kept = Object.fromEntries(jobs.map(({ name }) => [name, known[name]]));
  writeFileSync(list, `${JSON.stringify(kept, null, 2)}\n`);
} finally {
  // Chrome's helper processes outlive the main one and keep writing to the profile, so stop the whole group.
  const gone = new Promise((done) => browser.once('exit', done));
  try { process.kill(-browser.pid, 'SIGKILL'); } catch {} // Already gone.
  await Promise.race([gone, sleep(5000)]);
  server.close();
  // A temp profile still busy here must not fail the job: the drawings are already written.
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch (error) {
    console.warn(`Could not remove ${profile}: ${error.message}`);
  }
}
