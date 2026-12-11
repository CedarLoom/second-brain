# ADR-001: The vault is canonical, the index is derived

Status: accepted, 2026-12-11.

## Context

second-brain keeps knowledge as plain Markdown in an Obsidian-compatible vault. Agents read files to answer questions; no query layer exists. Search, relationship traversal, temporal queries and the dashboards need structured access. Option E in [target-architecture.md §4](../architecture/target-architecture.md) scored 182 of 205 against ten weighted goals; the next option, database-first, scored 145.

## Decision

- The vault is the single source of truth. Every fact has one home: a line or a front-matter key in one note.
- Entities are notes, records are lines ([data-model.md §1](../architecture/data-model.md)).
- A SQLite index (`node:sqlite`, FTS5, item and link tables) is derived from the vault. `sb index rebuild` recreates it at any time; deleting it loses nothing.
- Audit log, content hashes and the index live in the config folder, outside the vault.
- Derived views (dashboard, weekly status, digests, brag documents, cases) are rendered, never truth. Stored ones carry a `derived_from` key.

## Consequences

- The data stays plain Markdown in git, editable in Obsidian or any editor, with history and undo.
- Markdown has no transactions, foreign keys or concurrency control. Agent writes get them from one core ([ADR-002](002-one-write-gateway.md)). Concurrent edits by the user's editor or a sync tool stay an open question (Q6 in target-architecture.md §5.15).
- Queries read the index, so it must follow edits made outside the core, by mtime and hash.
- If most edits come from agents and Obsidian is used read-only after six months, database-first becomes competitive. The core API keeps that switch cheap, because no client touches files.

## Rejected options

- **A. Markdown-first, status quo improved** (132 of 205): no index for retrieval, no line ids for history, and the model stays the enforcement engine for formats.
- **B. Database-first, Markdown exported** (145): breaks Obsidian editing or needs two-way sync, raises migration cost, and PostgreSQL adds a server for one user.
- **C. Split canonical, database for records and Markdown for documents** (130): two canonical stores to keep consistent, the most custom work.
- **D. Existing infrastructure as the store** (84 to 135): Hermes memory providers, Khoj, Basic Memory or Graphiti. Each is either conversational memory rather than an auditable record, a server to operate, or a format without our source, rule and career semantics ([research-and-comparison.md §2](../architecture/research-and-comparison.md)).
- **A graph or vector database:** not justified at personal scale; a `links` table with recursive queries covers traversal ([research-and-comparison.md §3](../architecture/research-and-comparison.md)).

## Sources

- [target-architecture.md](../architecture/target-architecture.md) §1, §4, §5.4
- [data-model.md](../architecture/data-model.md) §1, §6, §7
- [research-and-comparison.md](../architecture/research-and-comparison.md) §3
