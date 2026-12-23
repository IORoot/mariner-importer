/** Collects the Nodes and Links of a diagram of containers. */
import type { ImportedLink, ImportedNode, ImportType, Infrastructure, LinkOperator } from "../infrastructure.ts";

/** Why two things are joined, from the weakest reason to the strongest. The strongest decides the direction. */
export type Reason = "joined" | "starts after" | "uses";
const STRENGTH: readonly Reason[] = ["joined", "starts after", "uses"];

interface Joined {
  from: string;
  to: string;
  operator: LinkOperator;
  strength: number;
  readonly labels: Set<string>;
}

const USERS = "users";

export class ContainerDrawing {
  readonly #nodes = new Map<string, ImportedNode>();
  readonly #links = new Map<string, Joined>();
  readonly #hidden = new Map<string, string>();
  readonly #leftOut = new Map<string, number>();
  readonly #plain = new Map<string, number>();
  readonly #warnings: string[] = [];
  readonly #allLinks: boolean;

  constructor(allLinks: boolean) {
    this.#allLinks = allLinks;
  }

  /** Adds a Node, unless one with its key is there. Its Platform must have been added. */
  node(node: ImportedNode): string {
    if (!this.#nodes.has(node.key)) this.#nodes.set(node.key, node);
    return node.key;
  }

  has(key: string): boolean {
    return this.#nodes.has(key);
  }

  /** `hidden` names a kind of Link there are too many of to draw unless asked. */
  link(from: string, to: string, reason: Reason, label?: string, hidden?: string): void {
    if (from === to) return;
    const key = [from, to].sort().join(" & ");
    if (hidden && !this.#allLinks) {
      this.#hidden.set(key, hidden);
      return;
    }
    const strength = STRENGTH.indexOf(reason);
    const before = this.#links.get(key);
    if (!before) {
      const operator = reason === "joined" ? "---" : "-->";
      this.#links.set(key, { from, to, operator, strength, labels: new Set(label ? [label] : []) });
      return;
    }
    if (label) before.labels.add(label);
    if (strength > before.strength) Object.assign(before, { from, to, operator: "-->", strength });
    else if (strength === before.strength && reason !== "joined" && before.from !== from) before.operator = "<-->";
  }

  /** Something people reach from outside. */
  reached(key: string, label?: string): void {
    this.link(USERS, key, "uses", label);
  }

  leaveOut(kind: string, number = 1): void {
    this.#leftOut.set(kind, (this.#leftOut.get(kind) ?? 0) + number);
  }

  drawnPlain(kind: string): void {
    this.#plain.set(kind, (this.#plain.get(kind) ?? 0) + 1);
  }

  warn(warning: string): void {
    if (!this.#warnings.includes(warning)) this.#warnings.push(warning);
  }

  finish(importType: ImportType): Infrastructure {
    const links = [...this.#links].map(([key, { from, to, operator, labels }]): ImportedLink => {
      const said = [...labels];
      const label = said.length > 3 ? `${said.slice(0, 3).join(", ")}…` : said.join(", ");
      return { key, from, to, operator, ...(label && { label }) };
    });
    for (const [key, kind] of this.#hidden) if (!this.#links.has(key)) this.leaveOut(kind);
    const hasUsers = links.some((link) => link.from === USERS);
    const users: ImportedNode = { key: USERS, type: "cloud", label: "Users", idHint: "users" };
    return {
      importType,
      nodes: [...(hasUsers ? [users] : []), ...this.#nodes.values()],
      links,
      moved: new Map(),
      notes: { warnings: this.#warnings, leftOut: this.#leftOut, plain: this.#plain },
    };
  }
}

/** The keys and zones of several roots standing side by side; of just one, nothing extra. */
export class Roots {
  readonly #drawing: ContainerDrawing;
  readonly #isOne: boolean;
  #last: string | undefined;

  constructor(drawing: ContainerDrawing, number: number) {
    this.#drawing = drawing;
    this.#isOne = number === 1;
  }

  /** How to make keys in this root, and the zone to stand things in. */
  start(name: string): { readonly key: (name: string) => string; readonly zone: { readonly parent?: string } } {
    if (this.#isOne) return { key: (one) => one, zone: {} };
    const zone = this.#drawing.node({
      key: `root//${name}`,
      type: "zone",
      label: name === "." ? "Root" : name,
      idHint: name === "." ? "root" : `root-${name}`,
      ...(this.#last && { rightOf: this.#last }),
    });
    this.#last = zone;
    return { key: (one) => `${name}//${one}`, zone: { parent: zone } };
  }
}
