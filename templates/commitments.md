---
id: commitments
title: Commitments
summary: Tracks what the user owes people and what the user waits for, with dates and sources, and reminds only the user.
setup: on
---

## When

- An inbox item, a meeting note or a session holds a promise the user made or received.
- The user says "I promised", "X will send me" or "remind me that I owe".

## Ingest

File one task line under `## Commitments` in the project note in `projects/` that the promise belongs to, found by its `repos` or `keywords`. When no project fits, file it under `## Commitments` in `daily/<date>.md`. Write the person as Note shapes says.

- The user owes it: `- [ ] <what> [owe:: <person>] [due:: <date>] (source: ...)`.
- The user waits for it: `- [ ] <what> [wait:: <person>] [due:: <date>] (source: ...)`.
- Without a date, leave out the `due` field. Never guess a date; turn a weekday into its date from the source date.
- When it is unclear who owes whom, file nothing and list the promise in the review as an unclear promise.

Before filing, read the `## Commitments` lines of the project note and of the daily notes:

- A repeated promise, the same thing between the same persons, adds no line.
- A moved date adds a sub-line under the open line: `  - moved to <date> (source: ...)`. The `due` field stays as it is.
- A kept promise: tick the open line and add `[completion:: <date>]`, as in `- [x] <what> [owe:: <person>] [due:: <date>] [completion:: <date>] (source: ...)`. A line the user wrote stays as it is; list it in the review as kept.

## Review

Read the open `- [ ]` lines with an `owe` or a `wait` field under `## Commitments` in `projects/` and `daily/`. A line's due date is the date of its last "moved to" sub-line, else its `due` field. List, each with its note:

- Overdue: due before today.
- Due soon: due today or in the next 3 days.
- Unclear promises from this run, each with its source.
- Kept promises on lines the user wrote, to tick.

First run of the week: also list the open `wait` lines without a due date whose source is older than 7 days, as "follow up?".

## Ask

Build each answer from the open lines under `## Commitments` in `projects/` and `daily/`, and cite each line by its path and line number.

- "What do I owe <person>?": the open `owe` lines for that person, with their due dates.
- "What am I waiting for?": the open `wait` lines, by person.
- "What is overdue?": the open lines due before today, by the due date the review uses.

## Never

- File a promise the user only overheard, or one between two other people.
- Remind anyone but the user.
- Send anything: no mail, message, comment or invite.
