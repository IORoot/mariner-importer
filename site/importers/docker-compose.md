# Docker Compose

Draws the services of a Compose project on their networks, with their volumes, joined by what they use.

<<< @/examples/out/compose.sh

<Diagram name="compose" label="A web server and an API on a network called front, and a worker, a database, a cache and a telemetry collector on one called back" />

:::: details The Compose file for this diagram
::: code-group
<<< @/examples/compose/shop/compose.yaml
<<< @/examples/compose/shop/.env{ini}
:::
::::

::: details The diagram as text
<<< @/examples/out/compose.mariner{mariner}
:::

It says what it drew and what it left out:

<<< @/examples/out/compose.txt{txt}

Docker isn't used, and doesn't need to be installed.

## The folder to give it

Give it the folder with the Compose file:

```sh
mariner-import compose ./app -o app.mariner
```

It looks for `compose.yaml`, `compose.yml`, `docker-compose.yml` and `docker-compose.yaml`, in that order, and uses the first. An override file beside it, such as `compose.override.yaml`, is put over it, as Compose does.

Or give it a parent folder. Every folder inside with a Compose file is a [root](/learn/what-an-import-is#root), and they are [drawn side by side](#several-projects). Folders called `node_modules` or `vendor`, and those starting with a dot, are skipped.

You can also give it one file:

```sh
mariner-import compose ./app/compose.staging.yaml -o staging.mariner
```

Then only that file is used, without any override.

## Options

These are only for Compose. [The other options](/reference/command#every-import-type) work with every importer.

### `--file` {#file}

Uses the files you name, in place of the standard ones. The short form is `-f`. It can be given more than once, and each file is put over the one before.

```sh
mariner-import compose ./app -f compose.yaml -f compose.production.yaml -o app.mariner
```

The path is from the folder being imported. The standard override file is used only if you name it too.

It can't be used with [`--root`](/reference/command#root): `--file` describes one project, and `--root` chooses between several.

### `--profile` {#profile}

Includes the services behind a profile. It can be given more than once.

Services with a `profiles` setting aren't drawn unless you ask, as they wouldn't be started. The summary names them. Here, `adminer` is behind a profile called `debug`:

<<< @/examples/out/compose-profile.sh

To include every profile, give a star, in quotes so that the shell leaves it alone:

```sh
mariner-import compose ./app --profile '*' -o app.mariner
```

`COMPOSE_PROFILES` in the project's `.env` file works too.

### `--all-links` with Compose {#all-links}

Draws the telemetry links. In the project above, the API and the worker both have an `OTEL_EXPORTER_OTLP_ENDPOINT`. By default the summary only counts those two.

<<< @/examples/out/compose-all-links.sh

A telemetry setting is one that starts with `OTEL_`, `OTLP_`, `JAEGER_`, `ZIPKIN_`, `SENTRY_`, `STATSD_` or `DD_`.

### `--all` with Compose {#all}

Draws folders and files mounted from the machine, such as `./nginx.conf`, and every link.

<<< @/examples/out/compose-all.sh

## What is drawn {#drawn}

| In Compose | In the diagram |
|---|---|
| the project | a rack called `Docker host` |
| a network that a service is on | a platform on the host |
| a service | an object on its first network |
| the other networks of a service | a plain link from it to each |
| a service with no network | the project's `default` network |
| `network_mode: host` or `none` | the service stands on the host itself |
| `network_mode: service:other` | the service stands where the other does, joined to it |
| `external: true` on a network | the network, with `(existing)` after its name |
| `deploy.replicas` or `scale` | a number after the name: `worker ×3` |
| a named volume | a volume on the host, joined to the services that mount it |
| a published port | a link from `Users`, labelled with the port |

The image decides the type and icon of a service. `postgres:18` is a database, whoever publishes it. [Container images](/reference/container-images) lists those it knows. Every other image is a container.

### What is joined

| A link comes from | For example |
|---|---|
| a setting in `environment` or an `env_file` | `DATABASE_URL: postgres://db:5432/shop` |
| the `command` or `entrypoint` | `--redis=cache:6379` |
| `links` | `links: [db]` |
| `depends_on` | `depends_on: [api]` |

A setting shows which way the calls go, so it wins over `depends_on` if the two disagree. Services can be named by their `container_name`, `hostname` or network alias too.

A name on its own, such as `db`, counts only in a setting that sounds like an address: `DB_HOST` or `REDIS_URL`, but not `DB_NAME`. Settings for passwords, tokens and image versions are never used.

### Users

A port that is published is a way in, so it has a link from `Users`. A port published only to the machine itself, as `127.0.0.1:8081:8080`, isn't. Neither is one that is only under `expose`.

## What is read

The files are put together as `docker compose up` would, including `include`, `extends`, anchors, `!reset` and `!override`.

Variables such as `${WEB_PORT}` are filled in from the `.env` file beside the Compose file. **Variables set only in your shell aren't used**, so that the same files always give the same diagram. A variable with no value and no default is empty. `COMPOSE_FILE` in `.env` is followed too.

## Several projects {#several-projects}

<<< @/examples/out/compose-stacks.sh

<Diagram name="compose-stacks" label="Two zones, blog and proxy. Users reach the proxy, and the blog is joined to it" />

:::: details The two Compose files
::: code-group
<<< @/examples/compose/stacks/blog/compose.yaml [blog/compose.yaml]
<<< @/examples/compose/stacks/proxy/compose.yaml [proxy/compose.yaml]
:::
::::

Two projects are joined only if they share a network by its real name, through `external` or `name`, and a setting in one names a service in the other. Two projects that each have a service called `db` aren't mixed up.

To draw one of them:

<<< @/examples/out/compose-root.sh

## What it can and can't do {#limits}

| It can | It can't |
|---|---|
| merge files, profiles and `.env` as Compose does | read variables from your shell |
| draw services that are built, not pulled | look in a `Dockerfile` or an image |
| find an address in settings and commands | find one in a program's code, or in a mounted configuration file |
| see that a port is published | read the routes in Traefik labels or an nginx file |
| draw a project for Docker Swarm as a project | draw the Swarm's machines, or Swarm configs and secrets |
| draw what the files say | show which containers are running |

If a proxy finds its services through labels or its own file, the link from the proxy isn't drawn. Add it to the diagram by hand, and it [stays](/learn/keeping-up-to-date#your-changes).
