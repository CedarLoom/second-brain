---
name: brain-setup
description: Set up or change your second brain, one round at a time: the vault folder, your goals, your manager and key people, your employer's rules and review criteria, and your rules.
disable-model-invocation: true
---

# Setup

Ask the user one round at a time: send the round's questions, wait for the answers, write the round's file, then start the next round. Keep the user's words. Where an answer is unclear, ask again.

The scripts are `<this skill's folder>/../../scripts/vault.mjs` and `<this skill's folder>/../../scripts/rules.mjs`.

## Rerun

The session start context names the vault once it is set up. Then skip round 1, ask which of goals, people, employer and rules to change, and run only those rounds. Change only `goals.md`, `rules.md` and the people notes the user names; every other note keeps its text.

## 1. Vault folder

Ask for the vault folder and suggest `~/second-brain`. Run `node vault.mjs init --vault <path>`. On an error, tell the user its reason and ask again.

Done when the script prints the vault path.

## 2. Goals

Ask for the user's goals: for each, its target date and the people who matter for it. Write `goals.md` in the vault:

```markdown
# Goals

## Launch the new billing page
Target: 2027-03-31
People: [[Sam Lee]], [[Riya Patel]]

What success looks like, in the user's words.
```

Dates are `YYYY-MM-DD`. People are links to their note names in `people/`. On a rerun, show the current goals and change only what the user asks. Keep `## Review criteria` as it is: the employer round writes it.

Done when every goal has a target date and its people.

## 3. Manager and key people

Ask for the user's manager and key people: each one's name, role and part in the user's work. For each person without a note, create `people/<Name>.md`:

```markdown
# Sam Lee

Role: Engineering manager, the user's manager
```

An existing note keeps its text: show the facts it lacks and add those the user confirms.

Done when every person named here and in `goals.md` has a note.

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

## Report

Tell the user what each round changed, and that every session loads `rules.md` and `goals.md` from now on.
