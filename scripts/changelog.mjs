/**
 * Keeps a CHANGELOG.md, in the folder it is run in.
 *
 *   changelog.mjs release <version> "<sentence>"    gives the open section its version, date and sentence
 *   changelog.mjs fill <before> <after> [--daily]   adds the commits of a push that left the changelog as it was
 *   changelog.mjs check <version>                   fails if the version has no dated entry
 */
import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";

const FILE = "CHANGELOG.md";
const GROUPS = ["New features", "Bug fixes", "Changes"];
const OPEN = /^## .*unreleased/i;

/** Files whose changes no user would notice. */
const INTERNAL = [
  /^(docs|scripts|checks|\.github|\.githooks|\.scratch|\.vscode)\//,
  /(^|\/)(tests?|__tests__)\//,
  /\.(test|spec)\.\w+$/,
  /^(AGENTS|CHANGELOG|CLAUDE|CODING_STANDARDS|GLOSSARY|README)\.md$/,
  /^(\.gitignore|biome\.json|package-lock\.json|pnpm-lock\.yaml|tsconfig\.json)$/,
];
const INTERNAL_SUBJECT = /^(release |(chore|refactor|tests?|ci|build|style|spec)(\([^)]*\))?!?:)/i;

/** The bullet for a commit and the group it goes in, or undefined if it is internal. */
function bullet({ subject, files }) {
  if (INTERNAL_SUBJECT.test(subject) || files.every((file) => INTERNAL.some((one) => one.test(file)))) return;
  const [, type = "", rest] = /^(?:(feat|fix|perf|docs)(?:\([^)]*\))?!?: *)?(.*)$/i.exec(subject);
  const text = rest.replace(/( \(#\d+\))+$/, "").replace(/\.$/, "");
  const group = /^(feat$|add(s|ed)?\b)/i.test(type || text)
    ? "New features"
    : /^(fix$|fix(es|ed)?\b)/i.test(type || text)
      ? "Bug fixes"
      : "Changes";
  return { group, line: `- ${text[0].toUpperCase()}${text.slice(1)}.` };
}

/** The changelog in three: what is above the first section, that section's lines, and the older ones. */
function split(changelog) {
  const lines = changelog.trimEnd().split("\n");
  const at = (from) => {
    const found = lines.findIndex((line, index) => index >= from && line.startsWith("## "));
    return found < 0 ? lines.length : found;
  };
  const first = at(0);
  const second = at(first + 1);
  return { top: lines.slice(0, first), section: lines.slice(first, second), older: lines.slice(second) };
}

const join = (...parts) =>
  `${parts
    .map((lines) => lines.join("\n").trim())
    .filter(Boolean)
    .join("\n\n")}\n`;

/** Adds a bullet for each commit to the open section, or to the one headed `day`, making it if it isn't there. */
export function addCommits(changelog, commits, day) {
  if (commits.some(({ body }) => /^changelog: *none *$/im.test(body))) return changelog;
  const bullets = commits.map(bullet).filter(Boolean);
  if (bullets.length === 0) return changelog;

  let { top, section, older } = split(changelog);
  if (day ? section[0] !== `## ${day}` : !OPEN.test(section[0] ?? "")) {
    older = [...section, "", ...older];
    section = [`## ${day ?? "Unreleased"}`];
  }
  for (const group of GROUPS) {
    const lines = bullets.filter((one) => one.group === group).map(({ line }) => line);
    const fresh = [...new Set(lines)].filter((line) => !section.includes(line));
    if (fresh.length === 0) continue;
    const heading = section.indexOf(`### ${group}`);
    if (heading >= 0) {
      let end = heading + 1;
      while (end < section.length && !section[end].startsWith("### ")) end++;
      while (section[end - 1] === "") end--;
      section.splice(end, 0, ...(end === heading + 1 ? [""] : []), ...fresh);
    } else {
      const later = GROUPS.slice(GROUPS.indexOf(group) + 1).map((one) => `### ${one}`);
      const next = section.findIndex((line) => later.includes(line));
      const block = [`### ${group}`, "", ...fresh, ""];
      if (next >= 0) section.splice(next, 0, ...block);
      else section.push("", ...block);
    }
  }
  return join(top, [section.join("\n").replace(/\n{3,}/g, "\n\n")], older);
}

/** Gives the open section its version, date and sentence. */
export function release(changelog, version, date, sentence) {
  if (!/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(version ?? "")) throw new Error(`${version} is not a version, such as 0.5.0`);
  if (!sentence?.trim() || sentence.includes("\n")) throw new Error("Give one short sentence about the version");
  if (hasVersion(changelog, version)) throw new Error(`${version} is already in the changelog`);
  const { top, section, older } = split(changelog);
  if (!OPEN.test(section[0] ?? "") || !section.some((line) => line.startsWith("- ")))
    throw new Error("There is nothing unreleased in the changelog");
  const body = section.slice(section.findIndex((line) => line.startsWith("### ") || line.startsWith("- ")));
  const built = section.filter((line) => line.startsWith("Built with "));
  const kept = built.length ? [built] : [];
  return join(top, [`## ${version} (${date})`], [sentence.trim()], ...kept, body, older);
}

/** Whether a version has a dated entry. */
export const hasVersion = (changelog, version) =>
  changelog.split("\n").some((line) => /^\d{4}-\d\d-\d\d\)$/.test(line.split(`## ${version} (`)[1] ?? ""));

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28 });

/** The commits of a push, oldest first. */
function commitsBetween(before, after) {
  return git("rev-list", "--reverse", "--no-merges", `${before}..${after}`)
    .split("\n")
    .filter(Boolean)
    .map((hash) => ({
      subject: git("log", "-1", "--format=%s", hash).trim(),
      body: git("log", "-1", "--format=%b", hash),
      files: git("show", "--format=", "--name-only", hash).split("\n").filter(Boolean),
    }));
}

function main([command, ...args]) {
  const changelog = readFileSync(FILE, "utf8");
  const today = new Date().toISOString().slice(0, 10);
  if (command === "release") writeFileSync(FILE, release(changelog, args[0], today, args[1]));
  else if (command === "check") {
    if (!hasVersion(changelog, args[0]))
      throw new Error(
        `${FILE} has no entry for ${args[0]}. Run: node scripts/changelog.mjs release ${args[0]} "<sentence>"`,
      );
  } else if (command === "fill" && args.length >= 2) {
    const [before, after] = args;
    // A new branch has no commit before it.
    if (/^0+$/.test(before)) return;
    if (git("diff", "--name-only", before, after, "--", FILE)) return;
    writeFileSync(
      FILE,
      addCommits(changelog, commitsBetween(before, after), args.includes("--daily") ? today : undefined),
    );
  } else throw new Error("Use release, fill or check: see the top of scripts/changelog.mjs");
}

if (import.meta.filename === realpathSync(process.argv[1])) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
