import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitepress';
import { mariner } from './mariner.mts';

// The path GitHub Pages serves the site from.
const base = '/mariner-importer/';

// The versions this project runs, shown beside the title on every page.
const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
const marinerJs = pkg.dependencies?.['mariner-js'] ?? pkg.devDependencies['mariner-js'];
const versions = `Importer ${pkg.version} · Mariner.js ${marinerJs}`;

export default defineConfig({
  base,
  title: 'Mariner importer',
  description: 'Turn Terraform, Docker Compose, Kubernetes and live Azure into diagrams, and keep them up to date',
  srcExclude: ['README.md', 'examples/**'],
  cleanUrls: true,
  lastUpdated: true,
  appearance: 'dark',
  head: [
    ['style', {}, '.versions{display:block;width:max-content;padding:0 7px;border:1px solid var(--vp-c-divider);border-radius:999px;font-size:10px;line-height:14px;font-weight:500;color:var(--vp-c-text-2)}'],
    ['link', { rel: 'icon', href: `${base}favicon.svg`, type: 'image/svg+xml' }],
    ['link', { rel: 'icon', href: `${base}favicon-32.png`, type: 'image/png', sizes: '32x32' }],
  ],
  markdown: { languages: [mariner], languageAlias: { dotenv: 'ini' } },
  themeConfig: {
    siteTitle: `Mariner importer <span class="versions">${versions}</span>`,
    logo: { light: '/logo.svg', dark: '/logo-dark.svg', alt: '' },
    search: { provider: 'local' },
    outline: [2, 3],
    nav: [
      { text: 'Quick start', link: '/quick-start/install' },
      { text: 'Importers', link: '/importers/' },
      { text: 'Reference', link: '/reference/command' },
      { text: 'Mariner docs', link: 'https://ioroot.github.io/mariner-docs/' },
    ],
    sidebar: [
      {
        text: 'Quick start',
        items: [
          { text: 'Install', link: '/quick-start/install' },
          { text: 'Terraform', link: '/quick-start/terraform' },
          { text: 'Docker Compose', link: '/quick-start/docker-compose' },
          { text: 'Kubernetes', link: '/quick-start/kubernetes' },
          { text: 'From TypeScript', link: '/quick-start/typescript' },
        ],
      },
      { text: 'Tutorial', items: [{ text: 'Your first living diagram', link: '/tutorial' }] },
      {
        text: 'Learn',
        items: [
          { text: 'Why import', link: '/learn/' },
          { text: 'What an import is', link: '/learn/what-an-import-is' },
          { text: 'What is drawn', link: '/learn/what-is-drawn' },
          { text: 'Keeping a diagram up to date', link: '/learn/keeping-up-to-date' },
        ],
      },
      {
        text: 'Importers',
        items: [
          { text: 'Choose an importer', link: '/importers/' },
          { text: 'Terraform', link: '/importers/terraform' },
          { text: 'Docker Compose', link: '/importers/docker-compose' },
          { text: 'Kubernetes manifests', link: '/importers/kubernetes' },
          { text: 'Helm charts', link: '/importers/helm' },
          { text: 'Kustomize overlays', link: '/importers/kustomize' },
          { text: 'Azure', link: '/importers/azure' },
        ],
      },
      {
        text: 'Guides',
        items: [
          { text: 'Update a diagram in CI', link: '/guides/update-in-ci' },
          { text: 'Make a large diagram readable', link: '/guides/large-diagrams' },
          { text: 'Draw one diagram per environment', link: '/guides/environments' },
          { text: 'Show a diagram on a web page', link: '/guides/web-page' },
          { text: 'Fix a diagram that looks wrong', link: '/guides/looks-wrong' },
        ],
      },
      {
        text: 'Reference',
        items: [
          { text: 'Command', link: '/reference/command' },
          { text: 'Messages', link: '/reference/messages' },
          { text: 'Import record', link: '/reference/import-record' },
          { text: 'Library', link: '/reference/library' },
          { text: 'Azure types', link: '/reference/azure-types' },
          { text: 'Container images', link: '/reference/container-images' },
          { text: 'Architecture', link: '/reference/architecture' },
        ],
      },
      { text: 'Changelog', items: [{ text: 'What changed', link: '/changelog' }] },
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/IORoot/mariner-importer' }],
  },
});
