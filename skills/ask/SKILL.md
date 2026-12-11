---
name: ask
description: "Answer a question from the vault, citing the note behind each claim, or say plainly that the vault holds no answer."
disable-model-invocation: true
---

# Ask

The question is the user's text after the command. Take every fact from the vault alone: not from the web, your memory, the current repository or any other folder. The plugin's template files of step 3 give the rules of the answer, not its facts.

1. Find the vault: run `node <plugin root>/scripts/vault.mjs ensure`, where the plugin root is two folders above this skill's folder. It prints the vault path. On an error, show the message to the user and stop.
2. Read the vault's `rules.md`. Keep to it in the answer.
3. Read the `## Ask` section of `<plugin root>/templates/core.md`, and of `<plugin root>/templates/<id>.md` for each `<id>` the session context names in a `second-brain active template: <id>` line. Read no other pack. Answer by these sections: they hold the citation, no-answer and derived view rules.
4. Search the vault for the question's terms and their synonyms, with your search tools rooted at the vault path. Read each note you cite. Beyond the files of step 3, read only files inside the vault: leave unread a link, a symlink or a session pointer's `transcript_path` that leads out of it, and `inbox/skipped/` and `skipped.log`, which hold and name the files a rule kept out.
5. Answer by the sections of step 3: in a few sentences, or as a list for a derived view.

Ask reads only. Beyond what `ensure` creates when it is missing, it writes, moves and deletes no file, and it sends nothing.
