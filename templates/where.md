---
id: where
title: Where was I
summary: Answers "Where was I on <project>?" from the session pointers and the project note, and writes nothing.
setup: on
---

## When

- The user asks "Where was I on <project>?", "What did I do last on <project>?" or "Pick up <project>".

## Ingest

File nothing. The daily run files the session pointers by the core.

## Review

Nothing.

## Ask

"Where was I on <project>?":

1. Find the project note in `projects/` by its name, its `aliases` or its `repos`. The project's names are these; without a note, say so, and the name is the user's term.
2. Find the session pointers: the `.json` files with `session_id` and `transcript_path` in `inbox/` and in `archive/`, also in their folders, but not in `inbox/skipped/`. A pointer's project is its project folder, `inbox/<project>/` or `archive/<date>/<project>/`, else its `project` field; null matches nothing. Take the pointers whose project is one of the names. Leave out a pointer whose path or text holds a `Skip:` or `Skip line:` term of `rules.md`.
3. Sort them by `ended_at`, newest first, and take the first three.
4. For each, search the vault for lines whose source names `session <name> <date>`, with each of the names and the date of its `ended_at`. Two of the three on the same date share their lines: list them once, and say the notes do not tell the sessions apart.
5. Read the project note's open `## Tasks` lines, its last five `## Log` lines and its newest line that names a next step, wherever it stands.

Answer in this order, each item cited by its path and line:

- The last sessions: each with its date and agent, cited to its pointer file. A pointer in `inbox/` with no lines found: not filed yet.
- Under each session, every line filed from it, an open task too.
- The open tasks.
- The next step: the newest line, by its date, that names a next step; on a tie, the `## Log` line. When none does, say the notes name no next step; never guess one.

A pointer gives only its project, agent and dates. Its `transcript_path` leads out of the vault: never open it.

## Never

- Read a transcript.
- Write, move or delete a file.
