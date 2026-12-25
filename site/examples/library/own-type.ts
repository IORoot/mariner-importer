import { importInfrastructure, type Infrastructure } from "mariner-importer";

const infrastructure: Infrastructure = {
  importType: "compose",
  nodes: [
    { key: "site", type: "zone", label: "Office", idHint: "office" },
    { key: "nas", type: "nas", label: "Backups", idHint: "backups", parent: "site" },
    { key: "pi", type: "server", label: "Raspberry Pi", idHint: "pi", parent: "site" },
  ],
  links: [{ key: "nas & pi", from: "pi", to: "nas", operator: "-->", label: "nightly" }],
  moved: new Map(),
  notes: { warnings: [], leftOut: new Map(), plain: new Map() },
};

const { source } = await importInfrastructure(infrastructure);
console.log(source);
