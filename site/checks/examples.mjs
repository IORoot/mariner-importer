/** Runs every import the docs show, and checks that what is committed is what it gives. `--write` updates it. */
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { docs, exported, importer, source } from './importer.mjs';
import { stories } from './runs.mjs';

const exec = promisify(execFile);
const out = new Map();
const quoted = (word) => (/^[\w./=,*-]+$/.test(word) ? word : `'${word}'`);

const play = async ({ folder, steps }) => {
  const at = await mkdtemp(join(tmpdir(), 'mariner-docs-'));
  try {
    await cp(join(docs, 'examples', folder), at, { recursive: true });
    for (const step of steps) {
      if (step.args) {
        const { stdout, stderr } = await exec('node', [join(importer, 'src/cli.ts'), ...step.args], { cwd: at });
        const line = `mariner-import ${step.args.map(quoted).join(' ')}`;
        // One option to a line if it is too long for the page.
        out.set(`${step.name}.sh`, `${line.length > 66 ? line.replace(/ (?=--?[a-z])/g, ' \\\n  ') : line}\n`);
        out.set(`${step.name}.txt`, stderr);
        const file = step.args[step.args.indexOf('-o') + 1];
        // `--commands --dry-run` prints a script, not a diagram.
        out.set(`${step.name}.${step.args.includes('--commands') ? 'script' : 'mariner'}`, step.args.includes('-o') ? await readFile(join(at, file), 'utf8') : stdout);
        if (step.name === 'tutorial-1') out.set(`${step.name}.json`, await readFile(join(at, `${file}.import.json`), 'utf8'));
      } else if (step.changes) {
        let text = await readFile(join(at, step.file), 'utf8');
        for (const [from, to] of step.changes) {
          if (!text.includes(from)) throw new Error(`${step.name}: ${step.file} has no \`${from}\`:\n${text}`);
          text = text.replace(from, to);
        }
        await writeFile(join(at, step.file), text);
        out.set(`${step.name}.mariner`, text);
      } else await cp(join(at, step.from), join(at, step.to));
    }
  } finally {
    await rm(at, { recursive: true });
  }
};

/** An object written in the importer's source, as `const NAME … = { … };`. */
const table = (path, name) => {
  const [, body] = new RegExp(`const ${name}\\b[^=]*= (\\{[\\s\\S]*?\\n\\});`).exec(source(path));
  return new Function(`return ${body}`)();
};
const site = 'https://ioroot.github.io/mariner-docs/syntax/entity-types';
const row = (type, names) => `| [\`${type}\`](${site}#${type}) | ${names.map((name) => `\`${name}\``).join(', ')} |`;

const tables = () => {
  const azure = 'azure/types.ts';
  const platforms = Object.entries(table(azure, 'PLATFORMS')).map(([name, type]) => row(type, [name]));
  const objects = Object.entries(table(azure, 'OBJECTS')).map(([type, names]) =>
    row(`azure-${type}`, names.split(' ').map((name) => `azurerm_${name}`)));
  out.set('azure-types.md', `| Mariner type | Terraform resources |\n|---|---|\n${[...platforms, ...objects].join('\n')}\n`);
  const modules = Object.entries(table('terraform/azure/types.ts', 'VERIFIED_MODULES'))
    .filter(([name]) => !name.includes('/'))
    .map(([name, type]) => `| \`avm-res-${name}\` | \`azurerm_${type}\` |`);
  out.set('azure-modules.md', `| Module | Drawn as |\n|---|---|\n${modules.join('\n')}\n`);
  const images = Object.entries(table('containers/images.ts', 'IMAGES')).map(([type, names]) =>
    row(type, names.split(' ').map((name) => name.split('=')[0])));
  out.set('container-images.md', `| Mariner type | Images |\n|---|---|\n${images.join('\n')}\n`);
};

/** The TypeScript the docs show, checked against the importer and then run. */
const library = async () => {
  const link = join(docs, 'node_modules/mariner-importer');
  await rm(link, { recursive: true, force: true });
  await symlink(importer, link);
  const at = join(docs, 'examples/library');
  const files = (await readdir(at)).filter((name) => name.endsWith('.ts'));
  await exec(join(docs, 'node_modules/.bin/tsc'), ['-p', join(at, 'tsconfig.json')]).catch((error) => {
    throw new Error(`The library examples don't type-check.\n${error.stdout}`);
  });
  const work = await mkdtemp(join(tmpdir(), 'mariner-docs-'));
  try {
    await cp(join(docs, 'examples/tutorial'), join(work, 'infra'), { recursive: true });
    await cp(join(docs, 'examples/first-terraform'), join(work, 'infra'), { recursive: true });
    await cp(join(docs, 'examples/kubernetes/shop'), join(work, 'infra'), { recursive: true });
    for (const file of files) {
      const { stdout } = await exec('node', [join(at, file)], { cwd: work });
      out.set(`library-${file.replace('.ts', '.txt')}`, stdout);
    }
  } finally {
    await rm(work, { recursive: true });
  }
};

/** The declaration of each thing the library exports, as TypeScript gives it. */
const signatures = async () => {
  const at = await mkdtemp(join(tmpdir(), 'mariner-docs-'));
  try {
    await exec(join(importer, 'node_modules/.bin/tsc'), ['-p', join(importer, 'tsconfig.json'), '--noEmit', 'false',
      '--declaration', '--emitDeclarationOnly', '--rewriteRelativeImportExtensions', '--rootDir', importer, '--outDir', at]);
    const declared = (await Promise.all((await readdir(join(at, 'src'), { recursive: true }))
      .filter((name) => name.endsWith('.d.ts')).map((name) => readFile(join(at, 'src', name), 'utf8')))).join('\n');
    for (const name of exported()) {
      // Up to the `;` of a constant or a type, or the `}` that closes the rest.
      const found = new RegExp(`^export (?:declare )?((?:const|type) ${name}\\b[\\s\\S]*?;$|(?:interface|class) ${name}\\b[\\s\\S]*?^\\})`, 'm').exec(declared);
      if (!found) throw new Error(`No declaration of ${name} was found.`);
      // One parameter to a line, so that a long one fits the page.
      const wrapped = found[1].replace(/^(const \w+: \()(.*)(\) => .*)$/, (all, start, given, end) =>
        all.length > 66 ? `${start}\n  ${given.split(', ').join(',\n  ')},\n${end}` : all);
      out.set(`signature-${name}.ts`, `${wrapped}\n`);
    }
  } finally {
    await rm(at, { recursive: true });
  }
};

const failed = (await Promise.allSettled([...stories.map(play), library(), signatures()])).filter((one) => one.status === 'rejected');
if (failed.length) {
  for (const { reason } of failed) console.error(reason.stderr || reason.message);
  process.exit(1);
}
tables();

const folder = join(docs, 'examples/out');
if (process.argv.includes('--write')) {
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder);
  for (const [name, text] of out) await writeFile(join(folder, name), text);
  console.log(`Wrote ${out.size} files.`);
} else {
  const names = new Set([...out.keys(), ...(await readdir(folder))]);
  const stale = [];
  for (const name of names)
    if (out.get(name) !== (await readFile(join(folder, name), 'utf8').catch(() => undefined))) stale.push(name);
  if (stale.length) {
    console.error(`The importer no longer gives what the docs show. Run \`npm run examples\`, and read what changed:\n${stale.join('\n')}`);
    process.exit(1);
  }
  console.log(`The importer gives what the docs show, in all ${out.size} files.`);
}
