---
id: crm
title: People notes
summary: Keeps one note per person you work with, by the person rules: dated work facts only and no judgments, nothing on health, family, beliefs or private life, no job candidates, no meeting transcripts without everyone's consent, and forget a person who left.
setup: off
---

## When

- A person in a meeting with the user, a direct mail to or from the user, or a session author or reviewer.
- The user says "forget <person>".
- Never a person only in CC or in a crowd.

## Ingest

Read `rules.md` first. Find the person in `people/` by `aliases`: names, mail addresses, handles, git authors. A new person gets `people/<name>.md`, without unstated keys:

```md
---
aliases: [<name>, <mail address>]
org: <organization>
role: <role>
relation: <relation>
---
# <name>

## Working with

## Log
```

- Per work fact, under `## Log`: `- YYYY-MM-DD <work fact> [project:: [[<project>]]] (source: ...)`. Add `[project::]` only when the item names the project.
- A stated preference, under `## Working with`: `- YYYY-MM-DD <preference> (source: ...)`.
- Add a new alias. Other set keys change only by the user.
- The daily run writes no front matter; see Review.

"Forget <person>", in a session only:

1. List the person's note and each line of a `.md` note naming them or an alias as a whole word, outside `rules.md`, `inbox/` and `archive/`. Name apart what mentions them there: it stays, and the next daily run files `inbox/` again.
2. Ask for a yes to that list; only then delete the listed note and lines.
3. Add under `## Log` in today's `daily/<date>.md`: `- YYYY-MM-DD Forgot a person: <n> notes and <m> mentions deleted (source: chat)`. No name, no hash.

## Review

- Each daily run: new person notes and new aliases, for the user's front matter.
- First run of the week: each person whose `relation` is `manager` or `report` with no `## Log` line in 14 days, or `stakeholder` with none in 30 days, as "in touch?". A person whose log says they left, as "forget?".

## Ask

- 1:1 prep with a person: their `## Working with`, recent `## Log` lines and, when the `commitments` pack is on, the open `owe` and `wait` lines with them.
- "Who works on <topic>?": people whose `## Log` lines name it or its project.

## Never

Break a person rule:

- Dated work facts only, no judgments.
- Nothing on health, family, beliefs or private life.
- No notes on job candidates.
- No meeting transcripts without everyone's consent.
- Forget a person who left.

## Setup

1. Show the person rules; ask for an explicit yes. Without one, switch the pack off again (`templates remove crm`) and stop.
2. Unless `rules.md` holds `### People notes`, add it under `## Your rules` with the person rules, one `- ` line each.
3. Ask for the manager and key people: name, role, relation. Create each missing note by Ingest.
