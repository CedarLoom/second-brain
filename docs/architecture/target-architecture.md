# Target architecture: CedarLoom second-brain + track-record

Status: proposal, 2026-12-11. Nothing here is implemented yet. Companion documents:

- [research-and-comparison.md](research-and-comparison.md): external projects, standards and reuse-vs-build decisions
- [data-model.md](data-model.md): entities, identifiers, temporal and provenance model
- [migration-plan.md](migration-plan.md): repository restructuring and data migration
- [implementation-roadmap.md](implementation-roadmap.md): phases with acceptance criteria

Labels used throughout: **[existing]** shipped today, **[verified]** an external capability confirmed from primary docs, **[planned]** in the current backlog, **[proposed]** new in this document, **[assumption]** not verified, **[open]** unresolved research question.

---

## 1. The recommendation in one page

**Winning architecture: "Markdown ledger, typed core, derived index" (Option E in §4).**

1. **The vault stays the single source of truth**, plain Markdown in Obsidian-compatible form. Every fact has one home: a line or a front-matter key in one note. Achievements, tasks, commitments, decisions, meetings, people, projects, research claims and career criteria all live there. track-record stops keeping its own `~/track-record/wins/` store.
2. **A typed TypeScript core library owns every read and write** of the vault: parse, validate, rule-screen, write additively, assign stable ids, record an audit entry, and commit to git. Business rules that today live as prose in `templates/core.md` and `skills/*/SKILL.md` move into code where they are mechanical (formats, ids, additive writes, rule screening, dedup) and stay as prose only where judgement is needed (what a mail means, which project it belongs to).
3. **A derived SQLite index** (`node:sqlite`, FTS5, link and item tables) is rebuilt from the vault at any time. It serves search, relationship traversal, temporal queries, dashboards and the graph view. Delete it and nothing is lost.
4. **One interface, three transports**: the `sb` CLI, a local **MCP server** (for Claude Code, Codex, OpenCode, Cursor, Antigravity, Hermes) and an HTTP API (for the UI and remote Hermes). All three call the same core functions. Host adapters stay thin: hook manifests and skill packaging only.
5. **Career tracking becomes a capability of the same product**: track-record's modes (log, digest, harvest, challenge, criteria, case, next, brag) become skills that read and write achievement lines in the vault through the core. Reports are derived documents, never a second record.
6. **Hermes Agent is the optional always-on runtime**, not a dependency: messaging capture, cron, webhooks, proactive reminders and research run in Hermes and reach the knowledge only through the MCP server and the shared skills. Everything works without Hermes running (CLI, coding agents, OS scheduler, Obsidian).
7. **UI is optional and layered** (research-and-comparison.md §5): Obsidian (Bases, Tasks) for editing; the existing static dashboard for zero-install views; an optional local web app with entity pages, kanban with write-back, timeline and a relationship graph, embeddable in the CedarLoom app.
8. **Adopt, don't build**: Hermes (runtime), Obsidian (editor), MCP and Agent Skills (interfaces), SQLite FTS5 (search), Cytoscape.js (graph), Chart.js (charts, already vendored). **Do not operate** Khoj, Graphiti, Letta, Mem0 or a vector database in the core design; each has a named revisit trigger in research-and-comparison.md.

Repository result: `CedarLoom/second-brain` becomes a pnpm TypeScript monorepo holding the core, index, CLI, MCP server, optional UI, all skills (including the career skills) and host adapters. `CedarLoom/track-record` becomes a **generated distribution** of the career skills for standalone use (claude.ai upload, `~/.agents/skills`), built from the monorepo on release, with no logic of its own.

---

## 2. What was audited

Repositories cloned at HEAD on 2026-12-11: second-brain `717abc1` (73 commits since 2026-12-06), track-record `3299d5f` (35 commits), plus the rest of the CedarLoom organization: `cedarloom`, `app`, `directory`, `orca-cedarloom`, `orca-cswap`, `orca-ponytail`, `.github`, `cedarloom.github.io`.


### 2.1 second-brain today [existing]

- **Shape:** one plugin for Claude Code, Codex, Antigravity and Copilot CLI (manifests in `.claude-plugin/`, `.codex-plugin/`, `.antigravity-plugin/` and `.github/plugin/`; hooks in `hooks/hooks.json`, `hooks/codex.json`, the root `hooks.json` and `hooks/copilot.json`). Node.js ≥ 22 `.mjs` scripts (≈3,050 lines: `vault.mjs`, `daily.mjs`, `health.mjs`, `rules.mjs`, `dashboard.mjs`, `obsidian.mjs`, `tools.mjs`), Vitest tests, 9 skills (`ask`, `brain-setup`, `daily`, `dig`, `employer`, `ingest`, `poc`, `templates`, `weekly`), eval fixtures for 4 skills.
- **Storage:** a Markdown vault (`inbox/`, `archive/`, `projects/`, `people/`, `daily/`, `research/`, `poc/`, `goals.md`, `rules.md`) with front matter and Dataview inline fields (`[owe:: ]`, `[due:: ]`, `[kind:: ]`, `[criterion:: ]` …). Every written line ends with `(source: …)`. Writes are additive; user lines never change.
- **Contract:** `templates/core.md` (16 KB of prose) defines places, note shapes, fields, headings, the filing contract and the daily run. Template packs (`worklog`, `crm`, `commitments`, `where`) extend it.
- **Pipeline:** session-end hooks drop session pointers into `inbox/`; an exports folder takes files from other assistants; `/daily` (run headless from cron/launchd) screens the inbox by `rules.md`, files items via the agent, deduplicates by content hash, archives raw files, runs a deterministic health check with undoable fixes, and appends a review.
- **Privacy:** `rules.md` with employer and user rules, `Skip:`/`Skip line:`/`Lines:` screens, people notes opt-in (`crm`), roles mode (no names at all), "forget <person>", an `offline` switch, two-brains via `SECOND_BRAIN_HOME`, dashboard share mode.
- **UI:** `dashboard.html` (static, offline, Chart.js) with Home, Projects board, Tasks board (To do / Doing / Done), People, Review and Decisions views; `--json` export of its data; Obsidian `Projects.base`, `People.base`, `Home.md` with Tasks and Dataview.
- **Hooks:** a host-neutral hook core landed on 2026-12-11 (PR #158: `hooks/core.mjs` + one stdin entry `hook.mjs --host <name>`); Copilot CLI runs on it since PR #159.

### 2.2 track-record today [existing]

- One Agent Skill with eight modes (`log`, `digest`, `harvest`, `challenge`, `criteria`, `case`, `next`, `brag`), a reminder hook (`nudge.sh`) for Claude Code, Codex and Antigravity, prompt-graded evals per mode, release-please (v0.1.0).
- **Storage:** `~/track-record/` (`wins/YYYY-MM.md`, `digests/`, `case/`, `brag/`, `criteria.md`), override via `TRACK_RECORD_HOME`. Entries have Type (`win`, `praise`, `ask`), Kind, Result, My part, Seen by (roles only), Criteria, Source.
- **Coupling:** `log` reads `## Wins` lines from the second-brain vault and offers them as candidates or updates; its template states that the fields "map one to one onto the second-brain win line". `criteria` can read the vault's `goals.md`.
- Hermes support: documented install via `~/.agents/skills` and Hermes `skills.external_dirs`.

### 2.3 The rest of the organization (relevant parts) [existing]

- **cedarloom:** the Claude Code workflow plugin, plus its own orchestration of *coding* work: a coordinator starting Claude Code/Codex/Antigravity workers per GitHub issue, a watcher that follows PRs, runtime adapters (Orca, T3 Code, Herdr, Paseo), a GitHub guard hook. TypeScript run via Node type stripping, pnpm workspace.
- **app:** a local web UI (`npx @cedarloom/app`), pnpm monorepo `core` / `use-cases` / `app` (Fastify + zod + OpenAPI) / `ui` (React, Mantine, TanStack Router, Playwright + axe), Node ≥ 26. Its design doc states that it embeds the second-brain dashboard.
- **directory, orca-*, .github, site:** a skill/plugin/MCP directory, Orca panels, reusable CI (actionlint, zizmor, REUSE, biome, oxlint, knip, vitest), the org site.

### 2.4 Inventory summary

| Class | Items |
|---|---|
| Existing | vault + core contract, 4 packs, daily filing with dedup and health, rules screen, roles mode, forget, dashboard (6 views), Obsidian setup, session pointers for 4 hosts, exports folder, dig/poc/ask/weekly/employer skills; track-record 8 modes, reminder hook, evals |
| Partially implemented | Hermes support (track-record only, skills dir; no session capture, no knowledge access); the dashboard's Home tab redesign (#133, blocked by #132); archive rollups (#102) |
| Planned | host integrations #124–#128 (#127 Hermes), MCP server #129 (deferred) |
| Duplicated | **wins** (vault `## Wins` and `~/track-record/wins/`), **review criteria** (`goals.md ## Review criteria` via employer skill and `criteria.md` via track-record criteria mode), **reminders** (daily review vs `nudge.sh`), **host packaging** (two sets of manifests and hook scripts), **coding-agent orchestration** (cedarloom coordinator vs Hermes kanban/delegation) |
| Architectural limits | Business rules as prose executed by an LLM; no stable line ids; no query layer (agents read files); no concurrency control between headless run, sessions and Obsidian; career data unreachable by structured query; UI is read-only |
| Security/privacy limits | rules enforced at inbox screen only, not on every agent write; agents have unrestricted file access to the vault; no audit log of who wrote what; no per-client read scopes; `Bash(node *)` needed for headless runs |
| Technical debt | 900-line `daily.mjs`, untyped `.mjs`; two test styles (Vitest vs shell + prompt evals); duplicated CI configs; ad-hoc YAML/inline-field parsing in several scripts |

---

## 3. Goals restated as evaluation criteria

| # | Criterion | Weight |
|---|---|---|
| G1 | One source of truth for knowledge and career evidence | 5 |
| G2 | Works without any specific agent runtime (Hermes optional) | 5 |
| G3 | Privacy: personal vs employer separation, rules enforced on every write, audit | 5 |
| G4 | Low maintenance for a single maintainer | 5 |
| G5 | Cross-agent interoperability via standards (MCP, Agent Skills) | 4 |
| G6 | Retrieval with citations to records and sources | 4 |
| G7 | Human-readable, portable, editable data (Obsidian, git) | 4 |
| G8 | Temporal history and provenance (no silent overwrite) | 4 |
| G9 | Optional rich UI: dashboards, kanban, relationship graph | 3 |
| G10 | Migration cost from today | 2 |

---

## 4. Alternatives compared

Full detail, sources and licenses are in [research-and-comparison.md](research-and-comparison.md). Summary:

### A. Markdown-first, status quo improved
Keep agents writing files directly by prose contract; add more health checks, a schema doc and a search script.
- Reuses everything. Custom work small.
- Fails G3 (rules only at the inbox), G6 (no index), G8 (no line ids), and keeps the LLM as the enforcement engine for formats. Merging track-record is possible but still two prose contracts.

### B. Database-first (SQLite or PostgreSQL canonical, Markdown exported)
- Strong integrity, transactions, temporal tables.
- Breaks Obsidian editing (a projection is read-only or needs bidirectional sync, the hardest part), weakens G7, raises migration cost. PostgreSQL adds a server to operate for one user (G4). pgvector unnecessary at this scale.

### C. Hybrid split-canonical (DB owns entities/tasks/events, Markdown owns documents)
- Clean typed records plus readable docs.
- Two canonical stores to keep consistent; a task edited in Obsidian must sync back. Highest custom work. Fails G4.

### D. Adopt existing infrastructure as the foundation
- D1 Hermes memory + a memory provider (Hindsight, Mem0, Honcho) as the knowledge store: optimized for conversational recall, not for an auditable record; ties G2 to Hermes.
- D2 Khoj: AGPL Python server with its own DB, stable line 1.42 (July 2025), v2 still beta, cloud shut down April 2026; duplicates Hermes (scheduled research, chat). It indexes notes but doesn't model tasks, commitments or achievements.
- D3 Basic Memory: closest existing match (Markdown canonical + SQLite index + MCP); AGPL, Python, its own observation/relation syntax, no rule screen, no source-per-line contract, no career model. Good pattern to copy, poor fit to adopt.
- D4 Graphiti / Zep: temporal graph with LLM extraction on every ingest; needs Neo4j/FalkorDB; its MCP server is marked experimental.

### E. Markdown ledger, typed core, derived index **(recommended)**
Vault canonical (as A), but every write goes through a typed core library; a rebuildable SQLite index for queries (Basic Memory's pattern, built in TypeScript on the existing contract); MCP + CLI + HTTP over the same core; career merged; Hermes optional.

### Scoring (1–5, weighted)

| Criterion (w) | A | B | C | D1 | D2 | D3 | D4 | **E** |
|---|---|---|---|---|---|---|---|---|
| G1 single truth (5) | 3 | 5 | 3 | 2 | 2 | 4 | 3 | **5** |
| G2 runtime-neutral (5) | 4 | 4 | 4 | 1 | 3 | 4 | 3 | **5** |
| G3 privacy/audit (5) | 2 | 4 | 4 | 2 | 2 | 2 | 2 | **4** |
| G4 low maintenance (5) | 4 | 2 | 1 | 3 | 2 | 3 | 1 | **4** |
| G5 interoperability (4) | 3 | 3 | 3 | 3 | 2 | 4 | 3 | **5** |
| G6 retrieval/citations (4) | 2 | 4 | 4 | 3 | 4 | 4 | 4 | **4** |
| G7 readable/portable (4) | 5 | 2 | 3 | 1 | 4 | 5 | 1 | **5** |
| G8 temporal/provenance (4) | 2 | 5 | 4 | 2 | 1 | 2 | 5 | **4** |
| G9 UI (3) | 3 | 4 | 4 | 2 | 3 | 2 | 3 | **4** |
| G10 migration (2) | 5 | 1 | 1 | 1 | 2 | 2 | 1 | **4** |
| **Weighted total (max 205)** | 132 | 145 | 130 | 84 | 102 | 135 | 108 | **182** |

Confidence: high that E beats A, C and D; medium on the B-vs-E margin, which depends on how much the user edits in Obsidian. If, after six months, most edits come from agents and Obsidian is used read-only, B (SQLite canonical, Markdown projection) becomes competitive; the core API in E keeps that switch cheap because no client touches files.

---

## 5. Target architecture

### 5.1 Component view

```
                     ┌───────────────────────── optional ─────────────────────────┐
  Telegram/Slack/…   │  Hermes Agent (gateway, cron, webhooks, research, kanban)  │
  mail webhooks  ───▶│  skills: ~/.agents/skills (shared)  ·  MCP client          │
                     └───────────────┬────────────────────────────────────────────┘
                                     │ MCP (stdio or Streamable HTTP)
 Claude Code / Codex / OpenCode /    │
 Cursor / Antigravity  ──MCP + hooks─┤
                                     ▼
 ┌──────────────────────────── second-brain (one product) ──────────────────────────┐
 │  sb CLI      MCP server      HTTP API (Fastify)        Skills (Agent Skills)     │
 │      └──────────────┬──────────────┘                   ask, capture, daily,      │
 │                     ▼                                   weekly, research, career │
 │  core: schema (zod) · parser/serializer · write gateway · rules screen ·         │
 │        ids · audit log · git commit · health · dedup · policies                  │
 │                     │                         ▲                                  │
 │                     ▼ writes                  │ rebuild / incremental sync       │
 │  VAULT (Markdown, git) ───────────────▶ INDEX (SQLite: items, links, FTS5,       │
 │  source of truth                         optional vectors) – disposable          │
 └──────────────────────────────────────────────────────────────────────────────────┘
        ▲ edit                                   ▲ read (and write-back via API)
   Obsidian (Bases, Tasks)              Optional UI: static dashboard · web app
                                        (entity pages, kanban, timeline, graph)
                                        embeddable in CedarLoom app
```

### 5.2 Responsibilities

| Concern | Owner | Notes |
|---|---|---|
| Truth (facts, history) | Vault + git | Markdown; git commit per write batch gives history and undo |
| Validation, ids, additive writes, rule screen, audit | core | Deterministic, no LLM calls in the core |
| Interpretation (what a mail means, which project) | Agent skills | Prose, evaluated by evals |
| Query, search, traversal, aggregates | index | Rebuildable; `sb index rebuild` |
| Scheduling, messaging, webhooks, proactive reminders | Hermes (optional) or OS scheduler | Never writes files directly |
| Coding-agent orchestration on GitHub repos | cedarloom plugin | Unchanged; second-brain only receives its session pointers |
| Agent's own conversational memory | Each host (Hermes MEMORY.md/USER.md, Claude memory) | Not authoritative; knowledge goes through `capture` |
| Editing by hand | Obsidian or any editor | The index picks up changes by mtime/hash |
| Dashboards, graph, kanban | UI packages | Optional; read API + write-back through core |

### 5.3 Agent orchestration: Hermes' role

**Decision:** Hermes is the recommended *always-on assistant runtime*, kept behind a boundary. Confidence: medium-high.

Delegate to Hermes [verified capabilities, see research doc]: messaging gateway (Telegram, Discord, Slack, WhatsApp, …), built-in cron with delivery to a chat platform, webhook routes for event-driven runs, delegation and subagents, its kanban for *agent* work queues, MCP client, Agent Skills loading via `skills.external_dirs`, desktop/web dashboard, profiles.

Hermes responsibilities in this design:
- **Capture from anywhere:** "log a win: …", "remind me I owe Riya the pricing review by Friday" from a phone → `capture` / `commitments.add` MCP tools.
- **Schedules:** morning brief (`sb brief --json` + skill), the daily filing run (invokes the `daily` skill with the MCP tools), Friday weekly status draft, monthly career digest, review-date reminders (replaces `nudge.sh` when Hermes runs).
- **Event-driven:** a webhook route for forwarded mail or calendar events that writes into `inbox/` via `sb inbox put` (never into notes directly).
- **Research:** long-running research with web tools, writing results through `research.add_source` / `research.add_claim` tools.
- **Maintenance:** weekly `sb health` and `sb maintain` (rollups, link fixes as proposals).

Must stay outside Hermes:
- The data model, rules, ids, validation, audit (core).
- Any file access to the vault. Hermes gets the MCP server, not a terminal pointed at the vault. Configure Hermes' toolsets so its file tools exclude the vault path [assumption: Hermes toolset path restrictions are configurable; verify in its security docs].
- Hermes' own memory providers (Mem0, Hindsight, Honcho …) are not used as knowledge storage. Hermes built-in `MEMORY.md`/`USER.md` keep only assistant preferences.
- Hermes kanban is not the user's task list. User tasks and commitments stay in the vault; the UI kanban shows those.

Replacement test: if Hermes is removed, capture moves to coding-agent sessions and the CLI, schedules move back to cron/launchd (already documented), and messaging is lost. No data or business rule is lost.

### 5.4 Knowledge architecture

See [data-model.md](data-model.md). Key decisions:
- **Entities are notes** (Project, Person, Organization, Research document, Goal set, Rules); **records are lines** (Task, Commitment, Decision, Event/Log line, Meeting, Achievement, Claim, Source reference).
- **Stable ids:** each agent-written line gets an Obsidian block id (`^t7k2m`), so Obsidian links, the index and the UI share one id. Notes are identified by path plus `aliases`.
- **Temporal:** `occurred_on` (line date) vs `recorded_on` (git commit time / source date); current state in front matter and open lines; history via superseded lines and git; the index exposes both.
- **Provenance:** the existing `(source: …)` suffix stays mandatory; the audit log adds the client and the write call; research claims add `status` and `confidence`.
- **Derived views** (dashboard, weekly status, digests, brag docs, cases) are rendered, never treated as truth, and stored only under `views/` or `career/` with a `derived_from` front-matter key.

### 5.5 Retrieval

`sb search` / MCP `search` combine, in one call:
1. **Exact lookup** by id, path, name or alias.
2. **Metadata filters** (kind, project, person, status, criterion, date range, brain section).
3. **Full-text BM25** via SQLite FTS5 over lines and document chunks.
4. **Relationship traversal** via a `links` table (recursive CTE, depth ≤ 2 by default): "everything connected to project billing-page".
5. **Temporal queries**: `as_of`, `between`, "open on date X", "superseded since".
6. **Semantic search: optional, phase 8**, behind a flag: local embeddings (Ollama or a bundled ONNX model) stored in a plain table with brute-force cosine, or sqlite-vec once it leaves alpha; fused with BM25 by Reciprocal Rank Fusion. Not needed for a personal vault of a few thousand notes until evals show FTS misses.

Every hit returns `{id, kind, note, line, text, occurred_on, source}` so answers cite the record and, through `source`, the original. The `ask` skill uses `search` + `get` instead of reading the vault; it keeps its rule "answer from the vault alone, say when it holds no answer".

### 5.6 Agent interface

One tool set, exposed as CLI subcommands, MCP tools and HTTP routes (examples in data-model.md §8):

| Group | Tools | Scope |
|---|---|---|
| Read | `get`, `search`, `related`, `timeline`, `open_items`, `brief` | read |
| Capture | `capture` (free text + hints → inbox item), `inbox_put` | propose |
| Records | `task_add`, `task_set_state`, `commitment_add`, `commitment_complete`, `decision_add`, `decision_supersede`, `log_add`, `meeting_add`, `achievement_add`, `achievement_update` | write |
| Entities | `project_ensure`, `person_ensure` (crm consent required), `link` | write |
| Research | `source_add`, `claim_add`, `claim_set_status` | write |
| Career | `criteria_get`, `criteria_set` (diff + confirm), `evidence_report` | read/write |
| Admin | `forget_person` (two-step confirm), `health_apply`, `undo` | admin |

**Write policies (core-enforced):**
- Additive by default; the only in-place edits are the ones `core.md` already allows (tick, supersede, alias add, forget, health fix), each requiring a `confirmation_token` from a preceding `preview` call for anything a human must approve.
- Every write runs the rules screen on the *new text* (not only inbox files) and refuses with the rule heading.
- People writes require `crm` consent recorded in config; roles mode rewrites names to group labels in the core, not in the prompt.
- No tool deletes or overwrites a user line; `forget_person` is the only deletion and needs preview + token.
- Each call is appended to `audit.jsonl` in the config folder (client id, tool, ids touched, no content) and the batch is committed to the vault's git repo with a message naming the client.

**Authorization:** stdio MCP is local and inherits the OS user; scope is fixed per launch (`sb mcp --scope read|propose|write|admin`), so each host's MCP config grants only what it needs (Hermes on a messaging channel: `propose` + `read` of non-people kinds by default). Streamable HTTP (for Hermes on another machine) requires a per-client bearer token mapped to a scope, bound to localhost or a private network; OAuth per the MCP 2026-07-28 authorization spec only if it is ever exposed beyond that [open].

**Filesystem guard:** a `PreToolUse` hook in Claude Code (and the equivalents on Codex, Copilot CLI and OpenCode where available) denies `Write`/`Edit` on paths inside the vault, pointing the agent to the MCP tools. The same pattern as cedarloom's GitHub guard. Obsidian and the user's own editor are unaffected. Limit: a shell command (`echo >> note.md`) bypasses the guard, and with it the rules screen, consent check and audit. The guard steers agents to the tools; it is not a security boundary. The core's guarantees hold for writes through the core only; a host that must not write into the vault gets no shell access to it (as for Hermes in §5.3).

### 5.7 Skills and workflows

Skills follow the Agent Skills format (folder + `SKILL.md`), are host-neutral, and call tools rather than editing files. One canonical set lives in `skills/`; host packaging is generated.

| Skill | Replaces / builds on | Tools used |
|---|---|---|
| `capture` | chat filing rules in core.md | `capture`, record tools |
| `daily` | daily | `inbox_*`, record tools, `health_*`, `brief` |
| `weekly` | weekly | `search`, `timeline`, writes draft to daily note |
| `ask` | ask | `search`, `get`, `related` |
| `research` | dig | `source_add`, `claim_add`, `search` |
| `meeting-prep`, `meeting-follow-up` | core meetings + crm prep | `related`, `open_items`, `meeting_add` |
| `decide` | decision log | `decision_add`, `decision_supersede` |
| `commitments` | commitments pack | `commitment_*`, `open_items` |
| `career` (modes: log, digest, harvest, challenge, criteria, case, next, brag) | track-record | `achievement_*`, `criteria_*`, `evidence_report` |
| `maintain` | health + #102 | `health_*`, rollups as proposals |
| `setup`, `employer`, `templates` | brain-setup, employer, templates | config tools |
| `poc` | poc | unchanged (writes `poc/` via `doc_write`) |

Packs stay as the switch for *what* is filed (worklog, crm, commitments, where, research, career); their mechanical parts (fields, headings) move into the zod schema, their judgement parts stay in prose.

### 5.8 Privacy, security, integrity

| Requirement | Today | Target |
|---|---|---|
| Personal vs employer separation | two brains via `SECOND_BRAIN_HOME` | keep; add `brain.kind: work\|personal` in config, default capture policy per kind, and MCP server bound to one brain per process. Work brain: never exposed to a messaging gateway or remote host unless `rules.md` allows. |
| Configurable capture | packs, `sessions` allow-list, `offline` | keep; add per-kind capture policy (`people: off\|roles\|names`, `meetings: outcomes-only`) checked by the core |
| Consent for people records | crm opt-in, person rules | keep; consent recorded with date in config; `person_ensure` refuses without it |
| Data minimization | roles mode, share mode | keep; derived career docs always render roles (track-record rule) |
| Sensitive exclusions | `Skip:`, `Skip line:`, `Lines:` at inbox | enforced on every write through the core, plus a secrets pattern set (from #87) |
| Source attribution | `(source: …)` on agent lines | required by schema; writes without source rejected |
| Audit trail | Health ids for fixes only | `audit.jsonl` per call + git commit per batch |
| Agent permissions | full file access | MCP scopes + vault write guard hook |
| Deletion and retention | forget person; nothing else deletes | keep; add retention rules for `archive/` rollups (#102) as proposals with undo |
| Backup and recovery | documented git/Time Machine | core auto-commits; `sb backup verify` checks the remote and the last commit age |
| Local vs remote LLM | host's choice | per-brain `llm_policy` documented and surfaced at session start; the core never calls an LLM |
| Secrets | n/a | no secrets in vault; HTTP tokens in OS keychain or `config/secrets.json` (0600) |
| Accidental capture on employer machines | session allow-list | keep; plus default `sessions` allow-list for work brain set during setup |
| No silent invention | prose rules + evals | schema requires source; claims carry status; achievement numbers kept verbatim (track-record honesty rules move into the career skill unchanged) |
| No silent overwrite | additive contract | enforced in code; supersede creates a new line and marks the old one |

### 5.9 Repository strategy

**Decision: option 3 + 4 combined: one product repo with a core and capability packages; track-record becomes a generated distribution.** Rationale and consequences are in [migration-plan.md](migration-plan.md) §2. In short: one schema, one release train, one test suite, one set of host manifests; the standalone track-record audience (claude.ai upload, plain skill folder) keeps its install paths because the release workflow publishes the career skill bundle to the track-record repo.

### 5.10 Technology stack

| Layer | Choice | Why |
|---|---|---|
| Language | TypeScript, Node.js 22 to 26 as today (24 LTS or later recommended; 26 matches the CedarLoom app; `node:sqlite` runs unflagged from 22.13) | Org standard; Node type stripping already used in cedarloom; one language for core, CLI, MCP, server, UI |
| Package manager / repo | pnpm workspace, release-please, Conventional Commits | Same as cedarloom, app, directory |
| Lint / format / test | biome, oxlint, knip, Vitest, Playwright + axe (UI) | Same as app |
| Validation | zod | Already used by app; generates JSON Schema for MCP tool inputs |
| Markdown | `yaml` for front matter; a small hand-written line/section parser (the format is line-oriented and owned by us) | Avoid a full mdast stack for a line grammar; round-trip safety tested by golden files |
| Index | `node:sqlite` (built in; release candidate in Node 26, stable in Node 27) with FTS5; WAL mode | Zero native deps; fallback `better-sqlite3` only if FTS5 is missing in a Node build [open: verify FTS5 is compiled into node:sqlite on all three OSes] |
| Vectors (optional) | plain table + cosine in JS; sqlite-vec after a stable release | sqlite-vec is still pre-release (alpha) |
| MCP | official TypeScript SDK, spec 2026-07-28, stdio + Streamable HTTP | Stateless core suits a local server |
| HTTP | Fastify + `fastify-type-provider-zod` + OpenAPI | Same as CedarLoom app; one schema source |
| UI | React, Mantine, TanStack Router (as app), Chart.js (vendored today), Cytoscape.js for the graph | Reuse org components; Cytoscape fits small graphs with layouts and filters |
| Git | `git` CLI via `execFile` | Avoid a git library dependency |
| Runtime (optional) | Hermes Agent (MIT, Python) | Always-on assistant |
| Editor | Obsidian with Bases, Tasks, Dataview | Already integrated |

No containers are required for the core. A container image is offered only for the optional HTTP server + Hermes on a home server.

### 5.11 Proposed repository structure (second-brain)

```
second-brain/
├── packages/
│   ├── schema/        zod schemas: entities, line records, fields, config, tool I/O; JSON Schema export
│   ├── core/          vault IO, parser/serializer, write gateway, rules screen, ids, audit, git, health, dedup, policies
│   ├── index/         SQLite schema + migrations, sync (full + incremental), search, traversal, aggregates
│   ├── cli/           `sb` binary: every core operation, JSON output, used by skills and schedulers
│   ├── mcp/           MCP server (stdio + HTTP), scopes, tool definitions generated from schema
│   ├── server/        optional Fastify API for UI and remote clients (read + write-back)
│   ├── dashboard/     static dashboard generator (today's dashboard.mjs, fed by the index)
│   └── ui/            optional React app: entity pages, kanban, timeline, graph, review
├── skills/            Agent Skills: capture, daily, weekly, ask, research, meeting-*, decide,
│                      commitments, career/ (+ references per mode), maintain, setup, employer, templates, poc
├── packs/             pack metadata + prose judgement rules (worklog, crm, commitments, where, research, career)
├── hosts/             thin adapters: claude-code, codex, antigravity, copilot-cli, opencode, cursor, hermes
│                      (manifests, hook JSON, MCP config snippets, guard hook)
├── dist-templates/    templates for generated distributions (track-record standalone skill)
├── evals/             skill evals (merged second-brain + track-record), fixtures vaults
├── docs/              architecture (this folder), user docs, design
└── test/              cross-package integration tests (golden vaults)
```

### 5.12 What to adopt, integrate, refactor, remove, build

| Action | Items |
|---|---|
| **Adopt unchanged** | Obsidian (+ Bases, Tasks, Dataview), MCP spec + TS SDK, Agent Skills format, SQLite FTS5, Chart.js, Cytoscape.js, Fastify/zod/React/Mantine stack from the CedarLoom app, release-please, the org's reusable CI |
| **Integrate** | Hermes Agent (optional runtime via MCP + skills dir + cron/webhook recipes); CedarLoom app (embeds the UI); cedarloom plugin (its sessions produce pointers; its harvest-like PR data can feed `career harvest`) |
| **Refactor** | `vault.mjs`, `rules.mjs`, `health.mjs`, `daily.mjs` deterministic parts, `dashboard.mjs` → TypeScript packages; `core.md` → schema + shorter prose; hooks → `hosts/`; track-record modes → `skills/career` over tools |
| **Remove** | `~/track-record/` as a store; `criteria.md` (merged into `goals.md`); `nudge.sh` (replaced by `sb brief` reminders, the daily review, or Hermes cron); duplicated host manifests in track-record; Gemini-era leftovers if any |
| **Build** | core write gateway, line ids, audit, index, `sb` CLI, MCP server with scopes, vault write guard, career schema extension + import, research claims, HTTP API, optional UI views (graph, entity pages, kanban write-back, timeline), Hermes adapter recipes |

### 5.13 Migration and implementation sequence

Detailed in [migration-plan.md](migration-plan.md) and [implementation-roadmap.md](implementation-roadmap.md):

0. ADRs + backlog freeze (1 week)
1. Monorepo + `schema` + `core` read path with golden round-trip tests on the existing eval vaults
2. Core write gateway (ids, rules screen, audit, git) + `sb` CLI; skills switched to CLI calls
3. Index + search/related/timeline; `ask` on search
4. MCP server + scopes + vault guard hook; host adapters regenerated
5. Career merge: schema extension, `sb import track-record`, career skills, generated track-record distribution
6. Dashboard on the index; optional UI app with kanban write-back and graph; CedarLoom app embedding
7. Hermes adapter (#127 replacement), recipes for capture, cron, webhooks
8. Research claims, maintenance rollups (#102), optional semantic search

### 5.14 Why this beats continuing the current architecture

- **One record for career evidence** instead of two stores linked by an LLM diff routine; the career reports become queries.
- **Rules become guarantees.** Formats, additive writes, sources, rule screening and people consent are enforced by code on every write through the core, not hoped for in a 16 KB prompt. Evals then test judgement, not formatting.
- **Any agent, same behaviour.** MCP + Agent Skills replace per-host logic; Hermes, Claude Code and Codex all hit the same tools with scopes.
- **Queries instead of file crawling.** The index answers "what is connected to X", "what did I promise whom", "evidence per criterion this half" in milliseconds and with citations; the UI and the graph come almost for free.
- **The data stays plain Markdown in git**, editable in Obsidian, with history and undo, and the index is disposable. No server to operate unless you want the optional UI or remote Hermes.
- **Low lock-in:** if Hermes, Obsidian or any host disappears, the vault, core and CLI keep working.

### 5.15 Open questions

| # | Question | How to resolve | Blocks |
|---|---|---|---|
| Q2 | FTS5 availability in `node:sqlite` builds on macOS, Linux, Windows | CI matrix smoke test in phase 1 | phase 3 |
| Q3 | Hermes: toolset path restrictions, plugin hooks for session end, webhook auth | Read Hermes security, hooks and webhooks docs; spike | phase 7 |
| Q4 | Obsidian block ids on Tasks-plugin lines: do Tasks/Dataview keep `^id` intact when ticking? | Spike with pinned Tasks 8.7.0 | phase 2 |
| Q5 | Whether employer rules allow a work brain on a home server for Hermes | User decision per employer policy | Hermes deployment for work brain |
| Q6 | Concurrency with Obsidian Sync/Syncthing writing while the core writes | Lock file + mtime check + conflict-copy detection (exists) ; soak test | phase 2 |
| Q7 | Outbound disclosure: MCP scope limits which tools an agent calls, but an injected instruction can still make a read-scoped agent send permitted vault text to chat. No control is designed yet | Design a control, for example confirmation before a reply quotes vault text to a messaging channel | Hermes messaging capture |
