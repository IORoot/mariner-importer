import { writeFile } from "node:fs/promises";
import { importCompose, writeRecord } from "mariner-importer";

const { source, record } = await importCompose("./infra");
await writeFile("shop.mariner", source);
await writeFile("shop.mariner.import.json", writeRecord(record));
console.log(source);
