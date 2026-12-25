import { readFile, writeFile } from "node:fs/promises";
import { importCompose, ImportError, readRecord, writeRecord } from "mariner-importer";

const file = "shop.mariner";
const recordFile = `${file}.import.json`;

try {
  const existing = {
    source: await readFile(file, "utf8"),
    record: readRecord(await readFile(recordFile, "utf8"), recordFile),
  };
  const { source, record, changes, notes } = await importCompose("./infra", {}, existing);
  await writeFile(recordFile, writeRecord(record));
  await writeFile(file, source);
  console.log("Added:", changes.added.join(", ") || "nothing");
  for (const warning of notes.warnings) console.warn(warning);
} catch (error) {
  if (!(error instanceof ImportError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
