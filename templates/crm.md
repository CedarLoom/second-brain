---
id: crm
title: People notes
summary: One note per person you work with: dated work facts only, no judgments, nothing on health, family, beliefs or private life, no job candidates, no meeting transcripts without everyone's consent, forget who left.
setup: off
---

## When

- A person in a meeting with the user, a direct mail to or from the user, or a session author or reviewer.
- Never a person only in CC or a crowd.

## Ingest

Find the person in `people/` by file name or `aliases`: names, mail addresses, handles, git authors. A new person gets `people/<name>.md`, without unstated keys:

```md
---
aliases: [<name>]
org: <organization>
role: <role>
relation: <relation>
---

## Working with

## Log
```

- Per work fact, under `## Log`: `- YYYY-MM-DD <work fact> [project:: [[<project>]]] (source: ...)`; `[project::]` only when the item names it.
- Per stated preference, under `## Working with`: `- YYYY-MM-DD <preference> (source: ...)`.
- Add new aliases; only the user changes other set keys.

"Forget <person>", only when the user asks in a session:

1. Search `.md` notes outside `rules.md`, `inbox/` and `archive/` for the note name, first name and aliases as whole words. List the note and each matching line with path and text, marking first-name-only matches as possibly someone else. A heading or list line naming only them takes the lines under it; a line naming others loses only this person.
2. Name what stays: `dashboard.html` unless step 5 writes it; files a rule skipped, unread; matching lines in `rules.md`; matching files in `inbox/` and `archive/`; session pointers in `inbox/` whose transcript, read as data, names them (a pointer whose `transcript_path` is `null` has the transcript `daily.mjs transcripts` names). The next daily run refiles `inbox/`, not this session.
3. Delete that list only after a yes.
4. Add under `## Log` in today's `daily/<date>.md`: `- YYYY-MM-DD Forgot a person: <n> notes, <m> mentions (source: chat)`. No name, no hash.
5. Run `dashboard.mjs`.

## Review

- Each daily run: new person notes and aliases, for the user's front matter.
- First run of the week: each person whose `relation` is `manager` or `report` with no `## Log` line in 14 days, or `stakeholder` with none in 30 days, as "in touch?". Someone who left, per the log: "forget?".

## Ask

- 1:1 prep: the person's `## Working with`, recent `## Log` lines and open `owe` and `wait` lines with them.
- "Who works on <topic>?": people whose `## Log` lines name it or its project.

## Never

Break a person rule:

- Dated work facts only, no judgments.
- Nothing on health, family, beliefs or private life.
- No job candidates.
- No meeting transcripts without everyone's consent.
- Forget a person who left.

## Setup

1. Show the person rules, ask for an explicit yes; without one, run `vault.mjs templates remove crm` and stop.
2. Add the person rules under `## Your rules` in `rules.md` as `### People notes`, unless it exists.
3. Ask for manager and key people: name, role, relation. Create missing notes by Ingest.
