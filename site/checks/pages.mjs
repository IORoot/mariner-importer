/** Checks the built site against the importer: links, options, commands, exports, messages and pictures. */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { docs, exported, importer, options, pictureHash, source } from './importer.mjs';

const problems = [];
const need = (isRight, problem) => isRight || problems.push(problem);
const read = (path) => readFileSync(join(docs, path), 'utf8');

// Links to headings that aren't there. VitePress itself finds links to missing pages.
const base = '/mariner-importer/';
const dist = join(docs, '.vitepress/dist');
const built = new Map(globSync('**/*.html', { cwd: dist }).map((file) =>
  [file.replace(/(index)?\.html$/, ''), readFileSync(join(dist, file), 'utf8')]));
need(built.size > 10, 'The site has to be built first.');
for (const [page, html] of built)
  for (const [, href] of html.matchAll(/href="([^"]*#[^"]+)"/g)) {
    if (!href.startsWith(base) && !href.startsWith('#')) continue;
    const [path, id] = href.split('#');
    need(built.get(path ? path.slice(base.length) : page)?.includes(`id="${decodeURIComponent(id)}"`), `${page || 'index'}: ${href} has no heading`);
  }

const pages = new Map(globSync('**/*.md', { cwd: docs, exclude: (name) => ['node_modules', 'examples'].includes(name) })
  .filter((path) => path !== 'README.md').map((path) => [path, read(path)]));

// Every option is in the table of all options, and every option in the table is real.
const known = options();
const table = /## All options\n([\s\S]*?)\n## /.exec(pages.get('reference/command.md'))[1];
const listed = new Set([...table.matchAll(/`--([\w-]+)/g)].map((match) => match[1]));
for (const name of known.keys()) need(listed.has(name), `--${name} isn't in the table of all options`);
for (const name of listed) need(known.has(name), `--${name} is in the table of all options, but isn't one`);

// Every command shown could be run.
let commands = 0;
for (const [path, text] of pages)
  for (const [, block] of text.replaceAll('\\\n', ' ').matchAll(/```sh\n([\s\S]*?)```/g))
    for (const [, words] of block.matchAll(/^\s*(?:mariner-import|node "\$\{IMPORTER\S*) (.*)$/gm)) {
      commands++;
      const [kind, ...rest] = words.trim().split(/\s+/);
      if (kind === '--help') continue;
      need(['terraform', 'compose', 'kubernetes'].includes(kind), `${path}: ${kind} isn't an import type`);
      for (const word of rest.filter((one) => /^-/.test(one))) {
        const name = word.replace(/^--?/, '').replace(/=.*/, '');
        const option = known.get(name) ?? [...known.values()].find(({ short }) => short === name && !word.startsWith('--'));
        need(option, `${path}: ${word} isn't an option`);
        need(!option?.only || option.only === kind, `${path}: ${word} isn't for ${kind}`);
      }
    }

// Every export has an entry with its declaration and a link to Learn, and every entry is an export.
const library = pages.get('reference/library.md');
const entries = new Map(library.split(/^### /m).slice(1).map((entry) => [/^`(\w+)`/.exec(entry)?.[1], entry]));
for (const name of exported()) {
  const entry = entries.get(name);
  need(entry, `${name} has no entry in the library reference`);
  need(entry?.includes(`signature-${name}.ts`), `${name}: its entry doesn't show its declaration`);
  need(entry?.includes('](/learn/'), `${name}: its entry has no link to Learn`);
}
for (const name of entries.keys()) need(exported().includes(name), `${name} has an entry, but isn't exported`);

// Every message the importer can stop with is explained: its longest run of fixed words is on the page.
const messages = pages.get('reference/messages.md').replace(/[*\\]/g, '');
let explained = 0;
for (const path of globSync('**/*.ts', { cwd: join(importer, 'src') }))
  for (const [, template, plain] of source(path).replaceAll('\\`', "'").matchAll(/ImportError\(\s*(?:isRemote\s*\?\s*)?(?:`([^`]*)`|"([^"]*)")/g)) {
    const words = (template ?? plain).split(/\$\{[^}]*\}|\\n/).sort((a, b) => b.length - a.length)[0].trim();
    explained++;
    need(messages.includes(words), `messages.md doesn't explain: ${words}`);
  }
need(explained > 25, `Only ${explained} messages were found in the importer's source`);

// Every part of the importer's code that is named is there.
for (const [path, text] of pages)
  for (const [, code] of text.matchAll(/`((?:src|test)\/[^`]*)`/g))
    need(existsSync(join(importer, code)), `${path}: the importer has no ${code}`);

// Every picture is of the diagram as it is now, and says what it shows.
const pictures = JSON.parse(read('public/images/pictures.json'));
for (const [path, text] of pages)
  for (const [, words, name] of text.matchAll(/!\[([^\]]*)\]\(\/images\/([\w-]+)\.png\)/g)) {
    need(words, `${path}: the picture ${name} has no description`);
    need(pictures[name] === pictureHash(read(`examples/out/${name}.mariner`)), `${name}.png is out of date: run \`npm run pictures\``);
  }

// Everything the pages include from examples/out is there.
const text = [...pages.values()].join('\n');
for (const [, name] of text.matchAll(/examples\/out\/([\w-]+\.\w+)/g))
  need(globSync(name, { cwd: join(docs, 'examples/out') }).length, `examples/out/${name} is missing`);

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`${built.size} pages, ${commands} commands, ${known.size} options, ${entries.size} exports and ${explained} messages are right.`);
