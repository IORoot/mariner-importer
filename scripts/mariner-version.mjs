// Writes the versions this project runs into its README and changelog, or checks that they agree.
// Design: IORoot/mariner.js docs/superpowers/specs/2026-12-25-version-display-design.md
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
const pkg = json("package.json");
const mariner = pkg.dependencies?.["mariner-js"] ?? pkg.devDependencies["mariner-js"];
/** The projects with a version and a changelog of their own to say it in. */
const NAMES = {
  "mariner-viewer": "Viewer",
  "mariner-importer": "Importer",
  "mariner-poller": "Poller",
  "ioroot-mariner-panel": "Panel",
};
const name = NAMES[pkg.name];
const grafana = existsSync("src/plugin.json") && json("src/plugin.json").dependencies.grafanaDependency;

const MARKER = "<!-- versions -->";
const pill = (label, value, colour) =>
  `![${label} ${value}](https://img.shields.io/badge/${label}-${encodeURIComponent(value)}-${colour})`;
const pills = [
  name && pill(name, pkg.version, "555"),
  pill("Mariner.js", mariner, "e03a2f"),
  grafana && pill("Grafana", grafana, "f46800"),
  MARKER,
]
  .filter(Boolean)
  .join(" ");
const BUILT = "Built with Mariner.js ";
const built = `${BUILT}${mariner}.`;
const UPDATES = "- Updates Mariner.js to ";

const readme = readFileSync("README.md", "utf8").split("\n");
const at = readme.findIndex((line) => line.endsWith(MARKER));
const changelog = name ? readFileSync("CHANGELOG.md", "utf8").split("\n") : [];

/** Where the newest section of the changelog starts and ends. */
const newest = () => {
  const start = changelog.findIndex((line) => line.startsWith("## "));
  const next = changelog.findIndex((line, index) => index > start && line.startsWith("## "));
  return { start, end: next < 0 ? changelog.length : next, open: /unreleased/i.test(changelog[start]) };
};

const check = () => {
  const problems = [];
  if (readme[at] !== pills) problems.push("README.md does not show the current versions");
  if (name) {
    const { start, end, open } = newest();
    const said = changelog.slice(start, end).find((line) => line.startsWith(BUILT));
    if (!said || (open && said !== built)) problems.push(`CHANGELOG.md's newest section does not say "${built}"`);
  }
  if (problems.length === 0) return;
  console.error(`${problems.join("\n")}\nRun: node scripts/mariner-version.mjs write`);
  process.exit(1);
};

const write = () => {
  const was = /badge\/Mariner\.js-([\d.]+)-/.exec(readme[at] ?? "")?.[1];
  if (at >= 0) readme[at] = pills;
  else readme.splice(readme.findIndex((line) => line.startsWith("# ")) + 1, 0, "", pills);
  writeFileSync("README.md", readme.join("\n"));
  if (!name) return;

  const moved = was && was !== mariner;
  if (moved && !newest().open) changelog.splice(newest().start, 0, "## Unreleased", "");
  const { start, end, open } = newest();
  // A released section keeps what it was built with.
  if (!open) return;
  const body = changelog
    .slice(start + 1, end)
    .filter((line) => !line.startsWith(BUILT) && !(moved && line.startsWith(UPDATES)));
  while (body[0] === "") body.shift();
  if (moved) {
    const update = `${UPDATES}${mariner}.`;
    const changes = body.indexOf("### Changes");
    if (changes < 0) body.push("### Changes", "", update, "");
    else body.splice(changes + 2, 0, update);
  }
  changelog.splice(start, end - start, changelog[start], "", built, "", ...body);
  writeFileSync("CHANGELOG.md", changelog.join("\n").replace(/\n{3,}/g, "\n\n"));
};

const commands = { check, write };
if (!commands[process.argv[2]]) {
  console.error("Usage: node scripts/mariner-version.mjs <write|check>");
  process.exit(1);
}
commands[process.argv[2]]();
