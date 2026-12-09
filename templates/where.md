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

1. Find the project note in `projects/` by its name, its `aliases` or its `repos`. No note: say so, and go on with the pointers alone.
2. Find the session pointers of the project: the `.json` files with `session_id` and `transcript_path` in `inbox/` and in `archive/`, also in their folders, but not in `inbox/skipped/`. A pointer matches when its `project` is the note's name, one of its `aliases` or one of its `repos`. A pointer whose `project` is null matches no project.
3. Sort them by `ended_at`, newest first, and take the last three.
4. For each, search the vault for lines whose source names `session <project> <date>`, with the date of its `ended_at`. A pointer still in `inbox/` is not filed yet: say so.
5. Read the project note's open `## Tasks` lines and its last five `## Log` lines.

Answer in this order, each item cited by its path and line:

- The last sessions: each with its date and agent, cited to its pointer file.
- The lines filed from each session.
- The open tasks.
- The next step: the newest open task or `## Log` line that names one. When none does, say the notes name no next step; never guess one.

A pointer gives only its project, agent and dates. Its `transcript_path` leads out of the vault: never open it.

## Never

- Read a transcript.
- Write, move or delete a file.
