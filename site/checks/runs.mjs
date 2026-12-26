/**
 * Every import the docs show. Each story has a folder in `examples/` and runs its steps in order in a copy of it.
 * A run's command, summary and diagram are kept in `examples/out/` under its name, which is what the pages include.
 */
const run = (name, ...args) => ({ name, args });
/** A change the reader makes by hand. It fails if the text it replaces isn't there. */
const edit = (name, file, ...changes) => ({ name, file, changes });
const copy = (from, to) => ({ from, to });

export const stories = [
  { folder: 'first-terraform', steps: [run('first-terraform', 'terraform', '.', '-o', 'shop.mariner')] },
  {
    folder: 'terraform',
    steps: [
      run('terraform', 'terraform', 'shop', '-o', 'shop.mariner'),
      run('terraform-var-file', 'terraform', 'shop', '--var-file', 'shop/production.tfvars', '-o', 'production.mariner'),
      run('terraform-var', 'terraform', 'shop', '--var', 'environment=test', '--var', 'workers=1', '-o', 'test.mariner'),
      run('terraform-all-links', 'terraform', 'shop', '--all-links', '-o', 'all-links.mariner'),
      run('terraform-all', 'terraform', 'shop', '--all', '-o', 'all.mariner'),
      run('terraform-environments', 'terraform', 'environments', '-o', 'environments.mariner'),
      run('terraform-root', 'terraform', 'environments', '--root', 'shop', '-o', 'one.mariner'),
    ],
  },
  {
    folder: 'compose',
    steps: [
      run('compose', 'compose', 'shop', '-o', 'shop.mariner'),
      run('compose-profile', 'compose', 'shop', '--profile', 'debug', '-o', 'debug.mariner'),
      run('compose-all-links', 'compose', 'shop', '--all-links', '-o', 'all-links.mariner'),
      run('compose-all', 'compose', 'shop', '--all', '-o', 'all.mariner'),
      run('compose-stacks', 'compose', 'stacks', '-o', 'stacks.mariner'),
      run('compose-root', 'compose', 'stacks', '--root', 'blog', '-o', 'blog.mariner'),
    ],
  },
  {
    folder: 'kubernetes',
    steps: [
      run('kubernetes', 'kubernetes', 'shop', '-o', 'shop.mariner'),
      run('kubernetes-all', 'kubernetes', 'shop', '--all', '-o', 'all.mariner'),
    ],
  },
  {
    folder: 'helm',
    steps: [
      run('helm', 'kubernetes', 'shop', '-o', 'shop.mariner'),
      run('helm-values', 'kubernetes', 'shop', '--values', 'production.yaml', '-o', 'production.mariner'),
      run('helm-set', 'kubernetes', 'shop', '--values', 'production.yaml', '--set', 'cache.enabled=false', '-o', 'set.mariner'),
      run('helm-namespace', 'kubernetes', 'shop', '--namespace', 'shop', '-o', 'namespace.mariner'),
    ],
  },
  {
    folder: 'kustomize',
    steps: [
      run('kustomize', 'kubernetes', '.', '-o', 'shop.mariner'),
      run('kustomize-root', 'kubernetes', '.', '--root', 'overlays/production', '-o', 'production.mariner'),
    ],
  },
  {
    folder: 'azure',
    steps: [
      run('azure-commands', 'azure', '--commands', 'azure', '--types', 'vm', '--dry-run'),
      run('azure', 'azure', 'live', '-o', 'live.mariner'),
      run('azure-all-links', 'azure', 'live', '--all-links', '-o', 'all-links.mariner'),
    ],
  },
  {
    folder: 'tutorial',
    steps: [
      run('tutorial-print', 'compose', '.'),
      run('tutorial-1', 'compose', '.', '-o', 'shop.mariner'),
      run('tutorial-again', 'compose', '.', '-o', 'shop.mariner'),
      edit(
        'tutorial-edited',
        'shop.mariner',
        ['cloud users "Users"', 'cloud users "Customers"'],
        ['container api "api"', 'container api "Orders API" [color: #e03a2f]'],
        ['db --- volume-orders [id: link-db-volume-orders]', 'db --- volume-orders [id: link-db-volume-orders]\n\nserver mail "Mail provider"\napi --> mail : receipts'],
      ),
      copy('compose.next.yaml', 'compose.yaml'),
      run('tutorial-dry-run', 'compose', '.', '-o', 'shop.mariner', '--dry-run'),
      run('tutorial-2', 'compose', '.', '-o', 'shop.mariner'),
      edit(
        'tutorial-deleting',
        'shop.mariner',
        ['  nas volume-orders "orders"\n', ''],
        ['db --- volume-orders [id: link-db-volume-orders]\n', ''],
      ),
      run('tutorial-3', 'compose', '.', '-o', 'shop.mariner'),
    ],
  },
];
