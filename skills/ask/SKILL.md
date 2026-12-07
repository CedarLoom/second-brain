---
name: ask
description: Answer a question from the vault, citing the note behind each claim, or say plainly that the vault holds no answer.
disable-model-invocation: true
---

# Ask

The question is the user's text after the command. Answer from the vault alone: not from the web, your memory, the current repository or any other folder.

1. Find the vault: run `node <plugin root>/scripts/vault.mjs ensure`, where the plugin root is two folders above this skill's folder. It prints the vault path. On an error, show the message to the user and stop.
2. Read the vault's `rules.md`. Keep to it in the answer.
3. Search the vault for the question's terms and their synonyms, with your search tools rooted at the vault path. Read each note you cite. Read only files inside the vault: leave unread a link, a symlink or a session pointer's `transcript_path` that leads out of it, and `inbox/skipped/` and `skipped.log`, which hold and name the files a rule kept out.
4. Answer in a few sentences. End each claim with the note behind it, as its path in the vault and its line, such as `(projects/web-shop.md:7)`, or its heading, such as `(projects/web-shop.md, Decisions)`. State only what the notes say: leave out a claim no note backs. When notes disagree, give each with its citation.
5. When no note answers the question, say so plainly: "The vault holds no answer to this question." Then name the folders you searched and the closest notes, each with its citation. Give no guess and no answer from outside the vault. When the vault answers part of the question, answer that part and name the part it leaves open. Suggest the second-brain research skill for the open part.

Ask reads only. Beyond what `ensure` creates when it is missing, it writes, moves and deletes no file, and it sends nothing.
