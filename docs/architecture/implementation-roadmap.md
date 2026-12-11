# Implementation roadmap

Sizes: S ≤ 1 day, M 2–4 days, L 1–2 weeks of agent-assisted work for one maintainer. Phases are sequential unless marked parallel. Each phase ends in a release that a user can install.

```
P0 decisions ─▶ P1 monorepo+schema+read ─▶ P2 write gateway+CLI ─▶ P3 index+search ─▶ P4 MCP+guard
                                                                         │                  │
                                                                         ├──▶ P6 UI (optional, parallel after P3)
                                                                         │                  ▼
                                                                         └──────────▶ P5 career merge ─▶ P7 Hermes ─▶ P8 research+maintenance+semantic
```

## P0. Decisions and freeze (S–M)

Deliverables
- ADR-001 vault canonical, index derived; ADR-002 single write gateway; ADR-003 MCP + skills as the agent interface; ADR-004 Hermes optional; ADR-005 track-record merged, distributed generated; ADR-006 TypeScript/Node/pnpm stack.
- Backlog disposition applied, new issues filed.

Acceptance
- ADRs merged under `docs/adr/`. Every open issue labelled keep/modify/close/replace.

## P1. Monorepo, schema and read path (L)

Deliverables
- pnpm workspace with `packages/schema`, `packages/core`, org CI (biome, oxlint, knip, vitest, actionlint, zizmor, REUSE).
- zod schema for notes, sections, line records, config; JSON Schema export.
- Parser/serializer for front matter, headings, task lines, inline fields, block ids, source suffixes.
- Golden vaults from existing fixtures (second-brain skill evals, track-record eval seeds converted).
- CI matrix smoke test: `node:sqlite` with FTS5 on Linux, macOS, Windows (Q2).

Acceptance
- Round-trip parse → serialize is byte-identical on every golden vault file.
- `sb validate <vault>` reports the same findings as today's `health.mjs` on the fixture vault (parity test).
- FTS5 decision recorded (node:sqlite or better-sqlite3).

## P2. Write gateway and CLI (L)

Depends on P1.

Deliverables
- Core write operations for every record type in data-model.md §8, with: lock file, mtime check, rules screen on new text, people consent check, roles-mode rewrite, duplicate check, block id, `(source: …)` enforcement, audit append, git commit per batch, typed events.
- `preview` + `confirmation_token` for supersede, tick-on-behalf, forget, health fixes.
- `sb` CLI exposing all operations with `--json`; `sb doctor` prints scheduler lines.
- Port `vault.mjs`, `rules.mjs`, `health.mjs`, deterministic parts of `daily.mjs`, `obsidian.mjs`, `tools.mjs`; switch `hooks/core.mjs` and `scripts/dashboard.mjs` from `scripts/vault.mjs` to `packages/core`; delete the ported scripts. `scripts/dashboard.mjs` stays until P3 replaces it.
- Skills (daily, weekly, ingest, ask, employer, templates, setup) rewritten to call `sb`.
- Obsidian spike (Q4): Tasks plugin keeps `^id` on tick.

Acceptance
- A write that matches a `Skip line:` rule is refused with the rule heading, from CLI and from skills.
- Two concurrent `sb task add` processes never lose a line (stress test, 1,000 writes).
- Every agent write produces exactly one audit entry and appears in one git commit.
- Existing skill evals pass at least at their previous rate.
- Session-start and session-end hooks load and run on every supported host with the ported core (hook tests).
- The daily run and the dashboard command still write the dashboard (dashboard tests).

## P3. Index and retrieval (M–L)

Depends on P2 (can start after P1 for the read side).

Deliverables
- `packages/index`: schema + migrations, full rebuild, incremental sync by mtime/hash and by core events.
- `sb search`, `sb get`, `sb related`, `sb timeline`, `sb open`, `sb brief`.
- `ask` skill switched to search/get with mandatory citations.
- Dashboard generator reads the index (output parity with today's page); the daily run and the dashboard command switch to it; delete `scripts/dashboard.mjs` and the `scripts/` folder.

Acceptance
- Rebuild of a 5,000-note synthetic vault < 10 s on a laptop; incremental update < 200 ms per changed file.
- Deleting `index.sqlite` and rebuilding yields identical query results (snapshot test).
- `ask` eval: every claim cites `note:line ^id`; "no answer" case still answered correctly.

## P4. MCP server, scopes, guard (M)

Depends on P3.

Deliverables
- `packages/mcp`: tools generated from schema; stdio and Streamable HTTP; spec 2026-07-28; scopes `read|propose|write|admin`; per-client tokens for HTTP; kind filters.
- `hosts/*`: Claude Code, Codex, Antigravity, Copilot CLI, OpenCode, Cursor manifests generated from one source, each written to the path its host reads (Copilot CLI: `.github/plugin/plugin.json` with its `hooks` field naming `hooks/copilot.json`); session hooks via hook core; **vault write guard** (`PreToolUse` deny on vault paths) where the host supports deny hooks.
- `sb mcp config <host>` prints the snippet for each host.

Acceptance
- MCP contract tests: every tool's input/output validates against its JSON Schema.
- A `propose`-scoped client cannot create a task outside `inbox/` (test).
- In Claude Code, `Write` to a vault file is denied with a message naming the MCP tool; Obsidian edits unaffected.
- One recorded real session per supported host (Claude Code, Codex, Antigravity, Copilot CLI) passes the capture → search flow (CedarLoom's host-support rule).
- `Write` guard limit documented: a shell command can still write into the vault; the guard steers agents to the tools and is not a security boundary.

## P5. Career merge (L)

Depends on P2 (write) and P3 (queries); parallel with P4.

Deliverables
- Schema extension (type, part, said, asked, answer, goal, criteria repeatable, review dates/levels/scale in goals.md).
- `sb import track-record` (M2–M5 in migration-plan.md) with dry run.
- `skills/career` with the eight modes over tools; honesty rules carried over verbatim; career outputs render roles, never names.
- `evidence_report` query (per criterion: wins, with/without effect, last date, gaps) used by `next`, `case`, `challenge` and the dashboard Review view.
- Release workflow publishing the generated track-record distribution; track-record README rewritten.
- `employer` and `career criteria` unified: one criteria writer.

Acceptance
- Importing each track-record eval seed and running the converted evals gives the same pass/fail as before the merge.
- No file is written under `~/track-record/` by any mode (test with a read-only home dir).
- `brag 2026-Q3` output equals a pure query over vault lines (no extra store).

## P6. UI layer (optional, L; parallel after P3)

Deliverables
- `packages/server`: Fastify read API + write-back routes (`PATCH task state`, `POST commitment complete`, `POST achievement`), same scopes, localhost-only by default, token required.
- `packages/ui`: views
  - **Home**: today, late items, attention list (port of dashboard Home).
  - **Kanban**: tasks by state and commitments (owe / wait) with drag-and-drop write-back; project and person filters.
  - **Entity page**: a project or person with its open items, decisions, wins, meetings, related entities, timeline.
  - **Graph**: Cytoscape.js view of projects, people, orgs, goals, criteria; filters by kind and period; click-through to entity pages; share mode hides names.
  - **Timeline**: decisions, meetings, wins, log by month.
  - **Review**: evidence per criterion, gaps, missing effects. Needs P5's career schema and `evidence_report`; ships in the first P6 release after P5.
  - **Search**: one box over the index with facets.
- Static dashboard kept for zero-install use.
- CedarLoom app route embedding the UI (PR to CedarLoom/app).

Acceptance
- Dragging a card to Done ticks the Markdown line with `[completion:: date]` and appears in git and audit with client `ui`.
- axe: no serious violations; layouts at 1280 px and 390 px (dashboard design rules carried over).
- With the UI uninstalled, nothing else changes (no core dependency on UI packages; knip check).

## P7. Hermes adapter (M)

Depends on P4; Q3 answered.

Deliverables
- `hosts/hermes/`: MCP config (stdio when co-located, HTTP + token when remote), skills dir install, a profile template, toolset restrictions excluding the vault path.
- Recipes: morning brief (cron → `brief` skill → chat), daily filing run, Friday weekly, monthly career digest, review-date reminders, mail/calendar webhook → `inbox_put`, "log a win" / "I owe …" capture from chat.
- Session pointers from Hermes sessions (replacement for #127) if Hermes exposes a session-end hook; else a nightly `sb hermes sessions` reader of its session DB [open].

Acceptance
- From a phone chat, "log a win …" creates an achievement line with `(source: hermes telegram <date>)` and an audit entry with client `hermes-*`.
- Stopping Hermes leaves every CLI/agent flow working (test plan run without Hermes).
- Work brain is not reachable from Hermes unless `brain.kind = personal` or rules allow (config test).

## P8. Research, maintenance, semantic search (M each, optional order)

Deliverables
- Research pack: sources list, claims with status/confidence, `outdated` marking, conflict finder (two claims on one subject with different status).
- Maintenance: archive rollups and log compression as proposals with undo (#102), orphan/duplicate merges as proposals, `sb backup verify`.
- Semantic search behind `index.semantic = true`: local embeddings, RRF with BM25; enabled only if the retrieval eval shows ≥ 10% recall gain.

Acceptance
- Research eval: a refuted claim stays in the note with status `refuted` and a link to the newer claim.
- Rollup never deletes; it moves into `archive/<year>/` with an index entry and undo id.
- Semantic search off by default; on/off does not change any non-search behaviour.
