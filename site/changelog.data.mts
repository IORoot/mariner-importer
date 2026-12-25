/** The changelog of the project, read from its main branch when the site builds. */
import { createMarkdownRenderer } from 'vitepress';

const url = 'https://raw.githubusercontent.com/IORoot/mariner-importer/main/CHANGELOG.md';

declare const data: string;
export { data };

export default {
  async load(): Promise<string> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${url} gave ${response.status}`);
    const changelog = await response.text();
    const start = changelog.search(/^## /m);
    if (start < 0) throw new Error('The changelog has no versions');
    // HTML is off: a line made from a commit message may hold a tag that is only being talked about.
    const markdown = await createMarkdownRenderer(process.cwd(), { html: false });
    return markdown.render(changelog.slice(start));
  },
};
