/** Docker Compose, Kubernetes manifests, Helm charts and Kustomize overlays in, Mariner text out. */
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "mariner-js";
import { expect, onTestFinished, test } from "vitest";
import { importCompose, importKubernetes, importTerraform } from "../src/index.ts";

const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url));

const drawn = async (source: string) => {
  await parse(source);
  return source.split("\n").slice(1).join("\n");
};

const copyOf = async (name: string) => {
  const folder = await mkdtemp(join(tmpdir(), "mariner-importer-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  await cp(fixture(name), folder, { recursive: true });
  return folder;
};

const isInstalled = (program: string, ...args: string[]) => {
  try {
    execFileSync(program, args, { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};

test("a Compose stack: services on their networks, joined by what they use", async () => {
  const { source, record, notes } = await importCompose(fixture("stack"));
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "cloud users "Users"
    rack docker-host "Docker host" {
      subnet network-front "front" {
        proxy proxy "proxy" [icon: https://cdn.simpleicons.org/traefikproxy on top]
        container web "web ×2"
      }
      subnet network-back "back" {
        database db "db" [icon: https://cdn.simpleicons.org/postgresql on top]
        cache cache "cache" [icon: https://cdn.simpleicons.org/redis on top]
        container traces "traces" [icon: https://cdn.simpleicons.org/jaeger on top]
      }
      nas volume-data "data"
    }

    proxy --> web [id: link-proxy-web]
    users --> proxy : ":80" [id: link-users-proxy]
    web --- network-back [id: link-web-network-back]
    web --> db [id: link-web-db]
    web --> cache [id: link-web-cache]
    db --- volume-data [id: link-db-volume-data]
    "
  `);
  expect(notes.leftOut).toEqual(
    new Map([
      ["mounted folders", 1],
      ["telemetry links", 1],
    ]),
  );
  expect(notes.warnings).toEqual([expect.stringContaining("admin")]);
  expect(source + JSON.stringify([record, [...notes.leftOut], notes.warnings])).not.toContain("hunter2");
});

test("Compose profiles, chosen files and everything", async () => {
  const { source: debug } = await importCompose(fixture("stack"), { profiles: ["debug"] });
  expect(debug).toContain("admin --> db ");
  // Without the override the database is open to all.
  const { source: alone } = await importCompose(fixture("stack"), { files: ["compose.yaml"] });
  expect(alone).toContain('users --> db : ":5432"');
  const { source: all } = await importCompose(fixture("stack"), { all: true });
  expect(all).toContain('"/var/run/docker.sock"');
  expect(all).toContain("web --> traces ");
});

test("Compose stacks side by side, joined over a network they share", async () => {
  const { source } = await importCompose(fixture("stacks"));
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "cloud users "Users"
    zone root-blog "blog" {
      rack docker-host "Docker host" {
        subnet network-edge "edge (existing)" {
          container blog "blog" [icon: https://cdn.simpleicons.org/ghost on top]
        }
      }
    }
    zone root-proxy "proxy" [right-of: root-blog, gap: 12] {
      rack docker-host-2 "Docker host" {
        subnet network-edge-2 "edge" {
          proxy caddy "caddy" [icon: https://cdn.simpleicons.org/caddy on top]
        }
      }
    }

    caddy --> blog [id: link-caddy-blog]
    users --> caddy : ":443" [id: link-users-caddy]
    "
  `);
});

test("manifests: workloads in namespaces, and each way in", async () => {
  const { source, record, notes } = await importKubernetes(fixture("manifests"));
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "cloud users "Users"
    cluster cluster "Kubernetes cluster" {
      zone namespace-back "back" {
        database db "db" [icon: https://cdn.simpleicons.org/postgresql on top]
        container api "api ×N"
        nas volume-db-data "data"
      }
      zone namespace-shop "shop" {
        container web "web ×3"
        cache cache "cache" [icon: https://cdn.simpleicons.org/redis on top]
        load-balancer ingressroute-cache-admin "cache.example.com"
        load-balancer virtualservice-web "beta.example.com"
        load-balancer ingress-public "shop.example.com"
      }
      zone namespace-infra "infra" {
        load-balancer gateway-edge "edge"
      }
    }

    users --> gateway-edge [id: link-users-gateway-edge]
    gateway-edge --> api : "api :9000" [id: link-gateway-edge-api]
    users --> ingressroute-cache-admin [id: link-users-ingressroute-cache-admin]
    ingressroute-cache-admin --> cache : "cache :6379" [id: link-ingressroute-cache-admin-cache]
    users --> virtualservice-web [id: link-users-virtualservice-web]
    virtualservice-web --> web : "web :80" [id: link-virtualservice-web-web]
    users --> ingress-public [id: link-users-ingress-public]
    ingress-public --> web : "web :80" [id: link-ingress-public-web]
    users --> api : "api :9000" [id: link-users-api]
    db --- volume-db-data [id: link-db-volume-db-data]
    web --> db [id: link-web-db]
    web --> cache [id: link-web-cache]
    web --> api [id: link-web-api]
    "
  `);
  expect(Object.fromEntries(notes.leftOut)).toMatchInlineSnapshot(`
    {
      "ConfigMap": 1,
      "HorizontalPodAutoscaler": 1,
      "Job": 1,
      "Secret": 1,
      "Widget": 1,
    }
  `);
  expect(source + JSON.stringify(record)).not.toContain("hunter2");
  const { source: all } = await importKubernetes(fixture("manifests"), { all: true });
  await parse(all);
  expect(all).toContain('"settings\\nConfig map"');
  expect(all).not.toContain("hunter2");
});

test("importing again keeps the author's changes and takes in the code's", async () => {
  const stack = await copyOf("stack");
  const first = await importCompose(stack);
  expect((await importCompose(stack, {}, first)).source).toBe(first.source);
  const edited = first.source.replace('cache "cache"', 'cache "Sessions"').replace(/^.*volume-data.*\n/gm, "");
  const file = join(stack, "compose.yaml");
  await writeFile(
    file,
    (await readFile(file, "utf8")).replace("  traces:\n", "  queue:\n    image: rabbitmq\n  traces:\n"),
  );
  const { source, changes } = await importCompose(stack, {}, { source: edited, record: first.record });
  await parse(source);
  expect(source).toContain('cache "Sessions"');
  expect(source).toContain('queue queue "queue"');
  expect(changes.kept).toEqual(["data"]);

  const manifests = await copyOf("manifests");
  const cluster = await importKubernetes(manifests);
  expect((await importKubernetes(manifests, {}, cluster)).source).toBe(cluster.source);
  await rm(join(manifests, "back.yaml"));
  const { source: less } = await importKubernetes(manifests, {}, cluster);
  await parse(less);
  expect(less).not.toContain("statefulset");
  expect(less).not.toContain("postgresql");
});

test("a diagram is only updated by the type of import that made it", async () => {
  const first = await importCompose(fixture("stack"));
  await expect(importKubernetes(fixture("manifests"), {}, first)).rejects.toThrow("made from compose");
  await expect(importTerraform(fixture("web-app"), {}, first)).rejects.toThrow("made from compose");
});

test("broken YAML stops the import, without showing what is in it", async () => {
  const stack = await copyOf("stack");
  await writeFile(join(stack, "compose.override.yaml"), 'services:\n  db: "hunter2\n');
  const error: unknown = await importCompose(stack).catch((one: unknown) => one);
  expect(String(error)).toMatch(/compose\.override\.yaml:\d+ isn't valid YAML/);
  expect(String(error)).not.toContain("hunter2");
});

test.skipIf(!isInstalled("helm", "version"))("a Helm chart, with its values", async () => {
  const { source, record, notes } = await importKubernetes(fixture("chart"), {
    valueFiles: [fixture("chart/production.yaml")],
    namespace: "shop",
  });
  expect(await drawn(source)).toMatchInlineSnapshot(`
    "cluster cluster "Kubernetes cluster" {
      zone namespace-shop "shop" {
        proxy shop-web "shop-web ×4" [icon: https://cdn.simpleicons.org/nginx on top]
      }
    }
    "
  `);
  expect(notes.leftOut).toEqual(new Map([["Helm hooks", 1]]));
  expect(source + JSON.stringify(record)).not.toContain("hunter2");
  const { source: set } = await importKubernetes(fixture("chart"), { set: ["replicas=2"] });
  expect(set).toContain("×2");

  const folder = await copyOf("chart");
  const about = join(folder, "shop", "Chart.yaml");
  const needs = "dependencies: [{ name: other, version: 1.0.0, repository: 'https://example.com' }]\n";
  await writeFile(about, (await readFile(about, "utf8")) + needs);
  await expect(importKubernetes(folder)).rejects.toThrow("helm dependency update");
});

test.skipIf(!isInstalled("kubectl", "version", "--client"))(
  "Kustomize overlays, and not the base they share",
  async () => {
    const { source } = await importKubernetes(fixture("overlays"));
    expect(await drawn(source)).toMatchInlineSnapshot(`
      "zone root-dev "dev" {
        cluster cluster "Kubernetes cluster" {
          zone namespace-dev "dev" {
            container app "app"
          }
        }
      }
      zone root-prod "prod" [right-of: root-dev, gap: 12] {
        cluster cluster-2 "Kubernetes cluster" {
          zone namespace-prod "prod" {
            container app-2 "app ×3"
          }
        }
      }
      "
    `);
    const { source: one } = await importKubernetes(fixture("overlays"), { roots: ["prod"] });
    expect(one).not.toContain("root-");
    await expect(importKubernetes(fixture("remote"))).rejects.toThrow("would have to be downloaded");
  },
);

test("a second project beside the first leaves the author's changes to the first alone", async () => {
  const folder = await copyOf("stacks");
  await rm(join(folder, "blog"), { recursive: true });
  const { source, record } = await importCompose(folder);
  const edited = source.replace('"caddy"', '"Front door"');
  expect(edited).not.toBe(source);

  await cp(join(fixture("stacks"), "blog"), join(folder, "blog"), { recursive: true });
  // Records were once written without the name of a root that was by itself.
  const old = JSON.parse(JSON.stringify(record).replaceAll("proxy//", "")) as typeof record;
  const again = await importCompose(folder, { roots: ["proxy"] }, { source: edited, record: old });
  expect(again.source).toBe(edited);
  expect(again.record).toEqual(record);

  const both = await importCompose(folder, {}, again);
  await drawn(both.source);
  expect(both.source).toContain('"Front door"');
  expect(both.changes.removed).toEqual([]);
});

test("manifests may be JSON", async () => {
  const folder = await copyOf("remote");
  await rm(join(folder, "kustomization.yaml"));
  const pod = { apiVersion: "v1", kind: "Pod", metadata: { name: "one" }, spec: { containers: [{ image: "redis" }] } };
  await writeFile(join(folder, "one.json"), JSON.stringify(pod));
  const list = { apiVersion: "v1", kind: "List", items: [{ ...pod, metadata: { name: "two" } }] };
  await writeFile(join(folder, "two.json"), JSON.stringify(list, null, "\t"));
  await writeFile(join(folder, "package.json"), JSON.stringify({ name: "neither" }));
  const { source } = await importKubernetes(folder);
  expect(source).toContain('cache one "one"');
  expect(source).toContain('cache two "two"');
});

test("a new image brings its own icon, unless the author chose one", async () => {
  const folder = await copyOf("stacks");
  const use = (image: string) => writeFile(join(folder, "compose.yaml"), `services:\n  db:\n    image: ${image}\n`);
  const options = { roots: ["."] };
  const icons = (source: string) => [...source.matchAll(/simpleicons\.org\/(\w+)/g)].map(([, icon]) => icon);
  await use("postgres");
  const first = await importCompose(folder, options);
  await use("mysql");
  const second = await importCompose(folder, options, first);
  expect(icons(second.source)).toEqual(["mysql"]);
  await use("redis");
  expect(icons((await importCompose(folder, options, second)).source)).toEqual(["redis"]);
  const chosen = { ...second, source: second.source.replace("org/mysql", "org/percona") };
  expect(icons((await importCompose(folder, options, chosen)).source)).toEqual(["percona"]);
});

test.runIf(isInstalled("kubectl", "version", "--client"))(
  "loose manifests below a kustomization are a root of their own",
  async () => {
    const folder = await copyOf("remote");
    const pod = (image: string) =>
      `apiVersion: v1\nkind: Pod\nmetadata:\n  name: same\nspec:\n  containers:\n    - image: ${image}\n`;
    await writeFile(join(folder, "kustomization.yaml"), "resources: [pod.yaml]\n");
    await writeFile(join(folder, "pod.yaml"), pod("redis"));
    await mkdir(join(folder, "more"));
    await writeFile(join(folder, "more", "pod.yaml"), pod("postgres"));
    const { source } = await importKubernetes(folder);
    await parse(source);
    expect(source).toContain('"Other manifests"');
    expect(source).toMatch(/cache \S+ "same"/);
    expect(source).toMatch(/database \S+ "same"/);
  },
);
