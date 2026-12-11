# ADR-006: TypeScript on Node.js 24 in a pnpm workspace

Status: accepted, 2026-12-11.

## Context

The scripts are about 3,050 lines of untyped `.mjs`, with ad hoc YAML and inline-field parsing in several of them and a 900-line `daily.mjs`. The core, CLI, MCP server, HTTP server and UI of [ADR-002](002-one-write-gateway.md) and [ADR-003](003-mcp-and-skills.md) need one language and one schema source. The other CedarLoom repositories (cedarloom, app, directory) use TypeScript and pnpm.

## Decision

| Layer | Choice |
|---|---|
| Language and runtime | TypeScript on Node.js 24 or later |
| Repository | pnpm workspace, release-please, Conventional Commits |
| Lint, format, test | biome, oxlint, knip, Vitest; Playwright and axe for the UI |
| Validation | zod, which also generates JSON Schema for MCP tool inputs |
| Markdown | `yaml` for front matter and a small hand-written line parser, tested by golden round-trip files |
| Index | `node:sqlite` with FTS5 in WAL mode; `better-sqlite3` only if a Node build lacks FTS5 |
| MCP | the official TypeScript SDK |
| HTTP and UI | Fastify with zod and OpenAPI; React, Mantine and TanStack Router, as in the CedarLoom app; Chart.js and Cytoscape.js |
| Git | the `git` CLI through `execFile` |

- Packages: `schema`, `core`, `index`, `cli`, `mcp`, `server`, `dashboard`, `ui` under `packages/` ([target-architecture.md §5.11](../architecture/target-architecture.md)).
- The CLI and MCP server publish to npm as `@cedarloom/second-brain`, run with `npx @cedarloom/second-brain`. Plugin installs stay unchanged.
- No container is required for the core. One is offered only for the optional HTTP server with Hermes on a home server.

## Consequences

- One language for core, CLI, MCP, server and UI, sharing the zod schemas.
- `node:sqlite` is a release candidate in Node 26 and stable in Node 27. Whether FTS5 is compiled in on every platform is open (Q2); a CI smoke test in phase 1 decides between `node:sqlite` and `better-sqlite3`.
- Vectors stay optional: a plain table with cosine in JavaScript, and sqlite-vec once it leaves alpha.
- Runtime dependencies stay few: `yaml`, `zod`, the MCP SDK, Fastify for the server only and the React stack for the UI only.

## Rejected options

- **Keep untyped `.mjs` scripts:** no shared schema between CLI, MCP and HTTP, and the parsing stays duplicated.
- **Python:** Hermes, Khoj and Basic Memory use it, but the org's tooling and the CedarLoom app are TypeScript; a second language would split the stack.
- **A full mdast stack for Markdown:** too heavy for a line grammar the project owns.
- **PostgreSQL, pgvector or a graph database:** a server to operate for one user ([ADR-001](001-vault-canonical.md)).
- **A git library:** the `git` CLI avoids a dependency.

## Sources

- [target-architecture.md](../architecture/target-architecture.md) §5.10, §5.11
- [migration-plan.md](../architecture/migration-plan.md) §2
- [research-and-comparison.md](../architecture/research-and-comparison.md) §3, §7
