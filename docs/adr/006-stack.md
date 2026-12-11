# ADR-006: TypeScript on Node.js 26 in a pnpm workspace

Status: accepted, 2026-12-11.

## Context

The scripts are about 3,050 lines of untyped `.mjs`, with ad hoc YAML and inline-field parsing in several of them and a 900-line `daily.mjs`. The core, CLI, MCP server, HTTP server and UI of [ADR-002](002-one-write-gateway.md) and [ADR-003](003-mcp-and-skills.md) need one language and one schema source. The LandinHaus handbook decides the stack shared across repositories; this ADR records only what second-brain adds to it or departs from.

## Decision

These handbook decisions own the shared stack, and second-brain follows them except where the table below departs:

- [0001 TypeScript on Node.js](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0001-typescript-on-node.md)
- [0002 pnpm workspaces](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0002-pnpm-workspaces.md)
- [0004 TanStack Router and Start](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0004-tanstack-router-and-start.md) and [0005 Mantine and Lucide](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0005-mantine-and-lucide.md), for the UI
- [0007 Fastify and zod](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0007-fastify-and-zod.md), whose JSON Schema output also types the MCP tool inputs
- [0011 Vitest, Playwright and axe](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0011-vitest-playwright-axe.md)
- [0012 Oxlint and Biome](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0012-oxlint-and-biome.md)
- [0014 Dev containers](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0014-dev-containers.md), for development and tests
- [0015 Shared CI workflows](https://github.com/LandinHaus/handbook/blob/main/docs/decisions/0015-shared-ci-workflows.md)

second-brain's own choices:

| Layer | Choice |
|---|---|
| Runtime floor | Node.js 26 or later for every package, the plugin scripts and the npm CLI included: a departure from 0001 |
| Markdown | `yaml` for front matter and a small hand-written line parser, tested by golden round-trip files |
| Index | `node:sqlite` with FTS5 in WAL mode; `better-sqlite3` only if a Node build lacks FTS5 |
| MCP | the official TypeScript SDK |
| Charts and graphs | Chart.js and Cytoscape.js |
| Git | the `git` CLI through `execFile` |

- Runtime floor: 0001 requires a package that runs on its users' machines, such as the plugin or the CLI, to support every Node.js LTS line its users' tools still support, with CI on the oldest and newest. second-brain departs from that: one Node line keeps CI to one job, and the index plans on `node:sqlite`, a release candidate only from Node 26. If the CI smoke test (Q2) picks `better-sqlite3`, this departure is reopened.
- Packages: `schema`, `core`, `index`, `cli`, `mcp`, `server`, `dashboard`, `ui` under `packages/` ([target-architecture.md §5.11](../architecture/target-architecture.md)).
- The CLI and MCP server publish to npm as `@cedarloom/second-brain`, run with `npx @cedarloom/second-brain`. Plugin installs stay unchanged.
- Users need no container for the core. One is offered only for the optional HTTP server with Hermes on a home server.

## Consequences

- One language for core, CLI, MCP, server and UI, sharing the zod schemas.
- The plugin and the CLI no longer support Node.js 24, and CI no longer tests it.
- `node:sqlite` is a release candidate in Node 26 and stable in Node 27. Whether FTS5 is compiled in on every platform is open (Q2); a CI smoke test in phase 1 decides between `node:sqlite` and `better-sqlite3`.
- Vectors stay optional: a plain table with cosine in JavaScript, and sqlite-vec once it leaves alpha.
- Runtime dependencies stay few: `yaml`, `zod`, the MCP SDK, Fastify for the server only and the React stack for the UI only.

## Rejected options

- **Keep untyped `.mjs` scripts:** no shared schema between CLI, MCP and HTTP, and the parsing stays duplicated.
- **Node.js 24 as the floor for the plugin and the CLI:** `node:sqlite` is not a release candidate there, and a second Node line doubles CI.
- **Python:** Hermes, Khoj and Basic Memory use it, but the org's tooling and the CedarLoom app are TypeScript; a second language would split the stack.
- **A full mdast stack for Markdown:** too heavy for a line grammar the project owns.
- **PostgreSQL, pgvector or a graph database:** a server to operate for one user ([ADR-001](001-vault-canonical.md)).
- **A git library:** the `git` CLI avoids a dependency.

## Sources

- [target-architecture.md](../architecture/target-architecture.md) §5.10, §5.11
- [migration-plan.md](../architecture/migration-plan.md) §2
- [research-and-comparison.md](../architecture/research-and-comparison.md) §3, §7
