# Migration plan

Breaking changes are allowed. The guiding rule from both repos' AGENTS.md applies: **clean slate**: a replacement removes the old form and every reference to it, with no shims. Data migration is the exception: user data is always migrated by a command, with a dry run, never by silent rewrite.

## 1. Existing assets

| Asset | second-brain | track-record |
|---|---|---|
| Data formats | vault Markdown (front matter, Dataview inline fields, sections), `config.json`, `filed-hashes.txt`, `tasks.csv`, `daily-plan.json`, session pointer JSON | `wins/YYYY-MM.md` entry blocks, `digests/`, `case/`, `brag/`, `criteria.md`, `no-review-nudge` |
| User config | `$SECOND_BRAIN_HOME/config.json` (vault, thresholds, templates, sessions, people, dashboard, offline, exports) | `TRACK_RECORD_HOME` env var |
| Skills | ask, brain-setup, daily, dig, employer, ingest, poc, templates, weekly | track-record (8 modes in references/) |
| Hooks | `hooks/core.mjs` + `hook.mjs --host`; Claude Code, Codex, Antigravity, Copilot CLI manifests | `nudge.sh`, `antigravity.sh`, Claude Code JSON |
| Templates | `templates/core.md`, packs worklog/crm/commitments/where | `assets/win-template.md`, `criteria-template.md` |
| Workflows | daily run (headless cron/launchd), weekly, exports folder, health answers/undo | modes |
| Tests | Vitest (9 files), skill evals (ask, daily, employer, ingest) | shell tests (nudge, modes, header), prompt-graded evals (11 cases) |
| Docs | README (46 KB), docs/obsidian.md, design/dashboard.html | README, GLOSSARY |
| Integrations | Obsidian setup, exports folder, CedarLoom poc, track-record consumer | Hermes via skills dir, second-brain vault reader, `gh` for harvest |
| Release | none (main branch install) | release-please, release zip for claude.ai |

## 2. Repository restructuring

### Options considered

| Option | Versioning/releases | Duplication | Install | Verdict |
|---|---|---|---|---|
| 1. Two repos, shared backend package | two trains + a shared package to version | schema copied or depended on | two plugins | Ongoing cross-repo coordination for a single maintainer |
| 2. Merge into one repo, one plugin | one train | none | one plugin | Loses track-record's standalone audience |
| 3. Core + domain packages in one repo | one train, packages versioned together | none | one plugin + optional packages | Good |
| 4. second-brain core, track-record as plugin | two trains | plugin depends on core version | two plugins | Same as 1 |
| 5. New repo replacing both | new history, redirects | none | one plugin | Costs the second-brain name, stars, issues for no gain |

**Decision: 3, with a generated distribution for track-record.** second-brain becomes the monorepo (no new repository: its name already describes the product, its issues and history carry over). track-record keeps its repo, README, releases and website page, but its contents are produced by the monorepo's release workflow:

- `skills/career/` is copied into `track-record/skills/track-record/` with a `standalone` reference that explains the vault-less mode.
- Standalone mode (claude.ai upload, `~/.agents/skills` without the plugin) keeps working by the existing "where no folder persists, return entries in a code block" path; with a shell but no vault, it calls `npx @cedarloom/second-brain init --minimal` to create a minimal vault (goals.md + daily/) and writes achievements there. One format everywhere.

Consequences:

| Area | Effect |
|---|---|
| Versioning | one version for all packages (release-please manifest mode); the track-record distribution carries the same version |
| Releases | one release workflow publishes npm packages (`@cedarloom/second-brain` CLI/MCP), plugin marketplaces, and pushes the generated track-record tree via a PR to that repo |
| Dependencies | runtime: `yaml`, `zod`, MCP SDK, Fastify (server only), React stack (ui only); `node:sqlite` built in |
| Installation | plugin install unchanged for Claude Code/Codex/Antigravity/Copilot CLI; `npx @cedarloom/second-brain` for CLI/MCP; Hermes: MCP config + skills dir |
| User configuration | one config; `TRACK_RECORD_HOME` read once by the importer, then ignored |
| Agent compatibility | improves: MCP + skills work in OpenCode, Cursor and Hermes without per-host code |
| Documentation | one docs site section; track-record README becomes a short page pointing to the career capability |
| Testing | one Vitest suite + golden vaults; evals merged under `evals/` with one runner |
| Distribution | plugin marketplaces, npm, track-record release zip, `npx skills add` |
| Maintenance | one CI, one dependency set, one Dependabot config |

## 3. Data migration

All migrations are commands with `--dry-run` (prints a diff) and write through the core (ids, sources, audit, git commit).

| Step | Command | What it does |
|---|---|---|
| M1 | `sb migrate vault` | Adds `.git` if missing (asks), writes schema version to config, creates missing `.base` files. Changes no existing file in the vault: existing lines keep no block id and get provisional index ids (data-model.md §4); an existing `.base` file stays as the user left it |
| M2 | `sb import track-record [--home <dir>]` | Reads `wins/*.md` entries; for each: matches an existing vault win (same date + normalized title, or the mapping rules of `log` mode) → adds missing fields as an `achievement_update` proposal; else writes a new achievement line into the project note named by its Source link or keywords, else into `daily/<date>.md`, with `(source: <entry's Source URL>, track-record import <file>)`: the URL stays first as data-model.md §2 requires, the import file follows as provenance. An entry without a Source URL gets `(source: track-record import <file>)`. Seen-by roles stay roles (`[seen:: my manager]`) |
| M3 | same command | `criteria.md` → `goals.md ## Review criteria` (+ `### Levels`, `### Review dates`, `### Scale`); conflicts with criteria already written by the employer skill are listed for a yes/no, never merged silently |
| M4 | same command | `digests/`, `case/`, `brag/` → `career/` as derived documents with `derived_from: track-record import`; private prep files get mode 0600. Git stores no file mode, so a checkout or clone restores them as 0644 under umask 022: the import adds `post-checkout` and `post-merge` hooks to the vault's `.git/hooks` that reapply 0600 (where a hook of that name exists, it prints the line to add instead), and after a fresh clone `sb doctor` reapplies it and reports each file it fixed |
| M5 | same command | `no-review-nudge` → `config.reminders.review = false` |
| M6 | `sb index rebuild` | Builds the index; prints counts per kind for the user to compare |
| M7 | manual | User deletes `~/track-record/` after checking; the importer never deletes it |

Rollback: every step is one git commit in the vault; `git revert <commit>` restores the vault. M1 and M5 also change `$SECOND_BRAIN_HOME/config.json`, which lies outside the vault: each first copies it to `config.json.m1.bak` or `config.json.m5.bak`. To roll back, revert the vault commits, copy the backup of the earliest step you revert over `config.json`, then run `sb index rebuild`.

## 4. Feature migration

| Feature | From | To | Breaking? |
|---|---|---|---|
| Filing rules (formats) | `templates/core.md` prose | `packages/schema` + shorter `core.md` judgement guide | yes (packs re-written) |
| Daily run | `/daily` skill + `daily.mjs` | `daily` skill calling `sb inbox *`, `sb health`, record tools | same user command |
| Rules screen | `rules.mjs screen` on inbox | core screen on every write + inbox | stricter |
| Dedup by hash | `filed-hashes.txt` | same file, core-owned | no |
| Health + undo ids | `health.mjs`, `daily.mjs answer/undo` | `sb health`, `sb answer`, `sb undo` | command rename |
| Dashboard | `dashboard.mjs` reading the vault | `packages/dashboard` reading the index | output same |
| Session pointers | `hooks/core.mjs` | `hosts/*` + core | no |
| Obsidian setup | `obsidian.mjs`, `tools.json` | unchanged logic in `packages/core/obsidian` | no |
| ask / dig / weekly / ingest / employer / templates / brain-setup / poc | skills reading files | skills calling tools; `dig` renamed `research` in one release with a changelog note, no alias (clean slate) | rename |
| track-record modes | skill over `~/track-record` | `skills/career` over tools | data moved |
| track-record reminder | `nudge.sh` | session-start context from `sb brief --reminders` (all hosts via hook core) or Hermes cron | yes |
| harvest (Claude Code only) | `gh` in skill | `career harvest` using `gh`; also reads cedarloom watcher task output when present | no |

## 5. Breaking changes (announce in one release)

1. Agents must write through tools; the guard hook blocks the hosts' file-edit tools on vault paths (opt-out flag for debugging). It does not block shell writes (target-architecture.md §5.6).
2. New agent-written lines carry block ids; existing lines stay unchanged.
3. `~/track-record/` is no longer read after import; `TRACK_RECORD_HOME` removed.
4. Script paths `scripts/*.mjs` replaced by `sb` subcommands; scheduler lines in user crontabs must change (`sb` prints the new line in `sb doctor`).
5. `dig` → `research`; `brain-setup` → `setup`.

## 6. Deprecation decisions

| Item | Decision |
|---|---|
| `track-record` repo | keep as generated distribution; archive only if the standalone audience disappears |
| `criteria.md` | removed after import |
| `nudge.sh`, `antigravity.sh` | removed |
| Gemini CLI support | already replaced by Antigravity (#36) |
| `tasks.csv` trend file | kept in the config folder as the durable store of dated counts, core-owned; every index rebuild loads it into the `daily_counts` table, so M6 keeps the trend history |
| `scripts/` folder | removed after porting |
| Prompt-graded evals | kept for judgement skills; formatting assertions move to unit tests |

## 7. Tests to carry over

- second-brain Vitest suites become package tests; their fixtures become golden vaults (`test/golden/*`), asserting parse → serialize round-trip is byte-identical.
- Skill eval fixtures (ask, daily, employer, ingest) and track-record eval cases (brag, case, challenge, criteria, digest, harvest, log, log-check-in, log-keeps, log-vault, next) move to `evals/`, re-seeded as vaults instead of `~/track-record` folders.
- New: MCP contract tests (tool schemas), guard hook tests, importer tests on the track-record eval seeds.
