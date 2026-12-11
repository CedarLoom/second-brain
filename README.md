# second-brain

second-brain is a local Markdown vault for your work, kept by your coding agent. The agent files notes, tasks, people and follow-ups into it, so nothing gets lost and the right people see what you do.

It is one plugin for Claude Code, Codex, Antigravity and Copilot CLI. It installs alone and never requires the [CedarLoom](https://github.com/CedarLoom/cedarloom) plugins.

[Use cases](#use-cases) shows what you say, what the agent files and what comes back later.

## Use cases

Each case names the template it needs. The core is always on. Switch a pack on with the templates skill (`/second-brain:templates`); brain-setup switches on the default packs, and its full setup offers the others.

`rules.md` is where you forbid content in every case: `## Employer rules` holds what the employer skill noted from your company documents, `## Your rules` your own rules in your words. See [Rules](#rules).

| Use case | Template | Status |
|---|---|---|
| Work log and wins | `worklog` | Available |
| People notes | `crm`, off until you agree | Available |
| Commitments | `commitments` | Available |
| Meeting prep and follow-up | core, plus `crm` for 1:1 prep | Available |
| Decision log | core | Available |
| Where was I | `where` | Available |
| Weekly status draft | core | Available |
| Fix journal | core | Available |

### Work log and wins

Template `worklog`. Its setup asks for your goals of the year with target dates, and for the people who should see your work.

You say: "Shipped the new billing page today. Riya said support tickets dropped by a third."

The agent adds a win under `## Wins` in `projects/billing-page.md`, or in `daily/<date>.md` when no project fits. It links the win to a review criterion from `goals.md` when one fits:

```markdown
- 2026-12-09 Shipped the new billing page [kind:: delivery] [effect:: support tickets down a third] [seen:: Riya Patel] [criterion:: Customer impact] (source: chat)
```

Later, "/second-brain:ask what did I ship this half?" lists the wins of the half, each with its note. The weekly review lists the week's wins, asks for the effect of older wins and names goals without a recent win. "Brag document for 2026" builds one in the reply and stores it nowhere. [CedarLoom/track-record#13](https://github.com/CedarLoom/track-record/issues/13) turns the wins into candidate entries.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, revenue figures in a win.

### People notes (personal CRM)

Template `crm`, off until you agree to it. Its setup shows the person rules and switches on only after your yes: dated work facts only, nothing on health, family, beliefs or private life, no job candidates, no meeting transcripts without everyone's consent, and forget a person who left. It writes them to `## Your rules` in `rules.md`, then asks for your manager and key people. A note is kept for people you meet, mail directly or work with in a session, never for people only in CC.

You say: "Had my 1:1 with Sam Lee. Sam prefers written agendas and moves to the platform team in January."

The agent adds to `people/Sam Lee.md`:

```markdown
## Working with

- 2026-12-09 Prefers written agendas (source: chat)

## Log

- 2026-12-09 Moves to the platform team in January (source: chat)
```

Later, "/second-brain:ask what should I know before my 1:1 with Sam?" answers from that note, with the open commitments both ways when the `commitments` pack is on. The daily review, on its first run of the week, asks "in touch?" for your manager and reports after 14 days without a log line, and for stakeholders after 30.

"Forget Sam Lee", asked in a session, lists the note and every line in your notes that names Sam by name, first name or alias, marking lines that match the first name alone, and deletes them after your yes. A heading or list line about Sam alone goes with the lines under it; a line naming others loses only Sam. Today's daily note then gets one line with the counts and no name. The [dashboard](#dashboard) is written again without Sam; if that run fails or the dashboard is off, the old page still shows Sam until a later run writes it. Lines in `rules.md`, raw files in `inbox/` and `archive/`, and session pointers in `inbox/` whose transcript names Sam are listed and kept; the next daily run files those in `inbox/` again, but nothing from the forget session. Files a rule skipped stay unread. It is the only deletion in the plugin.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, health or family details about a person.

### Commitments

Template `commitments`. In Obsidian, set the Tasks plugin's task format to Dataview; the Obsidian round of setup does so in a Tasks it installs: Tasks then reads and writes `[due::]` and `[completion::]` in the same format as the `[owe::]` and `[wait::]` fields.

You say: "I told Riya I'd send the pricing review by Friday. I'm waiting on Sam for the budget numbers."

The agent adds two lines under `## Commitments` in `projects/billing-page.md`:

```markdown
- [ ] Send the pricing review [owe:: Riya Patel] [due:: 2026-12-11] (source: chat 2026-12-08)
- [ ] Budget numbers [wait:: Sam Lee] (source: chat 2026-12-08)
```

In a session, a moved date adds a sub-line `  - moved to 2026-12-15 (source: ...)`, and a kept promise is ticked with `[completion:: 2026-12-11]`. The daily run only adds lines, so its review lists a moved date or a kept promise for you to edit or tick. A promise with no clear direction is filed nowhere and listed in the review as unclear.

Later, the daily review lists what is overdue or due in the next 3 days, and on the first run of the week the undated `wait` lines older than 7 days. "/second-brain:ask what am I waiting for?" lists the open `wait` lines, each with its note. The agent reminds only you and sends nothing.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, commitments made in a customer's private channel.

### Meeting prep and follow-up

Core meetings, plus the 1:1 prep of the `crm` pack.

You drop the meeting notes into `inbox/` and run `/second-brain:daily`. The agent writes `### 10:00 Billing sync` under `## Meetings` in `daily/<date>.md` with the outcome, and files the action items as tasks or commitments in the project note. With `crm` on, it adds what you learned about each person to `people/`.

Later, "/second-brain:ask prepare my 1:1 with Sam tomorrow" collects the open items with Sam and the last meetings.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, notes from HR or works council meetings.

### Decision log

Core.

You say: "We decided to keep the old checkout until March. Log it."

The agent adds one line under `## Decisions` in `projects/billing-page.md`:

```markdown
- Keep the old checkout until March [status:: accepted] (source: chat)
```

Later, "/second-brain:ask why do we keep the old checkout?" answers with that line and its source. When you log a newer decision that replaces it, the agent asks, and after your yes marks the old line `superseded` and keeps it. A line you wrote yourself stays as it is.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, board decisions before they are announced.

### Where was I

Template `where`, from [#64](https://github.com/CedarLoom/second-brain/issues/64). It reads the [session pointers](#session-pointers) and writes nothing.

You say: "/second-brain:ask where was I on the billing page?"

The agent reads the pointers of the project in `inbox/` and `archive/`, newest first, and `projects/billing-page.md`. It answers with your last three sessions and their dates, the lines the daily run filed from each, the open tasks and the next step you noted, each with its note. It opens no transcript.

A `Skip:` or `Skip line:` rule in `rules.md` matches a pointer by its file name and its text (the agent, the folder name, the session id and the transcript path) and skips it whole, and only after the pointer is written. To keep a session from leaving a pointer at all, limit the pointers with `sessions` in the [config](#config), for example to leave out sessions in a client's repository. While `sessions` is `"off"`, the pack refuses to switch on.

### Weekly status draft

Core, from the lines the packs file.

On Friday, `/second-brain:daily` drafts `## Weekly status` in that day's `daily/<date>.md`; `/second-brain:weekly` drafts it on any day. The draft takes the wins, the ticked tasks and commitments, and the decisions of the 7 days before and today, at most 20 lines, each with its note:

```markdown
## Weekly status

- Shipped the new billing page (source: [billing-page](<../projects/billing-page.md>))
```

The draft is a view: the facts stay in their project notes. Every daily review also lists visibility chances: a new win that matches a person under `## Audience` in `goals.md`, named by the win's note and `goals.md`, or with `crm` on, the person's note.

Later, you edit the draft and send it yourself. The plugin sends nothing, posts nothing and puts nothing in a calendar.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, names of unreleased products in a status.

### Fix journal

Core, with the dig skill.

You fix `npm ERR! code EINTEGRITY` in a coding session, or ask `/second-brain:dig why does npm ci fail with EINTEGRITY?`. The daily run reads the session pointer, or dig its research, and writes `research/fix-npm-eintegrity.md`, titled with the exact error text: the cause, the fix and the source.

Later, when the error comes back, "/second-brain:ask have I seen EINTEGRITY before?" points to that note.

Forbid in `rules.md` (`## Employer rules` or `## Your rules`): for example, internal hostnames or tokens in an error text.

Private or sensitive use, such as health, finances or hiring notes, belongs in a separate brain: see [Two brains](#two-brains).

## Requirements

- [Node.js](https://nodejs.org/) 26 or later on the PATH. Check with `node --version`. The scripts use Node.js alone. Only the optional Obsidian round of setup installs anything, and only after your yes.
- Claude Code, Codex, Antigravity (`agy` 1.5.25 or later, which sends `rootConversationId` to hooks) or Copilot CLI (1.0.115 or later, which ends a `copilot -p` run with one session end and a session closed before its first prompt with none).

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

### Antigravity

```sh
agy plugin install https://github.com/CedarLoom/second-brain
```

Then start a new conversation.

### Copilot CLI

```sh
copilot plugin marketplace add CedarLoom/second-brain
copilot plugin install second-brain@second-brain
```

Then start a new session.

## First use

Run the brain-setup skill: `/second-brain:brain-setup` in Claude Code and Copilot CLI, `$brain-setup` in Codex or `/brain-setup` in Antigravity. This basic setup asks only for the vault folder, suggesting `~/second-brain`, and whether skills may use the web, and switches on the packs marked `setup: on`. It then names the rounds that the full setup adds.

On a first setup, add `full` to the command (`/second-brain:brain-setup full`, `$brain-setup full` or `/brain-setup full`) to run every round. It asks, one round at a time, for:

1. The vault folder and whether skills may use the web. It writes the config, with [`offline`](#config) set after a no, and creates the vault.
2. The template packs. It lists them with their summaries and pre-selects those marked `setup: on`; a pack marked `setup: off`, such as `crm`, is switched on only after your yes.
3. The setup of each pack you chose, in the config's order. The `worklog` pack asks for your goals with their target dates and the people who should see your work, written to `goals.md`. Person notes come only from the setup of the `crm` pack.
4. Your employer's documents, read by the employer skill: the rules that bear on the vault go into `rules.md` under `## Employer rules`, your review criteria into `goals.md` under `## Review criteria`. You may skip this round.
5. Your personal rules, pasted or as a file path, kept in your words in `rules.md` under `## Your rules`.
6. Obsidian, which is optional. It checks whether [Obsidian](https://obsidian.md/) is installed and, when it is missing, shows the install command (`brew install --cask obsidian` on macOS, a Flatpak from Flathub on Linux, for your user and without sudo) and runs it only after your yes; on Windows it gives the download link. It then adds the `Projects.base` and `People.base` views and the `Home.md` note and, after your yes, installs the Tasks and Dataview plugins at pinned versions, each file checked by its SHA-256, with the Tasks format set to Dataview. It creates only files that are missing and keeps every setting you changed. Last, it opens the vault in Obsidian ([Open the vault in Obsidian](docs/obsidian.md)).

Run it again to change your packs, their setup, employer rules and criteria, your rules or Obsidian: it skips the vault folder and asks which of rounds 2 to 6 to run. It changes only that part and leaves your other notes as they are. Every session loads `rules.md` and `goals.md`, so each skill works by your rules and toward your goals.

## Rules

`rules.md` has two parts. `## Employer rules` holds what the employer skill noted from your company documents, one plain sentence per rule with its source; it enforces nothing by itself. `## Your rules` holds your own rules, each under its own heading. A `Skip:` line in a rule names text that marks a file the rule forbids, such as a channel name:

```markdown
## Your rules

### No notes from #payroll
Nothing from the payroll channel goes into my notes.
Skip: #payroll
```

A `Skip line:` line names text that marks only the lines a rule forbids, such as `Skip line: salary`. Use `Skip:` for text that marks a whole message, such as a channel or sender whose text sits on other lines.

Before the daily run files the inbox, `node scripts/rules.mjs screen` moves each file at the top of `inbox/` or in one of its folders, such as `inbox/web-shop/`, that holds such text to `inbox/skipped/`. It matches the content of plain-text files (`.txt`, `.md`, `.json`, `.eml`) and the name of every file with its folder, such as `web-shop/notes.txt`; the agent judges other formats by your rules. It logs one line per file in `skipped.log`: the date, the file name and the rule's heading, never the content. For a `Skip line:` term in a plain-text `.txt` or `.md` file, the screen moves the original to `inbox/skipped/` and files a copy without the lines that hold the term in its place; its log line adds the count of dropped lines, never their text. It skips any other file with such a term whole, and also a file with the term in its name: a mail wraps a sentence over lines, and JSON breaks. A `Skip:` term wins over a `Skip line:` term. A skipped file stays in the vault under `inbox/skipped/` until you delete it. `node scripts/rules.mjs audit` lists the notes that may break a `Skip:` or `Skip line:` rule, each with its rule. It also lists each note line that may hold a secret, such as a private key, a cloud or chat token or a URL with a password, with the line number and the secret's kind, never the secret itself. Neither deletes a file, and audit moves nothing; removing a secret is up to you.

A `Lines: <note glob> <pattern>` line names notes that may hold only lines of one form, such as one ticket id per line: `Lines: projects/**/tickets.md - [A-Z]+-\d+`. The glob is a path in the vault without spaces, outside `inbox/` and `archive/`; `*` and `?` match within one folder, `**` across folders; use `?` for a space. The pattern is a JavaScript regular expression that each whole line must match. The health check skips blank lines, trailing whitespace and the front matter. It reports every other line that does not match, with its note, line number and rule, never its text, and changes nothing. A pattern runs without a time limit, so a quantified group inside another, such as `(\w+\s?)+`, can stall the check on a long line.

## The vault

The vault is a plain folder of Markdown files:

| Path | Holds |
|---|---|
| `inbox/` | What comes in, waiting to be sorted: at its top, in `inbox/<project>/` for a project with a project note in `projects/`, or in `inbox/general/` |
| `archive/` | What is done or no longer needed; the daily run moves the raw inbox files to `archive/<date>/`, keeping their folder, such as `archive/<date>/web-shop/` |
| `projects/` | One note per project, `projects/<name>.md`, or a folder for a large project: `projects/<name>/<name>.md` is its project note, and the other notes in the folder, such as designs or a meeting series, belong to it. A flat note and a folder project work side by side. Tasks as [Obsidian Tasks](https://publish.obsidian.md/tasks/) lines, such as `- [ ] Send the draft`, `- [/]` while in progress and `- [x]` when done |
| `people/` | One note per person you work with, also in a folder per group, such as `people/team/Sam Lee.md` |
| `daily/` | One note per day, with the daily review |
| `research/` | Research notes and fixes, also in a folder per topic, such as `research/pricing/` |
| `poc/` | Proofs of concept |
| `goals.md` | Your goals, who should see your work, and your review criteria |
| `rules.md` | Your employer's rules and your own for what may go into the vault |
| `skipped.log` | One line per inbox file a rule made the screen skip or file without some of its lines |
| `Projects.base`, `People.base` | Obsidian views of the projects and people, written by the Obsidian round of setup |
| `Home.md` | The Obsidian home note: the projects by status, open tasks and commitments, and the tasks of each project, written by the Obsidian round of setup; the daily run adds each new project |
| `.obsidian/` | Obsidian's settings and plugins for this vault |

### The inbox

Drop files at the top of `inbox/`, or hand items to the agent with "ingest this" and file or folder paths or pasted text. A folder stands for its files one level down, leaving out dot-files, symlinks and subfolders. The ingest skill copies each item into `inbox/<project>/` when a project note in `projects/` matches, else into `inbox/general/`, and tells you which. When two projects fit, it asks you once; when nobody answers, it takes `inbox/general/`. It creates no folder for a project without a note, never moves your original, and never overwrites a file: a taken name gets `-1`, `-2`. Pasted text is saved as `<date>.md`.

The daily run reads the top of `inbox/` and each folder one level down, but not `inbox/skipped/`. An item in `inbox/<project>/` files into the project note, `projects/<project>.md` or `projects/<project>/<project>.md`; an item at the top or in `inbox/general/` files into the project its content names. A name that has a note, flat or in a folder, gets no second note in the other form; a name two notes share must be given by its path, and a note a merge folded into another (`merged_into`) counts for neither. A folder you make yourself in `inbox/` counts as a project folder: its items file into `projects/<folder>.md`, which the run creates when it is missing, with its Tasks embed in `Home.md` ([Home](docs/obsidian.md#home)).

### An exports folder

A second assistant that can write files but cannot run this plugin, such as a chat app or a mail assistant, feeds the vault through an exports folder that `exports` in the [config](#config) names, outside the vault. It writes one folder per topic, such as `exports/web-shop/2026-12-10-cart.md`.

The daily run starts with `node scripts/vault.mjs exports`. It copies each `.md` and `.txt` file of a topic folder into `inbox/<topic>/` when the topic has a project note, `projects/<topic>.md` or `projects/<topic>/<topic>.md`, in that letter case, else into `inbox/general/`, and then moves the original to `exports/_done/<topic>/`, where it stays. A taken name gets `-1`, `-2` in both places. Then the run files the copies like any inbox file: the rules screen takes them first, and content filed before goes to the archive unread. Last, it writes the project names, one per line, but those that start with a blank, to `exports/topics.txt`, so the other assistant can reuse them as topic names; a project note the same run creates is listed from the next run on.

It deletes nothing in the exports folder and overwrites only `topics.txt`. It leaves in place a topic folder whose name starts with a blank, such as a space, other file types, dot-files, files at the top of the folder, a file changed within the last minute, which may still be being written, a file with a second hard link, and every symlink, and it refuses a symlinked `_done/`. The copies get mode 0600, whatever mode the original has. A file it could not copy or move stays and is named in the report; a file copied but not moved is copied again by the next run and archived unread, unless it holds no text. The scheduled daily run must be allowed to write the exports folder. Whatever writes there feeds your vault, as the inbox does: give that folder only to an assistant you trust that far. `topics.txt` shows it the names of your projects. Forgetting a person leaves the files in `exports/_done/` as they are.

At each session start the plugin creates the folders and files that are missing in the vault. It never overwrites or deletes a file there. When the vault folder itself is missing, for example moved or on a drive that is not mounted, it creates nothing and tells the agent instead.

[Obsidian](https://obsidian.md/) is the recommended editor: open the vault folder as an Obsidian vault to browse and edit it. The vault stays plain Markdown that any editor opens, and the plugin ships no editor of its own; its one built-in view is the [dashboard](#dashboard). [Open the vault in Obsidian](docs/obsidian.md) shows the plugins and views for its tasks, commitments, people and projects.

On macOS the vault may not be under `~/Desktop` or `~/Documents`. macOS privacy protection blocks scheduled jobs in those folders, so they could not read or write the vault.

## Commands

| Claude Code, Copilot CLI | Codex | Antigravity | Does |
|---|---|---|---|
| `/second-brain:brain-setup [full]` | `$brain-setup [full]` | `/brain-setup [full]` | Sets up or changes your second brain. The basic setup asks only for the vault folder and whether skills may use the web, and switches on the default packs; `full` runs every round: the vault folder, the packs and their setup, your employer's rules and review criteria, your rules, and Obsidian |
| `/second-brain:employer` | `$employer` | `/employer` | Reads the company documents you name (file, URL or pasted text) and notes, with sources, the employer rules in `rules.md` and your review criteria in `goals.md`. A rerun shows what changed and writes after your yes |
| `/second-brain:dig <question>` | `$dig <question>` | `/dig <question>` | Researches the question and writes `research/<date>-<slug>.md` with its sources, linked from the project note. A question about an error gets `research/fix-<slug>.md`, titled with the error text: the cause, the fix and the sources |
| `/second-brain:ask <question>` | `$ask <question>` | `/ask <question>` | Answers the question from the vault alone, citing the note and line behind each claim, or says that the vault holds no answer |
| `/second-brain:poc <idea>` | `$poc <idea>` | `/poc <idea>` | Builds a small proof of concept in `poc/<slug>/`. When [CedarLoom](https://github.com/CedarLoom/cedarloom) is installed and you name a repository, it files one issue there instead |
| `/second-brain:ingest`, or "ingest this" | `$ingest`, or "ingest this" | `/ingest`, or "ingest this" | Copies the items you hand over, files, folders or pasted text, into `inbox/<project>/` or `inbox/general/` and says which; the daily run files them |
| `/second-brain:daily` | `$daily` | `/daily` | Files the inbox into notes by the core and the packs that are on, archives the raw files and appends the day's review to `daily/<date>.md`; on Friday it also drafts the weekly status there. Last, it writes the [dashboard](#dashboard) |
| `/second-brain:weekly` | `$weekly` | `/weekly` | Drafts the weekly status for your manager into today's `daily/<date>.md`, each line with its note. It sends nothing |
| `/second-brain:templates` | `$templates` | `/templates` | Lists the template packs and switches one on or off; a pack that is off by default needs your yes. Then asks the pack's setup questions |

No command sends a message or spends money; the one issue that `poc` may file is the only thing it posts. All keep to your `rules.md`.

## Daily run

The daily command reads the `.eml`, `.msg`, `.txt`, `.md` and `.json` files and session pointers at the top of `inbox/` and in its folders one level down, such as `inbox/web-shop/` and `inbox/general/`, after the [exports folder](#an-exports-folder) and the rules screen. An item in `inbox/<project>/` files into the project note. It files what they hold by `templates/core.md`: meetings into `## Meetings` of the daily note, fixes into `research/`, and decisions, `## Log` and `## Tasks` lines into the project notes in `projects/`. Then it files by each template pack that is on, in the order of `templates` in the config. Every line it writes ends with its source:

```markdown
## Tasks

- [ ] Send the billing draft to Riya [due:: 2026-12-09] (source: mail 2026-12-05 "Billing draft")
```

A due date is written in the Dataview format of Obsidian Tasks; the review also reads the Tasks emoji format. Then it moves each file it read to `archive/<date>/`, a file of `inbox/<project>/` to `archive/<date>/<project>/`, and appends a review to `daily/<date>.md`, one per run:

- `### Tasks`: the open `## Tasks` lines of the project notes due today or earlier.
- One block per pack that is on, named by its title, from the pack's `## Review`.
- `### Visibility chances`: new wins that a person under `## Audience` in `goals.md` should see.
- `### Possible rule conflicts`: each note that may break a rule in `rules.md`, with the rule, and each note line that may hold a secret, with the secret's kind.
- `### Duplicates`: how many inbox files held content filed before and went to the archive unread, each with the file it matches.
- `### Health`: what the hygiene check found, done and asks.

The run files each content once. It keeps a hash of each filed file's content, with its archived path, in `filed-hashes.txt` in the config folder. In UTF-8 text, line endings, a BOM, trailing blanks and Unicode normalization do not change the hash. An inbox file with a known hash, such as the same export saved twice or saved again under a new date, moves to its archive folder unread, whatever its name or folder. To file one again, delete the line of `filed-hashes.txt` that names the file it matches, the path after `same as` in the review, and move it back into `inbox/`. A line counts only while its archived file is in the vault, so a vault restored to before a run files that content again. An empty file has no hash.

A line is not added where its section already holds its text with a source, its own or another: the row there keeps its source. A closed task, such as `- [x]` or `- [-]`, holds back only a line from its own source, so a task planned again from a later export is added. A weekly status line whose source is a link is held back only by the same line.

The daily run fetches nothing: the inbox holds what you and your tools drop there. Files of other types stay in the inbox, and so do a file the run could not read, a sync conflict copy and the file it copies; the run reports how many are left.

### Health

Before the review, the run checks the vault for decay with `scripts/health.mjs`, without a model. You can run it yourself: `node scripts/health.mjs` prints the findings as JSON and one summary line, and changes nothing. After them it lists each optional tool of `tools.json`, such as Obsidian, as present or missing with its install command, for information only: a missing tool is no finding.

- Every run: sync conflict copies (Syncthing `.sync-conflict-`, Dropbox and Nextcloud `conflicted copy`, Obsidian Sync `Conflicted copy`, each right before the extension or a counter such as ` (1)`) with the note each belongs to, outside `archive/` and `inbox/skipped/`, old inbox files, front matter with missing keys, values outside the core's lists, an unquoted `[[link]]` or a broken block, duplicate people and projects, also of the same name in two folders, such as `people/team/Sam.md` and `people/customer/Sam.md`, an alias on two notes, a person in `owe`, `wait` or `people` with no person note (while `crm` is on), the count of unresolved links, and each line a `Lines:` rule's pattern does not fit.
- First run of the week, also: the unresolved links, the five oldest orphans in `people/`, `projects/`, `research/` and `poc/` (a project that `Home.md` embeds is linked), `active` projects with no dated line, open tasks long undated or long overdue, the same open task twice (by its `ref` when it has one), and long notes.
- First run of the month, also: people with no `## Log` line for a long time.

The run makes two fixes on its own: it moves an inbox file that a note already names as its source, and that came into the inbox before that note last changed, to `archive/<date>/` (a file of `inbox/<folder>/` to `archive/<date>/<folder>/`), and it inserts a missing `date` in a daily note or `project` in a project note as one line. Every other fix is a question. A conflict copy gets neither: merge the two versions yourself. Each finding has an id such as `H-1a2b3c4d`, and `### Health` lists each change with its undo data:

```markdown
### Health

- Moved: inbox-old 1 (was 0).
- Done H-893b9c55: moved "inbox/notes.txt" to "archive/2026-12-09/notes.txt"
- Ask H-584c51be: Archive inbox/scan.pdf, unchanged since 2026-11-20? Answer "H-584c51be yes" or "H-584c51be no".
```

Tell your agent "H-584c51be yes" or "undo H-893b9c55"; it runs `node scripts/daily.mjs answer <id> yes|no` or `node scripts/daily.mjs undo <id>`. A question you answer no is never asked again, and an undone change is not made again. A run asks at most three questions; the others wait for the first run of the week. A clean run writes one line, such as `- Ok: 2,014 notes checked, inbox empty, nothing for you.`

### Schedule it

Run the daily command headless from your scheduler, in the vault folder. These examples call Claude Code at 7:00 with the vault in `~/second-brain`:

- `--permission-mode acceptEdits` with `--add-dir` lets the run write its plan into the config folder.
- `Bash(node *)` lets it run the plugin's scripts, and `Read` lets it read session transcripts outside the vault.

`Bash(node *)` allows any Node.js code, and the inbox holds mail from others. The command tells the agent to treat file content as data; schedule it only for an inbox you trust that far.

crontab (Linux and macOS), one line, added with `crontab -e`:

```text
0 7 * * * cd "$HOME/second-brain" && PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" claude -p "/second-brain:daily" --permission-mode acceptEdits --add-dir "$HOME/.config/second-brain" --allowedTools "Bash(node *)" Read >> /tmp/second-brain-daily.log 2>&1
```

launchd (macOS), saved as `~/Library/LaunchAgents/local.second-brain.daily.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>local.second-brain.daily</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-lc</string>
    <string>cd ~/second-brain &amp;&amp; claude -p "/second-brain:daily" --permission-mode acceptEdits --add-dir ~/.config/second-brain --allowedTools "Bash(node *)" Read</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key>
    <integer>7</integer>
    <key>Minute</key>
    <integer>0</integer>
  </dict>
  <key>StandardOutPath</key>
  <string>/tmp/second-brain-daily.log</string>
  <key>StandardErrorPath</key>
  <string>/tmp/second-brain-daily.log</string>
</dict>
</plist>
```

Load it with `launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.second-brain.daily.plist`. The login shell (`zsh -l`) reads `~/.zprofile` for your `PATH`. When `node` or `claude` comes from a version manager set up in `~/.zshrc`, start the command with `PATH=...` as in the crontab line.

## Dashboard

The daily run ends with `node scripts/dashboard.mjs`; you can also run it yourself. It reads the vault and writes one page, `dashboard.html` in the config folder (`$SECOND_BRAIN_HOME`), readable only by you (mode 0600), and prints its path. Open it in a browser. Each run also appends one row of the day's date and its open and done `## Tasks` lines to `tasks.csv` in the config folder, created with mode 0600: done tasks carry no date, so these rows give the trend. `node scripts/dashboard.mjs --json` prints the data the page embeds as JSON and writes no file, so another front end can show the same views; it holds what the page holds. Its `tasks` array lists each `## Tasks` line of a project note with its project index `j`, its `text` without the checkbox, the first due date, its `[field:: value]` fields and its source, its `state` (`open` for `- [ ]`, `doing` for `- [/]`, `done` for `- [x]`), its `due` date, an `overdue` flag and its source `note`. Tasks in people notes are never included.

The page shows who you work with, how often, where your wins cover your review criteria and what is promised both ways. An interaction is a dated line that names a person: a `## Log` line in `people/<name>.md`, a meeting under `## Meetings` that names the person or an alias, or an `owe`, `wait` or `seen` field.

- Home: what is late today, six tiles (open tasks, doing, overdue, I owe, I wait for, wins in the period), each with a weekly line, the Needs attention list (overdue tasks, late commitments and the people, or in roles mode the groups, not heard from in 14 days or never, oldest first, with filters), open and done tasks per week, and wins per month by review criterion.
- Projects: a board of the project notes by `status` (Active, Paused, Done, No status), each card with its open and overdue `## Tasks` lines, its wins in the period, the done share of its tasks, the date of its last dated line, its decisions in the period and, for a folder project, the other notes of its folder, whose tasks, decisions and wins count for it. Tasks shows that project on the Tasks board.
- Tasks: a board of the `## Tasks` lines of project notes by state (To do, Doing, Done) with a project picker. Each card shows its project and due date, "N days late" when overdue and "Due soon" within 7 days. The Done column shows the tasks due since the start of the period, or without a due date.
- People: days since last contact against 14 and 30 days, interactions per person by source, and contact per person per week.
- Review: wins per criterion with and without an effect, strengths and gaps read from the wins, and the evidence: every win of the period with its criterion, `kind`, project and effect.
- Decisions: the `## Decisions` lines of project notes in the period by month, newest first, with project and `status`, then the undated ones. A project picker and the By project list show one project's decisions. A decision is dated by its source, else by its leading date.
- The Doing, I owe and I wait for lines are no history: they count the items open today by due week, from 5 weeks back to 2 weeks ahead, so completing an item removes it from its week. Overdue counts the tasks overdue today by the week their due date passed.
- An in-progress task, `- [/]`, counts as open in every count of the page and of `tasks.csv`.
- Open and done tasks per week shows, per week, the counts of that week's last run from `tasks.csv`, and the Open tasks tile shows the same weeks. A done task is a `- [x]` line under `## Tasks`, so deleting a done line lowers the done count. A week without a run leaves a gap in the line; the Done line is dashed.
- A period picker offers the last 30 or 90 days or 12 months; open commitments and tasks count whatever their date. Light and dark follow your system until you pick the other one with the switch, which the browser remembers; switching back follows your system again. Every chart has a collapsed Show values table of its values, and every status shows as text or an icon besides its color.
- Each task, project and project note link opens the note in Obsidian, by the vault's folder name.

The page holds names, organizations, relations, the vault's folder name, project and criterion names, project and decision `status` values, dates, counts and the text of each decision and of each `## Tasks` line in a project note or another note of a folder project, with the path of that note. It holds no log or win text, and no aliases or mail addresses outside a decision's or task's text and the vault's folder name. Add `?share=1` to its address to name people by rank and hide organizations, decision and task text and the notes of a folder project, with no Obsidian link on the Projects and Tasks boards, for example for a screen share; project names stay. The file still holds the decision and task text, so share the screen, not the file. In roles mode (`people` is `"roles"` in the [config](#config)), the page counts only the group labels, never a person by name, lists no notes of a folder project and names a task's project note in place of its own note, as a note's name could be a person's, and drops `?share=1` and the People tab. Needs attention lists the groups not heard from, and commitments name their group. Decision and task text shows as written.

It makes no network request and works offline: its policy allows only its own scripts and styles, [Chart.js](https://www.chartjs.org/) from `vendor/` under the MIT license, and the CedarLoom brand tokens and [Albert Sans](https://github.com/usted/Albert-Sans) font inlined from `brand/`, a copy of `brand/` in [CedarLoom/cedarloom](https://github.com/CedarLoom/cedarloom). The font is under the SIL Open Font License 1.1 in `brand/fonts/OFL.txt`.

## Session pointers

When an agent session ends, or on Antigravity after the first turn that finds the vault, the plugin writes one JSON file into `inbox/`, so a later run can pick up what happened:

```json
{
  "agent": "claude-code",
  "project": "web-shop",
  "session_id": "4f1c...",
  "transcript_path": "/Users/you/.claude/projects/.../4f1c....jsonl",
  "ended_at": "2026-12-07T17:30:00.000Z"
}
```

`project` is the name of the folder the session ran in, or `null` when the agent names no folder. `transcript_path` is `null` when the agent gives no transcript path at session end. The daily run then looks for the transcript where the agent keeps it: Claude Code in `~/.claude/projects/`, Codex in `~/.codex/sessions/` and `~/.codex/archived_sessions/` (or `CLAUDE_CONFIG_DIR` and `CODEX_HOME` when set). For other agents it finds none, so their pointers name only the session, project and time. The rules screen matches such a pointer with the path it finds. The pointer copies nothing from the transcript. Without a config the plugin writes nothing. `sessions` in the [config](#config) turns the pointers off or limits them to listed folders.

Every agent runs the same hook, `node hooks/hook.mjs --host <name> start|end`, with its JSON payload on standard input. It reads the session id from `session_id`, `sessionId`, `conversation_id` or `conversationId`, and the transcript path from `transcript_path` or `transcriptPath`. Each agent fires the hook in its own way:

- Claude Code: the `SessionEnd` hook, when the session exits or is cleared.
- Codex: the `SessionEnd` hook, when Codex closes, when a conversation is archived or deleted, or after 30 idle minutes with no client showing it. Codex runs a plugin's hooks only after you trust them with `/hooks`.
- Antigravity: the `Stop` hook, at the end of the first turn of a conversation that finds the vault. Antigravity has no session end event, so `ended_at` is the time of that turn, and the transcript goes on after it. Later turns and the conversation's subagents write nothing, also once the daily run has moved the pointer out of `inbox/`. To know which conversations already have a pointer, the plugin keeps one empty file per conversation in `antigravity/` in the config folder.
- Copilot CLI: the `sessionEnd` hook, when the session exits or is cleared, and once at the end of a `copilot -p` run. Copilot CLI gives no transcript path, so `transcript_path` is `null`. A resumed session leaves one more pointer when it ends, and a session closed before its first prompt leaves none. With Copilot CLI's session sandbox on, the hooks run inside it: without read access to the config folder and write access to the vault, a session gets no vault context and leaves no pointer.

## Config

The config is `config.json` in the folder `$SECOND_BRAIN_HOME`, by default `~/.config/second-brain/config.json`:

```json
{
  "vault": "~/second-brain",
  "thresholds": {},
  "templates": []
}
```

- `vault`: the vault folder, an absolute path or one that starts with `~/`.
- `thresholds`: numbers of 0 or more that the plugin's features read. The Health check reads `inboxDays` (default 7), `staleProjectDays` (90), `undatedTaskDays` (90), `overdueTaskDays` (30), `quietPersonDays` (180) and `noteLines` (1000).
- `templates`: the ids of the template packs that are on. The session start names them in this order. A missing key means none.
- `sessions`: which sessions leave a [session pointer](#session-pointers). A missing key means every session. `"off"` means none. `{"allow": ["~/work/web-shop", "/srv/api"]}` means only a session whose every folder lies in a listed folder or below it: the folder it ends in, on Claude Code also the folder it started in, and on Antigravity each workspace folder. Each listed folder is an absolute path or starts with `~/`. Folders are compared with symlinks resolved and as text otherwise: write each in the case the agent reports, or its sessions leave no pointer. A `..` in a listed folder drops the name before it as text, even when that name is a symlink. A listed folder that no longer resolves matches no session. Any other value stops the plugin's scripts with an error, so no pointer is written.
- `people`: `"names"`, the default, or `"roles"`. In roles mode the agent writes a group label (`team`, `management`, `customer side` or `other org`) wherever it would name a person in the vault, and never a name, alias, mail address or a role that one person holds. With `crm` on, `people/` holds one note per label, and the daily run refuses a plan that writes any other person note. The [dashboard](#dashboard) drops its per-person views. Notes written before the switch keep their names. Any other value stops the plugin's scripts with an error.
- `dashboard`: `"on"`, the default, or `"off"`. Off, `dashboard.mjs` writes and prints nothing but that it is off, so the daily run skips the dashboard. An older `dashboard.html` stays until you delete it. Any other value stops the plugin's scripts with an error.
- `offline`: `true` stops the skills that use the web before any network call, with the reason: dig stops at its start, and employer fetches no URL and asks for a file or pasted text instead. A missing key or `false` allows the web. Any other value stops the plugin's scripts with an error. It binds these two skills alone, not your agent's own tools: where notes may not leave approved systems, also limit the agent's web access in its own settings. Setup asks once; switch it with `node scripts/vault.mjs offline on` or `off`, which keeps the other keys.
- `exports`: the [exports folder](#an-exports-folder) of another assistant, an absolute path or one that starts with `~/`. A missing key means none. `node scripts/vault.mjs exports` refuses it with an error, and the daily run goes on without it, when it holds the vault or the config folder or lies in one, is your home folder or a folder above it, also through a symlink, or on macOS lies under `~/Desktop` or `~/Documents`.

## Templates

A template pack is a file `templates/<id>.md` in the plugin. It tells the agent what to file, review and answer for one kind of work, by the shared rules in `templates/core.md`. Each session start names the core file and the file of each pack that is on, so the agent reads a pack only when its work comes up. An id without a pack file in the installed version is skipped, and the session says so.

Switch packs with the templates skill, or with the script:

```sh
node scripts/vault.mjs templates             # each pack: id, title, on or off, summary
node scripts/vault.mjs templates add <id>    # switch a pack on
node scripts/vault.mjs templates remove <id> # switch a pack off
```

Both commands rewrite `config.json` and keep its other keys. Switching a pack off stops its filing from the next session on; its notes stay in the vault.

## Two brains

One config names one vault, and no command reads two vaults. For a second, separate brain (for example a private one), start your agent with another `SECOND_BRAIN_HOME`:

```sh
alias claude-private='SECOND_BRAIN_HOME="$HOME/.config/second-brain-private" claude'
```

In a `claude-private` session, the agent sets up and uses the second vault. Sessions started without the variable keep using the first one.

## Backups and sync

The vault is the only copy of your notes, and the daily run changes it every day while nobody watches. Back it up with version history, so you can restore a note as it was before a run: for example a git repository of the vault folder that you commit to every day, or your system backup, such as Time Machine on macOS. A git repository in the vault folder shares the notes' disk: push it to a private remote, or keep another copy off the device. A sync service alone is no backup: it copies a deleted or broken note to every device.

The vault holds notes on people and content from your employer. Keep its backup in a private repository or encrypt it, and follow your employer's rules on where their content may go.

Sync the vault with one sync service only, and schedule the daily run on one machine only, as [Open the vault in Obsidian](docs/obsidian.md#while-obsidian-is-open) explains. Two machines that run it on one synced vault both file and move the same inbox files.

These files stay on each machine and never go into the vault, its sync or its repository:

- The config folder (`$SECOND_BRAIN_HOME`), with `config.json`, `dashboard.html`, the task counts `tasks.csv`, the hashes of filed inbox files `filed-hashes.txt` and the daily plan `daily-plan.json`. Each machine has its own config folder; keep it outside the vault.
- The session transcripts that the [session pointers](#session-pointers) name. They stay where the agent saved them, such as `~/.claude/projects/`. A pointer holds only the path, so on another machine it names a file that is not there.

## Your responsibility

What goes into the vault is your responsibility, under your employer's rules. The tool does not check it beyond the rules you give it in `rules.md` and the likely secrets the audit lists.

## License

[MIT](LICENSE)
