---
id: worklog
title: Work log and wins
summary: Records what you did and what it changed, dated and sourced, so a review or promotion case starts from evidence.
setup: on
---

## When

- A session ships something: a merged pull request, a release, a fixed incident or a finished document.
- A mail or a meeting credits the user.
- The user says "log that".

## Ingest

Add one line under `## Wins` in `projects/<name>.md` when the win belongs to a project, else in today's `daily/<date>.md`. The date is the day of the win, else of its source:

```md
- YYYY-MM-DD <what> [kind:: <kind>] [effect:: <what changed>] [criterion:: <name>] (source: ...)
```

- `kind` is one of `delivery`, `collaboration`, `docs`, `company` and `learned`.
- An unknown effect leaves out `[effect::]`. Never guess an effect.
- The user's answer to "effect yet?" adds `[effect:: <what changed>]` and its source to that win's line, such as `(source: mail 2026-12-01 "Release"; chat)`.
- Credit by others adds `[seen:: <person>]`.
- `[criterion::]` takes only a name from `### Criteria` under `## Review criteria` in `goals.md`. No name fits: leave the field out.
- The same win from two sources stays one line. A session adds the second source to that line, such as `(source: chat; mail 2026-12-01 "Release")`. The daily run only adds lines, so it leaves a win already under `## Wins` as it is.

## Review

First run of the week, under the pack's heading:

- The wins of the last 7 days, each with its note.
- Wins older than 14 days without `[effect::]`, each as "effect yet?".
- Each goal in `goals.md` and each criterion under `### Criteria` that no win of the last 30 days serves. A win serves a goal when its line or its project note names the goal, and a criterion by its `[criterion::]`.
- When a date under `### Review dates` in `goals.md` is 22 to 28 days away: "review in 4 weeks: build the brag document?".

## Ask

- Wins by period or by project, each cited by its note and line.
- "Brag document for <period>": open with the goals from `goals.md`, then the wins of the period grouped by `kind`, or by `criterion` when the user asks, each cited. The brag document is built for the reply and written to no file.
- A wins answer or brag document quotes no note in `people/`.

## Never

- Quote a note in `people/` in a win or brag document, or anything `rules.md` keeps out.
- Post, send or share the log.

## Setup

1. Ask for the year's goals, each with its target date. Write each under `## Goals` in `goals.md`:

   ```md
   ### <goal>
   Target: YYYY-MM-DD
   ```

2. Ask for the audience: the people who should see the user's work. Write one line per person under `## Audience` in `goals.md`, such as `- <person>`.

Ask only for what `goals.md` lacks, and keep the goals and people already in it.
