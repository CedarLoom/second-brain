# ADR-005: career tracking lives only in second-brain

Status: accepted, 2026-12-11.

## Context

track-record keeps career evidence in its own store, `~/track-record/wins/`, while the vault keeps `## Wins` lines. Its `log` mode diffs the two by a model routine. Review criteria live twice (`goals.md` through the employer skill, `criteria.md` through the criteria mode), and so do reminders and host packaging ([target-architecture.md §2.4](../architecture/target-architecture.md)).

## Decision

- Career tracking becomes a capability of second-brain. The eight modes (log, digest, harvest, challenge, criteria, case, next, brag) become the `career` skill, which reads and writes achievement lines in the vault through the core.
- Achievements, praise and asks are lines under `## Wins` with the fields of [data-model.md §2](../architecture/data-model.md). Digests, cases and brag documents are derived documents under `career/`, never a second record.
- `criteria.md` merges into `goals.md ## Review criteria`.
- `CedarLoom/second-brain` becomes the monorepo with core and capability packages. No standalone track-record package or distribution exists; the `CedarLoom/track-record` repository gets archived.
- `sb import track-record` migrates existing data with a dry run. It never deletes `~/track-record/`; the user does after checking.

## Consequences

- One record for career evidence; career reports become queries.
- One schema, one release train, one test suite and one set of host manifests.
- Breaking for track-record users: `~/track-record/` is no longer read after import, `TRACK_RECORD_HOME` is removed and `nudge.sh` is replaced by `sb brief` reminders or Hermes cron.
- Seen-by stays names in the vault and renders as roles in career outputs, as track-record does today.

## Rejected options

From [migration-plan.md §2](../architecture/migration-plan.md):

- **Two repositories with a shared backend package:** ongoing cross-repository coordination for a single maintainer.
- **One repository, one plugin:** no packages, so hosts without the plugin get no CLI or MCP server through npm.
- **second-brain core with track-record as a dependent plugin:** two release trains, same cost as the shared package.
- **A new repository replacing both:** costs the second-brain name, stars, issues and history for no gain.

## Sources

- [migration-plan.md](../architecture/migration-plan.md) §2, §3, §5, §6
- [target-architecture.md](../architecture/target-architecture.md) §1, §2.2, §5.9
- [data-model.md](../architecture/data-model.md) §2
