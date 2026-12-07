---
name: research
description: Research a question into a dated note in the vault, with sources, linked from the project note.
disable-model-invocation: true
---

# Research

The question is the user's text after the command. Every finding in the note traces to a source: a URL or a vault note.

1. Find the vault: run `node <plugin root>/scripts/vault.mjs ensure`, where the plugin root is two folders above this skill's folder. It prints the vault path. On an error, show the message to the user and stop.
2. Read the vault's `rules.md`. Keep to it in every search query and every line you write. When it rules out the web, research in the vault alone.
3. Find the project note in `projects/`: the project the user names, else the one that matches the current repository or folder name. When none matches, ask the user which project. When nobody answers, go on without a project note.
4. Research. Search the vault first (`projects/`, `research/`, `inbox/`, `daily/`), then the web with your search and fetch tools. Read each source you cite; a search result snippet alone is no source.
5. Write `research/<date>-<slug>.md`: `<date>` is today as `YYYY-MM-DD`, `<slug>` the question in at most six lowercase ASCII words joined by hyphens, transliterated where needed, else `research`. Create the file new; when the name is taken, add `-2`, `-3` and so on. The note:

   ```markdown
   # <the question>

   Date: <date>
   Project: [<project>](<../projects/<project>.md>)

   ## Answer

   <the answer in a few sentences, with its confidence: high, medium or low>

   ## Findings

   - <one finding> (source 1)

   ## Sources

   1. [<title>](<url>), read <date>
   2. [<note title>](<../<folder>/<note>.md>)
   ```

   Wrap each link target to a vault note in angle brackets as shown, so a name with spaces still links. Leave out the `Project:` line when there is no project note. Mark a finding you could not back with a source as unverified.
6. When there is a project note, link the note from it: add `- [<the question>](<../research/<file>>)` as the last line of its `## Research` section; add that section at the end of the note when it is missing. Keep every other line of the note as it is.
7. Tell the user the answer, its confidence and the note's path.

Research reads only. It sends no message, posts nothing, signs up for nothing and pays for nothing: skip a source behind a paywall, a login or a paid API, and name it in the note as not read.
