---
name: brain-setup
description: Set up or change your second brain. A basic setup asks only for the vault folder and switches on the default template packs; `full` runs every round: the vault folder, the template packs and their setup, your employer's rules and review criteria, your rules, and Obsidian as the vault's editor.
disable-model-invocation: true
---

# Setup

Ask the user one round at a time: send the round's questions, wait for the answers, write the round's result, then start the next round. Keep the user's words. Where an answer is unclear, ask again.

The plugin root is two folders above this skill's folder. The scripts are `<plugin root>/scripts/vault.mjs`, `<plugin root>/scripts/rules.mjs` and `<plugin root>/scripts/tools.mjs`.

This skill writes no person note and no goal itself. A pack's `## Setup` writes those: the work log pack's fills `goals.md`, and person notes come only from the `crm` pack's, while that pack is on.

## Basic and full

The user may add `full` to the command. On a first setup, `full` runs rounds 1 to 6. On a first setup without `full`, run the basic setup:

1. Run round 1.
2. Run `node vault.mjs templates`. For each pack it lists as off whose `<plugin root>/templates/<id>.md` front matter has `setup: on`, run `node vault.mjs templates add <id>`. On an error, show it and stop.
3. Run no further round. In the report, name the rounds `full` adds, which a rerun of brain-setup offers: round 2 to choose other packs, round 3 for the packs' setup, round 4 for the employer, round 5 for the user's rules, round 6 for Obsidian.

## Rerun

A rerun is a setup where the session start context names the vault, or where round 1 already ran in this session. On a rerun, with or without `full`, skip round 1 and ask which of rounds 2 to 6 to run: templates, pack setup, employer, rules, Obsidian. Run only those. Change only what those rounds write; every other note and config key keeps its value. When the user picks round 2 but not round 3, the packs round 2 switches on get their setup right after it; the setup of a pack already on runs only in round 3.

## 1. Vault folder

Ask for the vault folder and suggest `~/second-brain`. Run `node vault.mjs init --vault <path>`. On an error, tell the user its reason and ask again.

Done when the script prints the vault path.

## 2. Templates

1. Run `node vault.mjs templates`. It prints one pack per line: id, title, on or off, and summary, separated by tabs. On an error, show the message to the user and stop.
2. Read the front matter of each `<plugin root>/templates/<id>.md`. Show the packs with their summaries. On a first setup, pre-select each pack with `setup: on`; on a rerun, pre-select the packs that are on.
3. Ask the user to confirm or change the choice. Before switching on a pack with `setup: off`, tell the user what it files, from its summary and `## When`, and ask for an explicit yes. Without a yes, leave it off.
4. For each chosen pack that is off, run `node vault.mjs templates add <id>`. For each pack that is on and not chosen, run `node vault.mjs templates remove <id>`; its notes stay in the vault. On an error, show it and stop.

Done when the config holds the chosen packs. Each `add` and `remove` prints the packs that are on, in config order; keep the last list for round 3.

## 3. Pack setup

For each pack that is on, in config order, read its `## Setup` in `<plugin root>/templates/<id>.md`. Ask its questions one at a time and do what it says with the answers, by `<plugin root>/templates/core.md`. Skip a pack without `## Setup`. When round 2 ran `add` or `remove`, the packs are the list its last run printed, even an empty one; else the `templates` list in the config file the session start names.

- Goals in `goals.md` count in any shape, such as `## <goal>` with `Target:` from an older setup. A pack's setup asks only for what is missing and moves or rewrites none of them.
- When the user picked this round on a rerun, show what each pack's setup wrote before, and change only what the user asks.

Done when each pack's setup is done or the user skips it.

## 4. Employer

Follow the steps of `<this skill's folder>/../employer/SKILL.md`. It writes `## Employer rules` in `rules.md` and `## Review criteria` in `goals.md` from the company documents the user names.

Done when that skill reports, or the user skips the round.

## 5. Your rules

Ask for the user's personal rules on what may go into the vault, pasted or as a file path. For a path, read the file. Write them under `## Your rules` in `rules.md`, verbatim, in the user's words; add the heading at the end where it is missing:

```markdown
## Your rules

### No notes from #payroll
Nothing from the payroll channel goes into my notes.
Skip: #payroll
```

- Each rule sits under its own `###` heading. Keep the text's own headings as `###` headings; where it has none, add a short heading that names the rule. A skipped file is logged with this heading.
- Leave `## Employer rules` as it is: the employer round writes it.
- A `Skip:` line names one piece of text that marks a file the rule forbids, such as a channel, sender or project code. Before the daily run, the screen moves an inbox file that contains it, in its name or content, to `inbox/skipped/` and logs one line in `skipped.log`: the date, the file name and the rule's heading. Propose Skip lines for each rule, specific enough that ordinary words never match (`#payroll`, not `pay`), and add those the user confirms.

On a rerun, show every part of `rules.md` but `## Employer rules`, and change only what the user asks.

Done when the user confirms their rules. Then run `node rules.mjs audit` and show its lines: the notes that may break a rule, each with its rule. Move or delete nothing.

## 6. Obsidian

Obsidian is the recommended editor for the vault, and optional: the vault stays plain Markdown.

1. Run `node tools.mjs`. It prints one optional tool per line: id, `present`, `missing` or `unknown`, the install command or download link, and the purpose, separated by tabs. On an error, show it and stop.
2. When the `obsidian` line says `missing`, tell the user its purpose, show its install command as printed, and ask whether to run it. Only after a yes, run `node tools.mjs install obsidian --yes`. Without a yes, install nothing and end the round. Run the install only through this script: never change the command or add sudo. On an error, show it with the download link and end the round.
3. When it says `unknown`, as on Windows, give the download link and end the round.
4. When Obsidian is present or installed, run `node tools.mjs obsidian` and tell the user what it printed. It opens the vault in Obsidian when Obsidian already lists it. Otherwise it opens Obsidian's vault list: there the user chooses **Open folder as vault** and picks the vault folder. On an error, show it and name that same step.

Done when Obsidian opened, the user declined the install, or a step above ended the round.

## Report

Tell the user what each round changed and which packs are on, in order. Every session loads `rules.md` and `goals.md` from now on, and a new session picks up a change to the packs.
