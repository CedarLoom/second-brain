---
id: crm
title: People notes
summary: Keeps one note per person you work with: dated work facts and stated preferences only, never health, family, beliefs, private life, job candidates or transcripts without consent.
setup: off
---

## When

- A person in a meeting with the user, a direct mail to or from the user, or a session author or reviewer.
- The user says "forget <person>".
- Never a person only in CC or in a crowd.

## Ingest

Read `rules.md` first. Find the person's note in `people/` by its `aliases`: names, mail addresses, handles, git authors.

- A new person gets `people/<name>.md`. Leave out unstated keys:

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

- One line under `## Log` per work fact: `- YYYY-MM-DD <work fact> [project:: [[<project>]]] (source: ...)`. Add `[project::]` only when the source names the project.
- A stated preference goes under `## Working with`: `- YYYY-MM-DD <preference> (source: ...)`.
- Add a new alias. Other set keys change only by the user.
- The daily run writes no front matter: Review lists what it found.

"Forget <person>", in a session only:

1. List the person's note and each line that mentions them by name or alias, with its path, outside `rules.md`, `inbox/` and `archive/`. Name apart the lines and files there that mention them: these stay.
2. Only after the user's yes, delete the listed note and lines.
3. Add under `## Log` in today's `daily/<date>.md`: `- YYYY-MM-DD Forgot a person: <n> notes and <m> mentions deleted (source: chat)`. No name, no hash.

## Review

- Each daily run: new person notes and new aliases, for the user to add to the front matter.
- First run of the week: each person whose `relation` is `manager` or `report` with no `## Log` line in 14 days, or `stakeholder` with none in 30 days, as "in touch?".

## Ask

Cite each claim by its note and line.

- 1:1 prep with a person: their `## Working with`, recent `## Log` lines and, when the `commitments` pack is on, the open `owe` and `wait` lines with them.
- "Who works on <topic>?": the people whose `## Log` lines name the topic or its project.

## Never

Break a person rule:

- Dated work facts only, no judgments.
- Nothing on health, family, beliefs or private life.
- No notes on job candidates.
- No meeting transcripts without everyone's consent.
- Forget a person who left: offer "forget <person>".

## Setup

1. Show the person rules and ask for an explicit yes. Without a yes, switch the pack off again (`templates remove crm`), write nothing and stop.
2. Unless `rules.md` holds `### People notes`, add it under `## Your rules` with the person rules, one `- ` line each.
3. Ask for the manager and the key people, each with name, role and relation. Create each missing note as Ingest says.
