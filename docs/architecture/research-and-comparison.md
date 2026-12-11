# Research and comparison

Retrieved 2026-12-10/11. Claims about external projects cite primary documentation or repositories where available; secondary sources are marked. Confidence: **H** high, **M** medium, **L** low.

## 1. Agent and automation platforms

### Hermes Agent (NousResearch/hermes-agent)

| Aspect | Finding | Source | Conf. |
|---|---|---|---|
| License, language | MIT; Python core, Node for browser automation, SQLite (WAL, FTS5) for sessions | nousresearch.com Hermes page; tessl skill summary (secondary) | H/M |
| Interfaces | CLI/TUI, messaging gateway (Telegram, Discord, Slack, WhatsApp and more), `hermes desktop` (Electron), `hermes webapp`, `hermes dashboard` admin panel, ACP server for IDEs, OpenAI-compatible API server | hermes-agent docs (skills hub page, integrations page) | H |
| Scheduling | Built-in cron with delivery to any platform | hermes-agent docs index | H |
| Events | Webhook routes and event-driven runs (reference exists; details not reviewed) | hermes-agent skills hub page | M |
| Skills | Markdown + YAML front matter, agent-created and curated; compatible with the agentskills.io standard; `skills.external_dirs` reads `~/.agents/skills` (documented in track-record README) | jimmysong landscape (secondary), track-record README | M |
| MCP | MCP client with tool filtering; MCP server mode reported (exposes Hermes to MCP clients) | hermes docs; tessl summary (secondary) | H client / M server |
| Memory | Built-in `MEMORY.md` + `USER.md`, FTS5 session search; one external provider at a time from Honcho, OpenViking, Mem0, Hindsight, Holographic, RetainDB, ByteRover, Supermemory | hermes docs, memory providers page | H |
| Multi-agent | `delegate_task` subagents; Kanban: durable SQLite board shared across profiles, boards per project, worker tools (`kanban_show`, `kanban_complete`, …), idempotent create for webhooks | hermes docs kanban page | H |
| Profiles | Isolated instances with own config, sessions, skills, memory | hermes docs | H |
| Maturity | Fast release cadence (v0.12 "Tenacity", v0.17 kanban swarms reported) | secondary blogs | M |

**Decision: integrate as the optional always-on runtime.** It already provides what second-brain would otherwise have to build (messaging, cron, webhooks, delegation, a dashboard). It must not own data: its memory and kanban are agent-side state. The coupling surface is: MCP config pointing at `sb mcp`, the shared skills directory, and documented cron/webhook recipes. Do not recreate: scheduling, messaging, delegation, proactive delivery.

Overlap with CedarLoom: the cedarloom coordinator/watcher orchestrates *coding* work on GitHub issues with guardrails (risk classes, guard hook, merge policy). Hermes kanban orchestrates *general* agent work. Keep both; second-brain integrates with each only as a capture source.

### OpenClaw

Popular personal-agent runtime with persistent memory and a public skill registry. Security research reports weak trust boundaries between untrusted input and tool use, and an audit of 2,890+ registry skills found 41.7% with substantive vulnerabilities (Palo Alto Networks blog, Jan/Feb 2026; eSecurity Planet, Feb 2026). **Decision: do not adopt** as the runtime for a store holding employer and people data. Hermes covers the same needs with a smaller exposure. MCP scope limits which tools an agent can call, but it does not stop an injected instruction from sending permitted vault text to chat; no control for that is designed yet (Q7 in target-architecture.md §5.15). Conf. M.

### Letta

Apache-2.0 stateful agent platform (MemGPT lineage): core memory blocks in context, recall and archival memory, shared blocks across agents, REST API + SDKs; server stack PostgreSQL (+ Redis, object storage for git-backed memory) (Letta docs; zby.github.io review). It is a full agent runtime competing with Hermes, and its memory is agent memory, not a record. **Decision: do not adopt.** Revisit if Hermes stalls and a hosted, SDK-driven agent becomes preferable. Conf. M.

## 2. Knowledge management and retrieval

### Khoj

AGPL-3.0, Python, self-hosted (Docker/pip); indexes notes and documents (Obsidian plugin, ~55k downloads), chat with local or remote LLMs, custom agents, scheduled automations, deep research. Stable PyPI line 1.42.10 (July 2025); 2.0 in beta through 2026; Khoj Cloud was shut down on 2026-04-15 (Obsidian community page; PyPI; reviews). Not a model for tasks, commitments, achievements or provenance.

Evaluation against the four roles asked for:

| Role | Verdict | Reason |
|---|---|---|
| Primary knowledge application | No | Owns its own DB and UI; no write model for our records; AGPL server to operate |
| Indexing and retrieval only | No | The SQLite FTS index covers exact/keyword/filter/traversal needs with zero services; semantic search can be added locally later |
| Optional component | Not recommended | Its strengths (chat over docs, scheduled research) duplicate Hermes + the `ask`/`research` skills |
| Replaced by lighter custom implementation | **Yes** | `packages/index` + skills |

Revisit trigger: the user wants chat over large PDF/document collections outside the vault. Conf. M-H.

### Obsidian

Proprietary but local-files editor; Bases core plugin since 1.9 (table, cards, list); the 1.14.4 changelog (2026-10-01) mentions kanban columns in Bases, and community plugins add board/calendar/timeline views. Already integrated by second-brain (Bases, Tasks 8.7.0, Dataview pinned by SHA-256). **Decision: keep as the recommended editor, never a dependency.** Conf. H.

### Basic Memory (basicmachines-co/basic-memory)

AGPL-3.0, Python 3.12+. Markdown files are the source of truth; a SQLite database indexes them for search and graph traversal; files become entities with observations and relations; bidirectional sync; MCP server for Claude Desktop/Code, Codex, Cursor; also a hosted cloud (PyPI, DeepWiki, mcp/basic-memory Docker image). **Decision: copy the pattern, don't adopt.** It validates option E's shape; its syntax (`- [category] fact`, `- relation [[Target]]`) and write tools don't carry our source-per-line, additive, rules-screen, people-consent and career semantics, and adding them would be a fork. Conf. M.

### Mem0 / OpenMemory

Apache-2.0 SDK + hosted platform; extracts facts from conversations into a vector store with optional graph store; OSS self-host needs an LLM, embedder and vector DB (docs.mem0.ai, GitHub). Built for personalization memory, not an auditable record. **Decision: no.** If the user wants Hermes to have conversational memory, a Hermes memory provider is fine, but it must not hold facts that belong in the vault. Conf. H.

### Graphiti / Zep

Apache-2.0 temporal context graph: entities, facts with validity windows, episodes; hybrid retrieval (semantic + BM25 + traversal); backends Neo4j, FalkorDB, Kuzu, Neptune; every ingest step uses LLM calls; the MCP server is described as experimental and not for production (GitHub README, Algolia docsearch index, vectorize.io review). **Decision: no.** Our temporal needs are met by dated lines, supersede markers, git history and index columns; LLM-driven extraction would make the record non-deterministic. Revisit trigger: cross-source entity resolution across thousands of mails per week becomes the bottleneck. Conf. M-H.

### Cognee, Hindsight, Open Notebook

- **Cognee:** Apache-2.0/open-core, KG extraction from documents (SQLite + LanceDB + Kuzu or Postgres + pgvector). Same verdict as Graphiti.
- **Hindsight:** MIT, PostgreSQL + pgvector, MCP-first, agent interaction memory with multi-strategy retrieval; available as a Hermes memory provider. Good candidate if Hermes needs a memory provider; not a knowledge record.
- **Open Notebook:** NotebookLM-style research over sources [not reviewed in depth; L]. Could complement `research` for source-heavy projects; not part of the core.

## 3. Storage options

| Property | Markdown files | SQLite | PostgreSQL | +pgvector / vector DB | Graph DB / Graphiti |
|---|---|---|---|---|---|
| Entity identity | path + aliases; needs enforced uniqueness | PK | PK | PK | node id |
| Relationships | `[[links]]`, fields | FK tables | FK | n/a | native |
| Temporal / history | dated lines + git | tables you design | temporal tables / triggers | n/a | bi-temporal (Graphiti) |
| Provenance | `(source: …)` per line | columns | columns | metadata | episodes |
| Referential integrity | health check after the fact | FK constraints | FK constraints | none | partial |
| Concurrent agents | lock file needed | single-writer WAL | MVCC | depends | server |
| Transactions | none (atomic rename per file) | yes | yes | depends | yes |
| Search | grep | FTS5 BM25 | FTS / tsvector | ANN | hybrid |
| Portability / human edit | best | file, needs tools | dump | poor | poor |
| Ops for one user | none | none (embedded) | a server | a server | a server + LLM |
| Local-first | yes | yes | possible | possible | heavy |

**Conclusion:** files for truth, SQLite for queries. The weaknesses of Markdown (integrity, transactions, concurrency) are handled for agent writes by routing them through one core with a lock and validation. Concurrency with human edits stays open (Q6 in target-architecture.md §5.15): the lock does not bind the user's editor or a sync tool, and the health check reports damage after the fact, so it cannot show that no edit was lost. A graph or vector database is not justified at personal scale: relationship traversal over a `links` table with recursive CTEs is sufficient for a few thousand notes, and semantic search, if needed, fits in the same SQLite file. Conf. H.

`node:sqlite`: release candidate (stability 1.2) in Node 26.x; marked stable in the Node 27 alpha line (Node docs; Node 27.0.0-alpha.0.2.0 notes). **Open:** confirm FTS5 is compiled in on all platforms. sqlite-vec: latest releases are pre-release alphas (`v0.1.10-alpha.4`), so vectors stay optional.

## 4. Interoperability standards

| Standard | Status | Use here | Conf. |
|---|---|---|---|
| **MCP** | Spec 2026-07-28 is the latest stable revision: stateless core (no initialize handshake; version and capabilities in `_meta` per request), header routing (`Mcp-Method`, `Mcp-Name`), authorization hardening (OAuth protected resource metadata, client ID metadata documents), formal extensions; next revisions planned for March/September 2027 | Primary agent interface; stdio locally, Streamable HTTP for remote Hermes | H |
| **Agent Skills** | Open format (folder + SKILL.md, progressive disclosure), published Dec 2025, donated to the Agentic AI Foundation; adopted by 70+ platforms | All workflows ship as skills; host packaging generated | H |
| Hermes native skills | Same SKILL.md shape; `external_dirs` | Point Hermes at the generated skills dir | M |
| Agent lifecycle hooks | Host-specific (Claude Code SessionStart/SessionEnd/PreToolUse, Codex SessionEnd with trust, Antigravity Stop) | Session pointers, context injection, vault write guard; one hook core (exists since #158) | H |
| REST/OpenAPI | Fastify + zod + OpenAPI, as in CedarLoom app | UI and remote clients | H |
| Webhooks | Hermes webhook routes | mail/calendar → `inbox_put` | M |
| OpenTelemetry | Not needed for a single-user tool; the audit log + `sb doctor` cover diagnosis | Revisit if the server runs remotely | M |

## 5. UI options (optional layer)

| Option | What it gives | Cost | Decision |
|---|---|---|---|
| Obsidian Bases + Tasks + Dataview | Tables, cards, task queries, kanban columns (core in 1.14 per changelog; plugins otherwise), editing | Already set up by brain-setup | Keep; create missing `.base` files from schema, never overwrite an existing one |
| Static `dashboard.html` (exists) | Home, Projects board, Tasks board, People, Review, Decisions; offline, 0600, share mode | Maintained today | Keep; feed from index JSON |
| Local web app (`packages/ui` + `packages/server`) | Entity pages, kanban with drag → `task_set_state`, timeline, relationship graph, review evidence, search | New React app (reuse app stack) | Build in phase 6, optional install |
| CedarLoom app embedding | One local UI for agents' work and knowledge | Route + data loader in app | Integrate (design already anticipates it) |
| Hermes dashboard plugin | Board inside Hermes | Hermes-specific code | Not now |
| Graph library | Cytoscape.js: layouts, selectors, graph algorithms, good for hundreds–thousands of nodes; Sigma.js (WebGL) for very large graphs | - | Cytoscape.js |

## 6. Reuse vs build summary

| Capability | Decision | Component |
|---|---|---|
| Messaging, cron, webhooks, delegation | Reuse | Hermes (optional), OS scheduler fallback |
| Editor | Reuse | Obsidian / any editor |
| Agent protocol, skills format | Reuse | MCP, Agent Skills |
| Storage | Reuse | Files + git; SQLite |
| Search | Reuse + thin build | FTS5 + our query layer |
| Knowledge model, rules, career semantics | **Build** (exists in prose; move to code) | core + schema |
| Graph view, charts | Reuse | Cytoscape.js, Chart.js |
| Agent conversational memory | Reuse per host | Hermes built-in; not authoritative |
| Doc chat over large corpora | Not needed now | Revisit Khoj/Open Notebook |

## 7. Licenses of adopted components

| Component | License | Note |
|---|---|---|
| Hermes Agent | MIT | separate process; no linking |
| MCP TS SDK | MIT [assumption: verify at adoption] | |
| Agent Skills spec | Apache-2.0 code / CC-BY-4.0 docs | format only |
| SQLite / node:sqlite | public domain / MIT (Node) | |
| Chart.js | MIT | vendored today |
| Cytoscape.js | MIT | |
| React, Mantine, TanStack Router, Fastify, zod | MIT | already used by CedarLoom app |
| Obsidian | proprietary, free | optional |
| Not adopted: Khoj, Basic Memory | AGPL-3.0 | would complicate the MIT plugin distribution |

## 8. Sources

- Hermes Agent docs: https://hermes-agent.nousresearch.com/docs (index, kanban, memory providers, integrations); repository https://github.com/NousResearch/hermes-agent
- Khoj: https://github.com/khoj-ai/khoj, https://pypi.org/project/khoj/, https://community.obsidian.md/plugins/khoj
- Basic Memory: https://github.com/basicmachines-co/basic-memory, https://pypi.org/project/basic-memory/
- Mem0: https://github.com/mem0ai/mem0, https://docs.mem0.ai
- Graphiti: https://github.com/getzep/graphiti, https://docs.falkordb.com/agentic-memory/graphiti-mcp-server.html
- Letta: https://docs.letta.com, https://github.com/letta-ai/letta
- Cognee / Hindsight comparisons: https://vectorize.io/articles/hindsight-vs-cognee (vendor-written, treat with care)
- OpenClaw security: https://www.paloaltonetworks.com/blog/network-security/why-moltbot-may-signal-ai-crisis/, https://www.esecurityplanet.com/threats/over-41-of-popular-openclaw-skills-found-to-contain-security-vulnerabilities/
- MCP 2026-07-28: https://blog.modelcontextprotocol.io/posts/2026-07-28/, https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization
- Agent Skills: https://agentskills.io, https://www.anthropic.com/news/donating-agent-skills-to-the-agentic-ai-foundation
- node:sqlite: https://nodejs.org/download/release/v26.13.0/docs/api/sqlite.html
- sqlite-vec releases: https://github.com/asg017/sqlite-vec/releases
- Obsidian Bases: https://obsidian.md/changelog/2026-10-01-desktop-v1.14.4/
- Cytoscape.js: https://js.cytoscape.org/ ; Sigma.js: https://www.sigmajs.org/
