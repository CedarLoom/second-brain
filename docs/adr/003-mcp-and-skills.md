# ADR-003: MCP and Agent Skills are the agent interface

Status: accepted, 2026-12-11.

## Context

second-brain runs as a plugin on four hosts (Claude Code, Codex, Antigravity, Copilot CLI), each with its own manifest and hook file. Agents reach the knowledge by reading and editing files, with unrestricted access to the vault. Other agents (OpenCode, Cursor, Hermes) need the same knowledge without per-host code.

## Decision

- One tool set is exposed three ways: `sb` CLI subcommands, tools of a local MCP server, and HTTP routes. All three call the same core ([ADR-002](002-one-write-gateway.md)).
- The MCP server follows spec revision 2026-07-28 through the official TypeScript SDK, over stdio locally and Streamable HTTP for a remote client.
- Scope is fixed per launch: `sb mcp --scope read|propose|write|admin`. Each host's MCP config grants only what it needs. Streamable HTTP requires a per-client bearer token mapped to a scope, bound to localhost or a private network.
- Every workflow ships as an Agent Skill (folder with `SKILL.md`). One canonical set lives in `skills/`; skills call tools instead of editing files. Host packaging is generated.
- Host adapters under `hosts/` stay thin: manifests, hook JSON, MCP config snippets and the guard hook.
- Search results return id, note, line and source, so answers cite the record.

## Consequences

- Any agent gets the same behavior: Hermes, Claude Code and Codex hit the same tools within their scopes.
- A scope limits which tools an agent calls, not what it says. An injected instruction can still make a read-scoped agent send permitted vault text to chat; no control for that is designed yet (Q7 in target-architecture.md §5.15).
- Skill evals test judgement; formatting assertions move to unit tests.
- Packs keep switching what is filed; their fields and headings move into the zod schema.

## Rejected options

- **Per-host logic for each agent:** multiplies code with every new host; the hook core (since CedarLoom/second-brain#158) already moved hooks the other way.
- **Agents read files directly** (status quo): no citations by id, no scopes, no audit.
- **OAuth for MCP now:** needed only if the server is ever exposed beyond a private network; left open.
- **Hermes native skills as the only format:** the same `SKILL.md` shape is readable by Hermes through `skills.external_dirs`, so the open format covers it.

## Sources

- [target-architecture.md](../architecture/target-architecture.md) §5.5, §5.6, §5.7
- [research-and-comparison.md](../architecture/research-and-comparison.md) §4
- [data-model.md](../architecture/data-model.md) §8
