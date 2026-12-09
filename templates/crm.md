---
id: crm
title: People notes
summary: One note per person you work with, by the person rules: dated work facts only, no judgments, nothing on health, family, beliefs or private life, no job candidates, no meeting transcripts without everyone's consent, forget who left.
setup: off
---

## When

- A person in a meeting with the user, a direct mail to or from the user, or a session author or reviewer.
- Never a person only in CC or in a crowd.

## Ingest

Find the person in `people/` by file name or `aliases`: names, mail addresses, handles, git authors. A new person gets `people/<name>.md`, without unstated keys:

```md
---
aliases: [<name>, <mail address>]
org: <organization>
role: <role>
relation: <relation>
---

## Working with

## Log
```

- Per work fact, under `## Log`: `- YYYY-MM-DD <work fact> [project:: [[<project>]]] (source: ...)`; `[project::]` only when the item names it.
- Per stated preference, under `## Working with`: `- YYYY-MM-DD <preference> (source: ...)`.
- Add a new alias. Other set keys change only by the user.

"Forget <person>", only on the user's own request in a session:

1. Search `.md` notes outside `rules.md`, `inbox/` and `archive/` for the note name, first name, aliases and handles as whole words. List the note and each match by path. A heading or list line takes the lines under it; a line naming others loses only this person.
2. Leave `inbox/skipped/` and `skipped.log` unread. Name what stays: matching lines in `rules.md`, files in `inbox/` and `archive/`, and session pointers in `inbox/` whose transcript names them. The next daily run refiles `inbox/` but not this session.
3. Ask for a yes to that list; only then delete it.
4. Add under `## Log` in today's `daily/<date>.md`: `- YYYY-MM-DD Forgot a person: <n> notes and <m> mentions deleted (source: chat)`. No name, no hash.

## Review

- Each daily run: new person notes and aliases, for the user's front matter.
- First run of the week: each person whose `relation` is `manager` or `report` with no `## Log` line in 14 days, or `stakeholder` with none in 30 days, as "in touch?". A person whose log says they left, as "forget?".

## Ask

- 1:1 prep: the person's `## Working with`, recent `## Log` lines and open `owe` and `wait` lines with them.
- "Who works on <topic>?": people whose `## Log` lines name it or its project.

## Never

Break a person rule:

- Dated work facts only, no judgments.
- Nothing on health, family, beliefs or private life.
- No notes on job candidates.
- No meeting transcripts without everyone's consent.
- Forget a person who left.

## Setup

1. Show the person rules, ask for an explicit yes; without one, run `vault.mjs templates remove crm` and stop.
2. Add the person rules under `## Your rules` in `rules.md` as `### People notes`, unless it exists.
3. Ask for the manager and key people: name, role, relation. Create missing notes by Ingest.
