/** Reads YAML as plain values. */
import { type Document, isCollection, isPair, LineCounter, parseAllDocuments, visit } from "yaml";
import { ImportError } from "../infrastructure.ts";

export type Yaml = string | number | boolean | null | undefined | Yaml[] | { [name: string]: Yaml };
export type YamlMap = { [name: string]: Yaml };

export const isYamlMap = (value: Yaml): value is YamlMap =>
  typeof value === "object" && value !== null && !Array.isArray(value);
export const asMap = (value: Yaml): YamlMap => (isYamlMap(value) ? value : {});
export const asList = (value: Yaml): Yaml[] => (Array.isArray(value) ? value : []);
export const asMaps = (value: Yaml): YamlMap[] => asList(value).filter(isYamlMap);
/** What is written, as text; nothing for what isn't a single value. */
export const asText = (value: Yaml): string | undefined =>
  typeof value === "string"
    ? value
    : typeof value === "number" || typeof value === "boolean"
      ? String(value)
      : undefined;
export const asTexts = (value: Yaml): string[] => asList(value).flatMap((one) => asText(one) ?? []);

/** Where Compose's own tags are kept: they say how a value is merged. */
export const TAG = "\0tag";

const keepTags = (document: Document) => {
  visit(document, {
    Pair(_, pair) {
      const { value } = pair as { value: unknown };
      const tag = (value as { tag?: string } | null)?.tag;
      if (tag !== "!reset" && tag !== "!override") return undefined;
      const inner = tag === "!override" ? value : null;
      if (isCollection(value)) delete value.tag;
      const kept = document.createNode({ [TAG]: tag, value: null });
      for (const one of kept.items)
        if (isPair(one) && String(one.key) === "value") one.value = inner as typeof one.value;
      pair.value = kept;
      return undefined;
    },
  });
};

export const readYaml = (text: string, path: string): Yaml[] => {
  const lineCounter = new LineCounter();
  const documents = parseAllDocuments(text, {
    merge: true,
    lineCounter,
    // The usual messages quote the file, which may hold passwords.
    prettyErrors: false,
    logLevel: "error",
  });
  if (!Array.isArray(documents)) return [];
  return documents.map((document) => {
    const [error] = document.errors;
    if (error) {
      const { line } = lineCounter.linePos(error.pos[0]);
      throw new ImportError(`${path}:${line} isn't valid YAML (${error.code.toLowerCase().replaceAll("_", " ")}).`);
    }
    keepTags(document);
    try {
      return document.toJS({ maxAliasCount: 1000 }) as Yaml;
    } catch {
      throw new ImportError(`${path} can't be read: it has an anchor that is missing or used too many times.`);
    }
  });
};
