# Data model

The vault is canonical; the index is derived. This document defines both. It extends `templates/core.md` of second-brain [existing] rather than replacing its vocabulary, so existing vaults stay readable.

## 1. Storage decision per kind

| Kind | Canonical form | Why |
|---|---|---|
| Project, Person, Organization, Research document, Proof of concept | Note (file) with front matter | Entities a human opens, links and edits |
| Goals, audience, review criteria, competency levels | `goals.md` sections | Small, edited by hand, read every session |
| Rules | `rules.md` | Human-owned policy |
| Task, Commitment, Decision, Log event, Achievement, Claim | One line under a named heading of an entity note | Additive, dated, cheap to write, Obsidian Tasks/Dataview compatible |
| Meeting | `### HH:MM title` block under `## Meetings` in `daily/<date>.md` | Existing shape |
| Source (research) | Front-matter list in the research note + `(source: …)` on lines | Keeps URL, published and retrieved dates with the doc |
| Derived views (weekly status, digests, brag, case, dashboard) | `views/` or `career/` notes with `derived_from`, or not stored | Never truth |
| Agent memory | Inside each host (Hermes `MEMORY.md`/`USER.md`, …) | Not authoritative |
| Audit, hashes, index | Config folder (`$SECOND_BRAIN_HOME`), outside the vault | Machine state, per device |

## 2. Entities and records

Fields marked **new** are proposed; others exist today.

### Notes (entities)

| Entity | Path | Front matter |
|---|---|---|
| Project | `projects/<name>.md` or `projects/<name>/<name>.md` | `date`, `status` (active/paused/done), `people`, `aliases`, `repos`, `keywords`, `refs`, `merged_into`, **`org`**, **`goals`** (list of goal ids) |
| Person (crm on) | `people/[<group>/]<name>.md` | `date`, `aliases`, `org`, `role`, `relation`, `merged_into`, **`consent`** (date the crm consent covered this person, set by core) |
| Organization **new, optional** | `orgs/<name>.md` | `aliases`, `kind` (employer, customer, vendor, community). Until a note exists, an org is the distinct value of `org` fields |
| Research document | `research/[<topic>/]<slug>.md` | `date`, `project`, **`sources`**: list of `{id, url, title, published, retrieved}`, **`status`** (draft/current/outdated) |
| Daily note | `daily/<date>.md` | `date` |
| Goals | `goals.md` | sections `## Goals` (lines with **`^g-` ids** and `[due::]`), `## Audience`, `## Review criteria` (**adds** `### Levels`, `### Review dates`, `### Scale` from track-record's criteria template) |

### Line records

All agent-written lines end with `(source: …)` and, **new**, a block id ` ^<prefix><base36>` after the source. Prefixes: `t` task, `c` commitment, `d` decision, `l` log, `a` achievement, `k` claim, `m` meeting.

| Record | Heading | Shape (example) |
|---|---|---|
| Task | `## Tasks` | `- [ ] Send billing draft [due:: 2026-12-09] [ref:: JIRA-12] (source: mail 2026-12-05 "Billing draft") ^t8f2k1` |
| Commitment | `## Commitments` | `- [ ] Pricing review [owe:: [[Riya Patel]]] [due:: 2026-12-11] (source: chat 2026-12-08) ^c3n9q0` |
| Decision | `## Decisions` | `- 2026-12-10 Keep old checkout until March [status:: accepted] **[supersedes:: ^d1a2b3]** (source: chat) ^d7xk2p` |
| Log event | `## Log` | `- 2026-12-09 Moves to platform team in January [project:: platform] (source: chat) ^l0p9zz` |
| Achievement | `## Wins` | `- 2026-12-09 Shipped new billing page [type:: win] [kind:: delivery] [effect:: support tickets down a third] [part:: built the page and the migration] [seen:: Riya Patel] [criterion:: Customer impact] [goal:: ^g-cust] (source: chat) ^a5m1rt` |
| Praise | `## Wins` | `- 2026-11-20 Thanked for incident write-up [type:: praise] [kind:: docs] [said:: clearest postmortem this year] [seen:: Sam Lee] (source: notes) ^a2w7nc` |
| Ask | `## Wins` | `- 2026-09-10 Asked to lead billing project [type:: ask] [kind:: company] [asked:: lead billing next quarter] [answer:: yes from Q1] (source: notes) ^a9d4hs` |
| Claim | `## Claims` in a research note | `- [claim:: Paylane fees drop above 10k tx/month] [status:: supported] [confidence:: medium] [src:: s2] (source: dig 2026-12-10) ^k4r8vj` |
| Meeting | `## Meetings` in daily note | `### 10:00 Billing sync ^m6b0te` + outcome lines |

New inline fields: `type` (win/praise/ask, default win), `part`, `said`, `asked`, `answer`, `goal`, `supersedes`, `reopens` (on tasks), `claim`, `status` (on claims: hypothesis/supported/refuted/outdated), `confidence` (low/medium/high), `src` (source id inside the note's `sources`).

Track-record field mapping: Type→`type`, Kind→`kind`, Result→`effect`, My part→`part`, Seen by→`seen` (names in vault; roles when rendered for career outputs), Criteria→`criterion` (repeatable: one `[criterion:: …]` per value on the line; the index stores it in `fields` as a JSON array, also with one value), Said→`said`, Asked→`asked`, Answer→`answer`, Source→`(source: …)` (URL kept).

## 3. Relationships

| Relation | Expressed as | Index edge |
|---|---|---|
| line ∈ entity | the note the line sits in | `belongs_to` |
| project ↔ person | `people` front matter, `[[links]]` in lines, `owe`/`wait`/`seen` | `involves` |
| person → org, project → org | `org` | `member_of`, `for_org` |
| achievement → criterion | `criterion` | `evidences` |
| achievement/project → goal | `goal`, `goals` | `advances` |
| decision → decision | `supersedes` | `supersedes` |
| claim → source | `src` | `cites` |
| any → any | `[[wikilink]]` or `[[note#^id]]` | `links_to` |
| line → origin | `(source: …)` with archive path, URL, session id | `derived_from` |
| note → note | `merged_into` | `merged_into` |

## 4. Identity

- **Notes:** vault-relative path is the id; names unique per kind (health check exists); aliases resolve.
- **Lines:** block id assigned by the core on write. Lines without an id (user-written lines and lines written before block ids) get a provisional index id `h:<sha1(note,normalized text,n)>`, where `n` counts earlier lines in the same note with the same normalized text. Two identical lines therefore get two ids, and a rebuild gives each the same id again while their order holds. The normalized text is the line's text and source with runs of blanks as one blank, without the list marker, checkbox, Tasks plugin fields, `[completion::]` and `[cancelled::]` fields and block id, so a tick in the emoji or the Dataview format keeps the id. A block id that a second line repeats, such as a copied line, stays with the first line in path order; the copy gets a provisional id. The core adds a block id to an existing line only inside an allowed in-place edit of that line (tick, supersede).
- **External:** `ref` (tracker URL/id) on tasks/decisions; `refs` on projects.
- Index ids are stable across rebuilds because they derive from block ids or content.

## 5. Temporal model

| Concept | Source | Index column |
|---|---|---|
| When it happened | leading date of the line, meeting date, `due`, `completion` | `occurred_on` |
| When it was recorded | git commit time of the line's first appearance (via `git log -S` during rebuild, cached) or source date | `recorded_at` |
| Current state | open/closed marker, `status` in front matter, decision `status`, claim `status` | `state` |
| Validity | decision accepted → superseded by successor date; task `created` (else `recorded_at`) → `completion` or `cancelled` date | `valid_from`, `valid_to` |
| History | superseded lines remain; git history keeps every prior file version | `history` view via git |

Rules: never overwrite to change a fact; write a new dated line and mark the old one (`superseded`, `outdated`, `refuted`). The index answers "as of" questions by filtering on these columns.

Tasks: a task line is open from `valid_from` until its `valid_to`. The core never un-ticks or un-cancels a line: reopening a closed task writes a new task line with `[reopens:: ^<old id>]` and keeps the closed one. A task created on 2026-10-01, cancelled on 2026-11-02 and reopened on 2026-11-20 is therefore two lines: one open from 2026-10-01 to 2026-11-02, one open from 2026-11-20. "Open on date X" selects task lines with `valid_from <= X` and `valid_to` empty or later than X. A user who un-ticks a line by hand changes it in place; the index then knows only its current interval.

## 6. Current, historical, events, documents, derived, agent memory

- **Current state:** entity front matter + open lines.
- **Historical state:** superseded/closed lines + git.
- **Events:** dated `## Log`, meetings, achievements.
- **Documents:** research notes, poc notes, meeting outcome text.
- **Derived views:** index tables, dashboard JSON, `views/` and `career/` notes (with `derived_from`).
- **Agent memory:** outside the vault.

## 7. Index schema (SQLite)

```sql
PRAGMA journal_mode = WAL;

CREATE TABLE notes (
  path TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL,
  status TEXT, org TEXT, date TEXT, front JSON NOT NULL,
  mtime INTEGER NOT NULL, hash TEXT NOT NULL
);
CREATE TABLE aliases (alias TEXT NOT NULL, path TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
  PRIMARY KEY (alias, path));

CREATE TABLE items (
  id TEXT PRIMARY KEY,                -- block id or h:<hash>
  kind TEXT NOT NULL,                 -- task|commitment|decision|log|achievement|claim|meeting
  note TEXT NOT NULL REFERENCES notes(path) ON DELETE CASCADE,
  heading TEXT NOT NULL, line INTEGER NOT NULL, text TEXT NOT NULL,
  state TEXT,                         -- open|doing|done|cancelled|accepted|superseded|hypothesis|...
  occurred_on TEXT, due TEXT, completed_on TEXT, recorded_at TEXT,
  valid_from TEXT, valid_to TEXT,
  fields JSON NOT NULL,               -- all inline fields
  source TEXT, author TEXT            -- author: agent|user (has source suffix or not)
);
CREATE INDEX items_kind_state ON items(kind, state);
CREATE INDEX items_dates ON items(occurred_on, due);

CREATE TABLE links (
  src TEXT NOT NULL, dst TEXT NOT NULL, rel TEXT NOT NULL,   -- ids or note paths
  PRIMARY KEY (src, dst, rel)
);
CREATE INDEX links_dst ON links(dst, rel);

CREATE VIRTUAL TABLE fts USING fts5(id UNINDEXED, kind UNINDEXED, note UNINDEXED, text, tokenize = 'unicode61 remove_diacritics 2');

CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT);      -- schema_version, vault_head, built_at
CREATE TABLE daily_counts (date TEXT PRIMARY KEY, open INTEGER NOT NULL, done INTEGER NOT NULL);  -- loaded from tasks.csv on every rebuild
-- optional (phase 8): CREATE TABLE embeddings (id TEXT PRIMARY KEY, model TEXT, vec BLOB);
```

Example queries:

```sql
-- everything connected to a project, two hops
WITH RECURSIVE hop(id, depth) AS (
  SELECT 'projects/billing-page.md', 0
  UNION SELECT CASE WHEN l.src = hop.id THEN l.dst ELSE l.src END, depth + 1
  FROM links l JOIN hop ON l.src = hop.id OR l.dst = hop.id WHERE depth < 2)
SELECT DISTINCT id FROM hop;

-- evidence per criterion in a half year, with and without effect; a win with two criteria counts in both
SELECT c.value AS criterion,
       count(*) AS wins, sum(json_extract(i.fields,'$.effect') IS NOT NULL) AS with_effect
FROM items i, json_each(i.fields,'$.criterion') c
WHERE i.kind='achievement' AND i.occurred_on BETWEEN '2026-07-01' AND '2026-12-31'
GROUP BY c.value;
```

## 8. Tool interface examples (MCP / CLI / HTTP share these schemas)

```ts
// packages/schema/src/tools.ts (excerpt)
export const AchievementAdd = z.object({
  date: IsoDate,                       // when it happened
  what: z.string().min(3).max(200),
  type: z.enum(['win', 'praise', 'ask']).default('win'),
  kind: z.enum(['delivery', 'collaboration', 'docs', 'company', 'learned']),
  effect: z.string().optional(), part: z.string().optional(),
  said: z.string().optional(), asked: z.string().optional(), answer: z.string().optional(),
  seen: z.array(PersonRef).default([]), criteria: z.array(z.string()).default([]),
  goal: BlockId.optional(),
  project: NoteRef.optional(),         // else today's daily note
  source: SourceRef,                   // required: chat | mail | session | url | notes
});
export const WriteResult = z.object({
  id: BlockId, note: NotePath, line: z.number(), text: z.string(),
  skipped: z.enum(['duplicate', 'rule']).optional(), rule: z.string().optional(),
});
```

```
$ sb achievement add --date 2026-12-09 --what "Shipped new billing page" --kind delivery \
    --effect "support tickets down a third" --seen "Riya Patel" --project billing-page --source chat --json
{"id":"a5m1rt","note":"projects/billing-page.md","line":42,"text":"- 2026-12-09 Shipped ..."}

$ sb search "pricing review" --kind commitment --state open --json
$ sb related projects/billing-page.md --depth 2 --json
$ sb timeline --person "Sam Lee" --since 2026-10-01
```

MCP tool names mirror CLI paths (`achievement_add`, `search`, `related`, `timeline`). HTTP: `POST /v1/achievements`, `GET /v1/search?q=…`, `PATCH /v1/tasks/{id}` (state only).

## 9. Event model (internal)

The core emits typed events after each write, committed or not; consumers are the index (incremental sync), the audit log, the dashboard regenerator and, optionally, a webhook to Hermes.

```ts
type VaultEvent =
  | { type: 'item.added'; id: string; kind: ItemKind; note: string; client: string; at: string }
  | { type: 'item.state_changed'; id: string; from: string; to: string; client: string; at: string }
  | { type: 'decision.superseded'; id: string; by: string; at: string }
  | { type: 'note.created'; path: string; kind: NoteKind; at: string }
  | { type: 'person.forgotten'; count: number; at: string }   // no name in the event
  | { type: 'rule.blocked'; rule: string; tool: string; at: string };
```

Events are not a second store: they are emitted, logged (ids only) and dropped. Rebuild never depends on them.

Each gateway batch appends one line to `audit.jsonl` in the config folder (mode 0600), without note text or path: `{"at":"2026-12-12T09:00:00.000Z","client":"cli","op":"append","ids":["l0p9zz"],"commit":"<sha>"}`. The batch commits to the vault's own repository inside the vault lock, with the message `<client>: add <ids> to <note>`, and holds only the note. When there is no commit, `commit` is null and `uncommitted` says why: `no-repository` (no `.git` in the vault; the core never runs `git init`), `detached-head`, `note-not-clean` (the note has changes that are not in HEAD, which the commit would carry, or HEAD does not hold it under that path) or `commit-failed`.

## 10. Configuration

```jsonc
// $SECOND_BRAIN_HOME/config.json
{
  "vault": "~/second-brain",
  "brain": { "kind": "work", "label": "Acme work" },            // new
  "templates": ["worklog", "commitments", "crm", "career", "research"],
  "people": "names",
  "consent": { "crm": "2026-12-09" },                             // new, set by setup
  "sessions": { "allow": ["~/work"] },
  "offline": false,
  "dashboard": "on",
  "index": { "path": "index.sqlite", "semantic": false },        // new
  "git": { "autocommit": true, "remote_check_days": 7 },          // new
  "clients": {                                                    // new: HTTP tokens → scopes
    "hermes-home": { "scope": "propose", "kinds": ["task", "commitment", "achievement", "log"] }
  },
  "llm_policy": "Only hosts approved by employer rules may read this brain"   // new, shown at session start
}
```

## 11. Document organization

```
vault/
├── inbox/ archive/            unchanged
├── projects/ people/ orgs/    entities (orgs/ new, optional)
├── daily/                     daily notes, meetings, reviews
├── research/                  research docs with sources + claims
├── career/                    derived: digests/, cases/, brag/ (from track-record), derived_from set
├── views/                     other derived drafts, optional
├── poc/
├── goals.md rules.md
├── Home.md *.base             Obsidian views (generated from schema)
└── .git/                      history (core autocommit)
```
