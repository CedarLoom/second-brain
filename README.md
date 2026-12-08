# second-brain

second-brain is a local Markdown vault for your work, kept by your coding agent. The agent files notes, tasks, people and follow-ups into it, so nothing gets lost and the right people see what you do.

It is one plugin for Claude Code, Codex and Gemini CLI. It installs alone and never requires the [CedarLoom](https://github.com/CedarLoom/cedarloom) plugins.

## Requirements

- [Node.js](https://nodejs.org/) 22 or later on the PATH. Check with `node --version`. The scripts use Node.js alone and install nothing.
- Claude Code, Codex or Gemini CLI.

## Install

### Claude Code

Type these two lines at the Claude Code prompt, one at a time:

```text
/plugin marketplace add CedarLoom/second-brain
/plugin install second-brain@second-brain
```

Then run `/reload-plugins` or start a new session.

### Codex

```sh
codex plugin marketplace add CedarLoom/second-brain
codex plugin add second-brain@second-brain
```

### Gemini CLI

```sh
gemini extensions install https://github.com/CedarLoom/second-brain
```

## First use

Run the brain-setup skill: `/second-brain:brain-setup` in Claude Code, `$brain-setup` in Codex, or ask Gemini CLI to run the second-brain brain-setup skill. It asks, one round at a time, for:

1. The vault folder. It writes the config and creates the vault.
2. Your goals, each with a target date and the people who matter for it, written to `goals.md`.
3. Your manager and key people, each with a note in `people/`.
4. Your company and personal rules, pasted or as a file path, kept in your words in `rules.md`.

Run it again to change your goals, people or rules; it leaves your other notes as they are. Every session loads `rules.md` and `goals.md`, so each skill works by your rules and toward your goals.

## Rules

Each rule in `rules.md` sits under its own heading. A `Skip:` line in a rule names text that marks a file the rule forbids, such as a channel name:

```markdown
## No notes from #payroll
Nothing from the payroll channel goes into my notes.
Skip: #payroll
```

Before ingest, `node scripts/rules.mjs screen` moves each file at the top of `inbox/` that holds such text to `inbox/skipped/`. It matches the content of plain-text files (`.txt`, `.md`, `.json`, `.eml`) and the name of every file; the agent judges other formats by your rules. It logs one line per file in `skipped.log`: the date, the file name and the rule's heading, never the content. A skipped file stays in the vault under `inbox/skipped/` until you delete it. `node scripts/rules.mjs audit` lists the notes that may break a rule, each with its rule. Neither deletes a file, and audit moves nothing.

## The vault

The vault is a plain folder of Markdown files:

| Path | Holds |
|---|---|
| `inbox/` | What comes in, waiting to be sorted |
| `archive/` | What is done or no longer needed |
| `projects/` | One note per project; its tasks as [Obsidian Tasks](https://publish.obsidian.md/tasks/) lines, such as `- [ ] Send the draft` |
| `people/` | One note per person you work with |
| `daily/` | One note per day |
| `research/` | Research notes |
| `poc/` | Proofs of concept |
| `goals.md` | Your goals, and who should see your work |
| `rules.md` | Your rules for what may go into the vault |
| `skipped.log` | One line per inbox file a rule made ingest skip |

At each session start the plugin creates the folders and files that are missing in the vault. It never overwrites or deletes a file there. When the vault folder itself is missing, for example moved or on a drive that is not mounted, it creates nothing and tells the agent instead.

[Obsidian](https://obsidian.md/) is optional: open the vault folder as an Obsidian vault to browse it.

On macOS the vault may not be under `~/Desktop` or `~/Documents`. macOS privacy protection blocks scheduled jobs in those folders, so they could not read or write the vault.

## Commands

| Claude Code | Codex | Does |
|---|---|---|
| `/second-brain:brain-setup` | `$brain-setup` | Sets up or changes your second brain, one round at a time: the vault folder, your goals, your manager and key people, and your rules |
| `/second-brain:dig <question>` | `$dig <question>` | Researches the question and writes `research/<date>-<slug>.md` with its sources, linked from the project note |
| `/second-brain:ask <question>` | `$ask <question>` | Answers the question from the vault alone, citing the note and line behind each claim, or says that the vault holds no answer |
| `/second-brain:poc <idea>` | `$poc <idea>` | Builds a small proof of concept in `poc/<slug>/`. When [CedarLoom](https://github.com/CedarLoom/cedarloom) is installed and you name a repository, it files one issue there instead |

In Gemini CLI, ask in plain words, for example `Ask the brain <question>`, `Research <question>` or `Build a proof of concept of <idea>`.

No command sends a message or spends money; the one issue that `poc` may file is the only thing it posts. All keep to your `rules.md`.

## Session pointers

When an agent session ends, the plugin writes one JSON file into `inbox/`, so a later run can pick up what happened:

```json
{
  "agent": "claude-code",
  "project": "web-shop",
  "session_id": "4f1c...",
  "transcript_path": "/Users/you/.claude/projects/.../4f1c....jsonl",
  "ended_at": "2026-12-07T17:30:00.000Z"
}
```

`project` is the name of the folder the session ran in. The pointer copies nothing from the transcript. Without a config the plugin writes nothing.

Each agent fires the hook in its own way:

- Claude Code: the `SessionEnd` hook, when the session exits or is cleared.
- Codex: the `SessionEnd` hook, when Codex closes, when a conversation is archived or deleted, or after 30 idle minutes with no client showing it. Codex runs a plugin's hooks only after you trust them with `/hooks`.
- Gemini CLI: the `SessionEnd` hook, when the CLI exits or the session is cleared. Gemini CLI runs it best effort and does not wait for it to finish.

## Config

The config is `config.json` in the folder `$SECOND_BRAIN_HOME`, by default `~/.config/second-brain/config.json`:

```json
{
  "vault": "~/second-brain",
  "thresholds": {}
}
```

- `vault`: the vault folder, an absolute path or one that starts with `~/`.
- `thresholds`: numbers of 0 or more that the plugin's features read.

## Two brains

One config names one vault, and no command reads two vaults. For a second, separate brain (for example a private one), start your agent with another `SECOND_BRAIN_HOME`:

```sh
alias claude-private='SECOND_BRAIN_HOME="$HOME/.config/second-brain-private" claude'
```

In a `claude-private` session, the agent sets up and uses the second vault. Sessions started without the variable keep using the first one.

## Your responsibility

What goes into the vault is your responsibility, under your employer's rules. The tool does not check it beyond the rules you give it in `rules.md`.

## License

[MIT](LICENSE)
