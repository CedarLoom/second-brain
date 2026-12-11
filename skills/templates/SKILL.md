---
name: templates
description: "List the template packs of your second brain and switch one on or off."
disable-model-invocation: true
---

# Templates

A template is a pack file in `<plugin root>/templates/`, where the plugin root is two folders above this skill's folder. The config's `templates` list holds the packs that are on. The session start names them in this order.

1. Run `node <plugin root>/scripts/vault.mjs templates`. It prints one pack per line: id, title, on or off, and summary, separated by tabs. On an error, show the message to the user and stop. Show the packs to the user and ask which to switch on or off, unless the user's text after the command names it.
2. Switch a pack on:
   1. Read the front matter of `<plugin root>/templates/<id>.md`. When it says `setup: off`, tell the user what the pack files, from its summary and `## When`, and ask for an explicit yes. Without a yes, stop and change nothing.
   2. Run `node <plugin root>/scripts/vault.mjs templates add <id>`. On an error, show it and stop.
   3. When the pack has a `## Setup` section, ask its questions one at a time and do what it says with the answers, by `<plugin root>/templates/core.md`.
3. Switch a pack off: run `node <plugin root>/scripts/vault.mjs templates remove <id>`. The pack stops filing from the next session on. Its notes stay in the vault; move or delete nothing.

## Report

Tell the user which packs are on now, in order, and that a new session picks up the change.
