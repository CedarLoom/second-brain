---
id: commitments
title: Commitments
summary: Tracks what the user owes and waits for, with dates and sources.
setup: on
---

## When

- An inbox item, a meeting note or a session holds a promise the user made or received, or a change to an open one: a new date or a kept promise.
- The user says "I promised", "X will send me" or "remind me that I owe".

## Ingest

File one task line under `## Commitments` in the project note found by its `repos` or `keywords`, else in today's daily note, `daily/<date>.md`. Write the person as Note shapes says, each `<date>` as YYYY-MM-DD, and a source with its date, such as `(source: chat 2026-12-09)`.

- The user owes it: `- [ ] <what> [owe:: <person>] [due:: <date>] (source: ...)`.
- The user waits for it: `- [ ] <what> [wait:: <person>] [due:: <date>] (source: ...)`.
- Without a date, leave out the `due` field. Never guess. A weekday is the next such day after the source date.
- When it is unclear who owes whom, file nothing and list it in the review as an unclear promise.

First read the open commitment lines in `projects/` and `daily/`:

- A promise that matches an open line, the same thing between the same persons, adds no line.
- A moved date adds a sub-line under the open line, `  - moved to <date> (source: ...)`. The `due` field stays.
- A kept promise ticks the open line and adds `[completion:: <date>]` before its source, which stays: `- [x] <what> [owe:: <person>] [due:: <date>] [completion:: <date>] (source: ...)`.
- A line without a source is the user's and stays as it is.
- The daily run only adds new lines: there, a moved date or a kept promise goes into the review instead.

## Review

Read the open commitment lines in `projects/` and `daily/`. A line's due date is the date of its last "moved to" sub-line, else its `due` field. List, each with its note and line:

- Overdue: due before today.
- Due soon: due today or in the next 3 days.
- Unclear promises, each with its source.
- Each moved date or kept promise not written, with its open line, for the user to edit or tick.

First run of the week: also list the open `wait` lines without a due date whose source date, else daily note date, is more than 7 days ago, as "follow up?".

## Ask

Answer from the open commitment lines in `projects/` and `daily/`. Cite each line by its path and line number.

- "What do I owe <person>?": the open `owe` lines for that person.
- "What am I waiting for?": the open `wait` lines.
- "What is overdue?": the open lines due before today, by the due date the review uses.

## Never

- File a promise the user only overheard, or one between two other people.
- Remind anyone but the user.
- Send anything.
