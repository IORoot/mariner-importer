/** A folder of Terraform in, Mariner text out. */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "mariner-js";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { run } from "../src/cli.ts";
import { importTerraform } from "../src/index.ts";

const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

/** The Source without its opening comment, once Mariner itself has laid it out. */
const drawn = async (source: string) => {
  await parse(source);
  return source.split("\n").slice(1).join("\n");
};

test("a web app: nested by network, joined by what it uses, plain shapes for what Mariner lacks", async () => {
  const { source, record, notes } = await importTerraform(fixture("web-app"));
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "azure-subscription subscription "Azure subscription" {
      azure-resource-group resource-group-main "rg-shop" {
        azure-vnet vnet-network-this "vnet" {
          azure-subnet subnet-network-this-apps "apps" {
            azure-app-service app-service-api "shop-api"
          }
          azure-subnet subnet-network-this-data "data" {
            azure-private-endpoint private-endpoint-vault "vault-endpoint"
          }
        }
        azure-key-vault key-vault-main "Key vault"
        rectangle mysql_flexible_server-orders "orders\\nMySQL flexible server" [icon: https://cdn.simpleicons.org/mysql on top]
      }
    }

    app-service-api --> mysql_flexible_server-orders [id: link-app-service-api-mysql_flexible_server-orders]
    app-service-api --> key-vault-main [id: link-app-service-api-key-vault-main]
    private-endpoint-vault --> key-vault-main [id: link-private-endpoint-vault-key-vault-main]
    "
  `);
  expect(notes.plain).toEqual(new Map([["azurerm_mysql_flexible_server", 1]]));
  expect(notes.leftOut).toEqual(new Map([["azurerm_key_vault_secret", 1]]));
  // The sensitive variable names the vault, and must not get out.
  expect(source + JSON.stringify(record)).not.toContain("hunter2");
});

test("several roots side by side, joined only where one certainly uses the other", async () => {
  const { source } = await importTerraform(fixture("several"), { allLinks: true });
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "zone root-app "app" {
      azure-subscription subscription "Azure subscription" {
        azure-resource-group resource-group-app "rg-app" {
          azure-key-vault key-vault-own "own"
          azure-aks aks-app "app"
        }
        azure-resource-group resource-group-rg-elsewhere "rg-elsewhere (existing)" {
          azure-key-vault key-vault-shared "shared (existing)"
        }
      }
    }
    zone root-network "network" [right-of: root-app, gap: 12] {
      azure-subscription subscription-2 "Azure subscription" {
        azure-resource-group resource-group-net "rg-net" {
          azure-vnet vnet-hub "hub" {
            azure-subnet subnet-guarded-jobs "jobs"
            azure-subnet subnet-guarded-tools "tools"
            azure-subnet subnet-apps "apps"
          }
          azure-container-registry container-registry-images "images"
          azure-nsg nsg-guard "guard"
          azure-dns dns-vaults "privatelink.vaultcore.azure.net"
        }
      }
    }

    aks-app --> key-vault-own [id: link-aks-app-key-vault-own]
    aks-app --- subnet-apps [id: link-aks-app-subnet-apps]
    aks-app --> container-registry-images : AcrPull [id: link-aks-app-container-registry-images]
    aks-app --> key-vault-shared : Key Vault Secrets User [id: link-aks-app-key-vault-shared]
    dns-vaults --- vnet-hub [id: link-dns-vaults-vnet-hub]
    nsg-guard --- subnet-guarded-jobs [id: link-nsg-guard-subnet-guarded-jobs]
    nsg-guard --- subnet-guarded-tools [id: link-nsg-guard-subnet-guarded-tools]
    "
  `);
  const { source: one } = await importTerraform(fixture("several"), { roots: ["network"] });
  expect(one).not.toContain("zone");
});

test("permission, security group and private DNS links are counted, not drawn, unless asked for", async () => {
  const { source, notes } = await importTerraform(fixture("several"));
  await parse(source);
  expect(source.split("\n").filter((line) => line.includes("[id: link-"))).toMatchInlineSnapshot(`
    [
      "aks-app --- subnet-apps [id: link-aks-app-subnet-apps]",
    ]
  `);
  expect(notes.leftOut.get("permission links")).toBe(3);
  expect(notes.leftOut.get("security group links")).toBe(2);
  expect(notes.leftOut.get("private DNS links")).toBe(1);
  expect(source).not.toMatch(/ssh/i);
  // It was only there to be given a permission.
  expect(source).not.toContain("shared (existing)");
  const { source: all } = await importTerraform(fixture("several"), { all: true });
  expect(all).toContain("AcrPull");
});

test("repeated things are drawn once, with how many there are if that is known", async () => {
  const { source } = await importTerraform(fixture("repeats"));
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "azure-subscription subscription "Azure subscription" {
      azure-resource-group resource-group-main "rg" {
        azure-redis redis-optional "cache"
        azure-service-bus service-bus-regional "regional ×N"
        azure-storage-account storage-account-logs "logs ×3"
      }
    }
    "
  `);
  const { source: told } = await importTerraform(fixture("repeats"), {
    vars: { regions: '["uk", "us"]', with_cache: "false" },
  });
  expect(told).toContain('"regional ×2"');
  expect(told).not.toContain("cache");
});

test("importing again keeps the author's changes and takes in Terraform's", async () => {
  const first = await importTerraform(fixture("web-app"));
  const same = await importTerraform(fixture("web-app"), {}, first);
  expect(same.source).toBe(first.source);
  expect(same.record).toEqual(first.record);

  const edited = first.source
    // Relabelled, coloured and moved.
    .replace(/^(\s*)azure-vnet (\S+) "vnet"/m, '$1azure-vnet $2 "Shop network" [color: #2255cc]')
    // Given another id, everywhere.
    .replaceAll(/(?<![\w-])app-service-api(?![\w-])/g, "api")
    // Deleted.
    .replace(/^.*azure-private-endpoint.*\n/m, "")
    .replace(/^vault-endpoint .*\n|^private-endpoint-vault .*\n/m, "")
    // Added by hand, one of them beside something Terraform is about to lose.
    .replace(/^(\s*)rectangle (\S+) .*$/m, "$&\n$1server jump-box [right-of: $2, gap: 4]")
    .concat("%% My own note.\ncloud users\nusers --> api : HTTPS\n");
  const after = await importTerraform(fixture("after"), {}, { source: edited, record: first.record });
  expect(await drawn(after.source)).toMatchInlineSnapshot(`
    "azure-subscription subscription "Azure subscription" {
      azure-resource-group resource-group-main "rg-shop" {
        azure-vnet vnet-network-this "Shop network" [color: #2255cc] {
          azure-subnet subnet-network-this-apps "apps" {
            azure-app-service api "shop-api-v2"
          }
          azure-subnet subnet-network-this-data "data" {
          }
        }
        azure-key-vault key-vault-main "vault"
        server jump-box
        azure-redis redis-sessions "sessions"
      }
    }

    api --> key-vault-main [id: link-app-service-api-key-vault-main]
    %% My own note.
    cloud users
    users --> api : HTTPS
    api --> redis-sessions [id: link-api-redis-sessions]
    "
  `);
  expect(after.changes).toMatchInlineSnapshot(`
    {
      "added": [
        "sessions",
        "api --> redis-sessions",
      ],
      "changed": [
        "vault",
        "shop-api-v2",
      ],
      "kept": [
        "vault-endpoint",
      ],
      "removed": [
        "orders MySQL flexible server",
      ],
    }
  `);
  const settled = await importTerraform(fixture("after"), {}, after);
  expect(settled.source).toBe(after.source);
});

test("what is written by hand in a Platform outlives it", async () => {
  const first = await importTerraform(fixture("several"), { allLinks: true });
  const edited = first.source.replace(/^(\s*)azure-container-registry .*$/m, "$&\n$1server mine");
  const { source } = await importTerraform(
    fixture("several"),
    { roots: ["app"], allLinks: true },
    { source: edited, record: first.record },
  );
  await parse(source);
  expect(source).toMatch(/^server mine$/m);
  // The app still uses what was in it, so that is now something that exists elsewhere.
  expect(source).not.toContain('"rg-net"');
  expect(source).toContain('"rg-net (existing)"');
});

let folder: string;
let output: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "mariner-importer-"));
  output = join(folder, "out.mariner");
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(folder, { recursive: true });
});

test("the command won't replace a diagram it didn't make, or write anything from broken Terraform", async () => {
  await writeFile(output, "server mine\n");
  await expect(run(["terraform", fixture("web-app"), "-o", output])).rejects.toThrow("--force");
  await expect(run(["terraform", fixture("broken"), "-o", output, "--force"])).rejects.toThrow(/broken\/main\.tf/);
  expect(await run(["terraform", fixture("web-app"), "-o", output, "--force", "--dry-run"])).toBe(0);
  expect(await readFile(output, "utf8")).toBe("server mine\n");

  await run(["terraform", fixture("web-app"), "-o", output, "--force", "--var", "name=other"]);
  await run(["terraform", fixture("web-app"), "-o", output, "--var", "name=another"]);
  expect(await readFile(output, "utf8")).toContain('"another-api"');
});

test("the command refuses an option that is for another type, and a type it doesn't know", async () => {
  await expect(run(["compose", fixture("stack"), "--var", "a=b"])).rejects.toThrow("--var is only for terraform");
  await expect(run(["pulumi", fixture("stack")])).rejects.toThrow("can't be imported");
  await run(["compose", fixture("stack"), "-o", output, "--profile", "debug"]);
  expect(await readFile(output, "utf8")).toContain("admin --> db ");
});

test("a file may be given in place of a folder, except for Terraform", async () => {
  await run(["compose", `${fixture("stack")}/compose.yaml`, "-o", output]);
  expect(await readFile(output, "utf8")).toContain('users --> db : ":5432"');
  await run(["kubernetes", fixture("manifests"), "--root", "web.yaml", "-o", output, "--force"]);
  expect(await readFile(output, "utf8")).not.toContain("zone root-");
  await expect(run(["terraform", `${fixture("web-app")}/main.tf`])).rejects.toThrow("There is no folder at");
});
