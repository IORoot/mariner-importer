/**
 * Writes the commands for the user to run against Azure. It only writes text: nothing in this folder can
 * start a program or open a connection.
 */
import { ImportError } from "../infrastructure.ts";
import { type AzureKind, IDENTITY, IDS, KINDS } from "./kinds.ts";

export interface AzureCommandOptions {
  /** Short names such as `vm`, or Azure's such as `microsoft.compute/virtualmachines`. Everything, if empty. */
  readonly types?: readonly string[];
  readonly resourceGroups?: readonly string[];
  /** Ids. */
  readonly subscriptions?: readonly string[];
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** What Azure allows in the name of a resource group: no spaces or quotes. */
const GROUP_NAME = /^[\p{L}\p{N}_().-]{0,89}[\p{L}\p{N}_()-]$/u;
const AZURE_TYPE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+(\/[a-z0-9_-]+)+$/i;

const COMMON = "id, name, type, kind, location, resourceGroup, subscriptionId";

interface Command {
  readonly file: string;
  readonly comment: readonly [string, string];
  readonly command: string;
  /** What `plan.json` says this file was asked for. */
  readonly asked: Readonly<Record<string, unknown>>;
  /** The same question, from where `token` says the last answer stopped. */
  readonly page?: (token: string, into: string) => string;
}

/** One word to the shell, whatever is in it. */
const shellWord = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

const kqlList = (values: readonly string[]) => values.map((value) => `"${value}"`).join(", ");

const graph = (lines: readonly string[], subscriptions: readonly string[], file: string, token?: string): string =>
  [
    "az graph query --graph-query '",
    ...lines.map((line, at) => `  ${at ? "| " : ""}${line}`),
    `'${subscriptions.length ? ` --subscriptions ${subscriptions.map(shellWord).join(" ")}` : ""} --first 1000${token ? ` --skip-token ${shellWord(token)}` : ""} --output json > ${file}`,
  ].join("\n");

/** The chosen kinds, each with the types asked of it, and the chosen types that are no kind's. */
export const choose = (types: readonly string[]) => {
  const chosen = new Map<AzureKind, Set<string>>();
  const others = new Set<string>();
  const take = (kind: AzureKind, wanted: readonly string[]) =>
    chosen.set(kind, new Set([...(chosen.get(kind) ?? []), ...wanted]));
  if (!types.length) for (const kind of KINDS) take(kind, kind.types);
  for (const said of types) {
    const type = said.toLowerCase();
    // Resource groups are always read.
    if (type === "resource-group") continue;
    const named = KINDS.filter((kind) => kind.names.includes(type));
    for (const kind of named) take(kind, kind.types);
    if (named.length) continue;
    if (!AZURE_TYPE.test(said)) {
      const names = [...new Set(KINDS.flatMap((kind) => kind.names))].sort().join(", ");
      throw new ImportError(
        `"${said}" isn't a type. Give Azure's name, such as microsoft.compute/virtualmachines, or one of: ${names}.`,
      );
    }
    const owner = KINDS.find((kind) => kind.types.includes(type));
    if (owner) take(owner, [type]);
    else others.add(type);
  }
  return { chosen, others: [...others] };
};

/** What isn't chosen but places or joins something that is. */
const neededBy = (chosen: ReadonlyMap<AzureKind, unknown>) => {
  const needed = new Set<string>();
  const add = (kind: AzureKind) => {
    for (const file of kind.needs ?? []) {
      if (needed.has(file)) continue;
      needed.add(file);
      add(KINDS.find((one) => one.file === file)!);
    }
  };
  for (const kind of chosen.keys()) add(kind);
  return needed;
};

const holdsIdentity = (kind: AzureKind) => IDENTITY.every((field) => kind.fields.includes(field));

/** What is also asked for from the other resource groups, to place what was chosen. Each with its comment. */
const ELSEWHERE: readonly (readonly [file: string, reads: string, use: string])[] = [
  [
    "virtual-networks",
    "Reads the virtual networks in your other resource groups: their subnets and peerings.",
    "Only to place what you chose. Skip it and things in those networks stand in their groups.",
  ],
  [
    "network-interfaces",
    "Reads the network interfaces in your other resource groups: their subnet and VM.",
    "Only to place what you chose. Skip it and VMs that use them stand in their resource groups.",
  ],
];

const commandsFor = ({ types = [], resourceGroups = [], subscriptions = [] }: AzureCommandOptions): Command[] => {
  for (const id of subscriptions)
    if (!GUID.test(id))
      throw new ImportError(
        `"${id}" isn't a subscription id. It looks like 00000000-0000-0000-0000-000000000000: names can't be looked up.`,
      );
  for (const name of resourceGroups)
    if (!GROUP_NAME.test(name)) throw new ImportError(`"${name}" can't be the name of a resource group.`);

  const ids = subscriptions.map((id) => id.toLowerCase());
  const { chosen, others } = choose(types);
  const needed = neededBy(chosen);
  const inGroups = resourceGroups.length ? [`where resourceGroup in~ (${kqlList(resourceGroups)})`] : [];
  const commands: Command[] = [];

  const filter = ids.length ? `[?contains(\`[${kqlList(ids).replaceAll(" ", "")}]\`, id)]` : "[]";
  commands.push({
    file: "subscriptions.json",
    comment: [
      "Reads the ids and names of your subscriptions. Not your own name or email.",
      "Used to name each subscription. Skip it and they are shown by their ids.",
    ],
    command: `az account list --query ${shellWord(`${filter}.{id: id, name: name}`)} --output json > subscriptions.json`,
    asked: { kind: "subscriptions" },
  });

  const query = (
    file: string,
    comment: Command["comment"],
    lines: readonly string[],
    asked: Command["asked"],
    narrowedTo: readonly string[] = ids,
  ): void => {
    const page = (token: string | undefined, into: string) =>
      graph([...lines, "order by id asc"], narrowedTo, into, token);
    commands.push({ file: `${file}.json`, comment, command: page(undefined, `${file}.json`), asked, page });
  };

  query(
    "resource-groups",
    [
      "Reads your resource groups: their names and locations.",
      "Used to draw the groups that things stand in. Skip it and groups have no location.",
    ],
    [
      "resourcecontainers",
      'where type =~ "microsoft.resources/subscriptions/resourcegroups"',
      ...(resourceGroups.length ? [`where name in~ (${kqlList(resourceGroups)})`] : []),
      "project id, name, type, location, subscriptionId",
    ],
    { kind: "resource-groups", ...(resourceGroups.length && { resourceGroups }) },
  );

  for (const kind of KINDS) {
    const wanted = chosen.get(kind);
    if (!wanted && !needed.has(kind.file)) continue;
    const asked = [...(wanted ?? kind.types)];
    const reads = holdsIdentity(kind) ? `${kind.reads} And their identities' ids.` : kind.reads;
    query(
      kind.file,
      wanted ? [reads, kind.use] : [reads, `Only to place or join what you chose. ${kind.use}`],
      [
        "resources",
        `where type in~ (${kqlList(asked)})`,
        ...inGroups,
        `project ${[COMMON, ...(kind.file === "disks" ? ["managedBy"] : []), ...kind.fields].join(", ")}`,
      ],
      {
        kind: kind.file,
        types: asked,
        ...(resourceGroups.length && { resourceGroups }),
        ...(!wanted && { neededOnly: true }),
        // Picking a type by name can change what is drawn of it.
        ...(wanted && types.length && { named: true }),
      },
    );
  }

  // A network is often in a resource group of its own, and so may an interface be.
  for (const [file, ...comment] of ELSEWHERE) {
    const kind = KINDS.find((one) => one.file === file)!;
    if (resourceGroups.length && needed.has(file))
      query(
        `${file}-elsewhere`,
        comment,
        [
          "resources",
          `where type in~ (${kqlList(kind.types)})`,
          `where resourceGroup !in~ (${kqlList(resourceGroups)})`,
          `project ${[COMMON, ...kind.fields].join(", ")}`,
        ],
        { kind: file, types: kind.types, notResourceGroups: resourceGroups, neededOnly: true },
      );
  }

  // Not narrowed to the resource groups: an address may be in another one than its VM.
  if ([...chosen.keys()].some((kind) => kind.file === "network-security-groups"))
    query(
      "public-ip-addresses",
      [
        "Reads the address of each public IP, and its id. Nothing else.",
        "Used to join rules that name a VM's public address. Skip it and those links are missing.",
      ],
      [
        "resources",
        'where type =~ "microsoft.network/publicipaddresses"',
        "project id, address = properties.ipAddress",
      ],
      { kind: "public-ip-addresses" },
    );

  const known = KINDS.flatMap((kind) => kind.types);
  if (others.length || !types.length) {
    query(
      others.length ? "chosen-types" : "other-types",
      others.length
        ? [
            "Reads the other types you chose: names, resource groups, identity ids, and what each uses.",
            "Used to draw them as plain shapes. Skip it and they don't appear.",
          ]
        : [
            "Reads everything else: names, types, resource groups, identity ids, and what each uses.",
            "Used to draw them as plain shapes. Skip it and types with no command above don't appear.",
          ],
      [
        "resources",
        others.length ? `where type in~ (${kqlList(others)})` : `where type !in~ (${kqlList(known)})`,
        ...inGroups,
        `project ${COMMON}, ${[IDS, ...IDENTITY].join(", ")}`,
      ],
      {
        kind: "other",
        ...(others.length ? { types: others } : { exceptTypes: known }),
        ...(resourceGroups.length && { resourceGroups }),
      },
    );
  }

  // Of no use unless something that can hold an identity is read.
  if (others.length || [...chosen.keys()].some(holdsIdentity)) {
    const only = types.length ? "Only to join what you chose. " : "";
    query(
      "role-assignments",
      [
        "Reads which roles your apps and services have, and over what. Never those of people or groups.",
        `${only}Used to show what each may use, with --all-links. Skip it and those links are missing.`,
      ],
      [
        "authorizationresources",
        'where type =~ "microsoft.authorization/roleassignments"',
        'where tostring(properties.principalType) =~ "ServicePrincipal"',
        ...inGroups,
        "project id, principalId = properties.principalId, roleDefinitionId = properties.roleDefinitionId, scope = properties.scope",
      ],
      { kind: "role-assignments", ...(resourceGroups.length && { resourceGroups }) },
    );
    // Built-in roles belong to no subscription, so this one isn't narrowed to any.
    query(
      "role-names",
      [
        "Reads the names of the roles there are, built in and your own.",
        `${only}Used to label those links with the role. Skip it and they have no role's name.`,
      ],
      [
        "authorizationresources",
        'where type =~ "microsoft.authorization/roledefinitions"',
        "project id, roleName = properties.roleName",
      ],
      { kind: "role-names" },
      [],
    );
  }
  return commands;
};

/** The first line of the script, by which one of ours is told from any other. */
export const SCRIPT_MARK = "# Written by mariner-importer.";

/** Every file that running the commands can leave, whatever was chosen. */
export const RESULT_FILES: readonly string[] = [
  "subscriptions",
  "resource-groups",
  ...KINDS.map((kind) => kind.file),
  ...ELSEWHERE.map(([file]) => `${file}-elsewhere`),
  "public-ip-addresses",
  "chosen-types",
  "other-types",
  "role-assignments",
  "role-names",
].map((name) => `${name}.json`);

const step = (first: string, second: string, command: string) => `# ${first}\n# ${second}\n${command}`;

const scriptOf = (steps: readonly string[]) =>
  `${[
    `#!/bin/sh\n${SCRIPT_MARK} Read it before you run it: every az command in it only reads.\n# It needs the resource-graph extension: az extension add --name resource-graph\n# That installs it on this computer only, and changes nothing in Azure.`,
    step(
      "Goes to the folder this script is in.",
      "So that every result is saved beside it.",
      'cd -- "$(dirname -- "$0")" || exit 1',
    ),
    step(
      "Stops az installing extensions by itself.",
      "Without this, a missing one may be added to your machine unasked.",
      "export AZURE_EXTENSION_USE_DYNAMIC_INSTALL=no",
    ),
    ...steps,
  ].join("\n\n")}\n`;

/** A page of results still to be fetched: the file it follows on from, the token from there, and its own file. */
export interface NextPage {
  readonly first: string;
  readonly after: string;
  readonly number: number;
  readonly token: string;
  readonly into: string;
}

/**
 * A skip token comes from a file, and ends up in a script that the user runs. Azure's are base64: nothing else is
 * let through, so none can end its quotes, be read by az as an option, or name a file for az to load (`@`).
 */
export const isSkipToken = (token: unknown): token is string =>
  typeof token === "string" && /^[A-Za-z0-9+/=_][A-Za-z0-9+/=_-]{0,16383}$/.test(token);

/**
 * Where a further page is saved. The name is different for each writing of the commands and each token, so that a
 * page left from before is never taken for one of these results, nor written over. FNV-1a.
 */
export const pageFile = (first: string, number: number, written: string, token: string): string => {
  let hash = 0x811c9dc5;
  for (const char of `${written} ${token}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return first.replace(/json$/, `${number}-${(hash >>> 0).toString(16).padStart(8, "0")}.json`);
};

/** The script that fetches only these pages, for results asked for with `options`. */
export const nextPageScript = (options: AzureCommandOptions, pages: readonly NextPage[]): string => {
  const commands = commandsFor(options);
  return scriptOf(
    pages.map(({ first, after, number, token, into }) => {
      const command = commands.find((one) => one.file === first);
      if (!command?.page || !isSkipToken(token))
        throw new ImportError(`plan.json doesn't fit ${first}. Write the commands again with --commands and --force.`);
      return step(
        `Page ${number}. ${command.comment[0]}`,
        `The results didn't all fit in ${after}. Skip it and only --partial draws the folder.`,
        command.page(token, into),
      );
    }),
  );
};

/** The script to read and run, the plan of what it asks for, and the files it will write. */
export const azureCommands = (
  options: AzureCommandOptions = {},
): {
  readonly script: string;
  readonly plan: string;
  readonly files: readonly string[];
} => {
  const commands = commandsFor(options);
  const script = scriptOf(commands.map(({ comment: [reads, use], command }) => step(reads, use, command)));
  const plan = {
    version: 1,
    written: new Date().toISOString(),
    ...(options.subscriptions?.length && { subscriptions: options.subscriptions }),
    // A fitting named here is drawn.
    ...(options.types?.length && { types: options.types }),
    ...(options.resourceGroups?.length && { resourceGroups: options.resourceGroups }),
    results: commands.map(({ file, asked }) => ({ file, ...asked })),
  };
  return {
    script,
    plan: `${JSON.stringify(plan, null, 2)}\n`,
    files: commands.map(({ file }) => file),
  };
};
