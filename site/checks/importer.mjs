/** Where the importer that the docs are checked against is: the repository the site is in, at `main`. */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export const docs = resolve(import.meta.dirname, '..');
export const importer = resolve(process.env.MARINER_IMPORTER ?? join(docs, '..'));
if (!existsSync(join(importer, 'src/cli.ts'))) {
  console.error(`There is no importer at ${importer}. Set MARINER_IMPORTER to a checkout of its main branch.`);
  process.exit(1);
}
export const source = (path) => readFileSync(join(importer, 'src', path), 'utf8');

/** Everything the library exports, by name. */
export const exported = () => {
  const text = source('index.ts');
  const listed = [...text.matchAll(/^export (?:type )?\{([^}]*)\}/gm)].flatMap(([, names]) => names.split(','));
  const own = [...text.matchAll(/^export (?:const|interface|type|class) (\w+)/gm)].map(([, name]) => name);
  return [...listed.map((name) => name.replace('type ', '').trim()).filter(Boolean), ...own].sort();
};

/** Every option of the command, with the import type it is only for. */
export const options = () => {
  const text = source('cli.ts');
  const all = /options: \{\n([\s\S]*?)\n    \},/.exec(text)[1];
  const only = new Function(`return ${/const ONLY = (\{[\s\S]*?\n\})/.exec(text)[1]}`)();
  return new Map([...all.matchAll(/^\s*"?([\w-]+)"?: \{ type: "(\w+)"(?:, short: "(\w)")?/gm)]
    .map(([, name, type, short]) => [name, { takesValue: type === 'string', short, only: only[name] }]));
};

const mariner = JSON.parse(readFileSync(join(docs, 'node_modules/mariner-js/package.json'), 'utf8')).version;
/** What a picture was drawn from: the diagram's Source, and the version of mariner-js that drew it. */
export const pictureHash = (source) => createHash('sha256').update(mariner).update(source).digest('hex').slice(0, 16);
