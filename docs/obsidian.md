# Open the vault in Obsidian

The vault is a plain folder of Markdown files, so [Obsidian](https://obsidian.md/) opens it as it is. This page shows how to see its tasks, commitments, people and projects there. Obsidian is free for personal and work use ([license](https://obsidian.md/license)), and no step here needs Obsidian Sync, Publish or another paid service.

## Open the vault

The Obsidian round of brain-setup (round 6 of `full`, or a rerun that picks it) checks whether Obsidian is installed, installs it after your yes and opens the vault in it. `node scripts/tools.mjs` lists the optional tools with how to install each; it installs nothing.

Obsidian opens a vault by its link only once it knows the folder. For a vault it does not know yet, the round opens Obsidian's vault list instead:

1. Choose **Open folder as vault** and pick the vault folder, the `vault` of your `config.json`, by default `~/second-brain`.
2. Obsidian adds its settings folder `.obsidian/` to the vault. The plugin's scripts skip folders that start with a dot, so they leave it alone.

Open the existing vault folder rather than creating a new vault elsewhere. On macOS the vault may not be under `~/Desktop` or `~/Documents`: see [the vault](../README.md#the-vault).

## Plugins

| Plugin | Kind | Reads |
|---|---|---|
| [Bases](https://obsidian.md/help/bases) | core | front matter, such as `status` of a project and `relation` of a person |
| [Tasks](https://publish.obsidian.md/tasks/) | community | task lines with `[due::]` and `[completion::]` |
| [Dataview](https://blacksmithgu.github.io/obsidian-dataview/) | community | inline fields such as `[owe::]` and `[wait::]` on task lines |

Bases is on by default. After your yes, the Obsidian round of brain-setup installs Tasks and Dataview at the versions `tools.json` pins, from their GitHub releases, each file checked against its pinned SHA-256. In a Tasks it installs, it sets **Task Format** to **Dataview**, so Tasks reads and writes `[due:: 2026-12-11]` and `[completion:: 2026-12-11]`, the format the agent writes ([Dataview format](https://publish.obsidian.md/tasks/Reference/Task+Formats/Dataview+Format)). In this format Tasks no longer reads its emoji dates.

The round only creates files that are missing in `.obsidian/` and keeps every file there as it is, so a setting you changed stays yours. It names each kept file with what you would change by hand:

- Bases off: switch it on under **Settings > Core plugins**.
- Plugins you declined, or whose download failed: install Tasks and Dataview under **Settings > Community plugins > Browse**, enable them and set the Tasks format as below.
- Tasks that was there before: under its settings, set **Task Format** to **Dataview**. Without its own settings it runs on its emoji format, and the round does not change that for you.
- A vault with other community plugins: enable Tasks and Dataview under **Settings > Community plugins**.

Community plugins run only after you trust the vault. When Obsidian first opens it with plugins, choose **Trust author and enable plugins**; in Restricted mode Obsidian ignores them ([plugin security](https://obsidian.md/help/plugin-security)). Obsidian asks only once: if you chose Restricted mode before, select **Turn on community plugins** under **Settings > Community plugins**. If Obsidian had the vault open during the round, quit and reopen it. Later updates of the plugins are yours, under **Settings > Community plugins**.

## Projects and people

The round writes two views at the top of the vault, each only when the file is missing, from the files linked here, which hold their text:

- `Projects.base`, projects by `status` (`active`, `paused`, `done`), from [obsidian/Projects.base](../obsidian/Projects.base). Its first view, **Status cards**, shows one card per project, grouped by status. Its second view, **Projects by status**, is the same as a table.
- `People.base`, people by `relation` (`manager`, `report`, `peer`, `stakeholder`, `external`) with the `crm` pack on, from [obsidian/People.base](../obsidian/People.base).

Open the file to see its views, and switch between them at the top of the view. The views read front matter links only when they are quoted, as the agent writes them: `people: ["[[Riya Patel]]"]`.

Embed a view in any note with `![[Projects.base]]`, which shows the first view, or name the view, as in `![[Projects.base#Projects by status]]`. A `Projects.base` from an earlier setup is kept as it is: to get the cards, copy the `Status cards` view from [obsidian/Projects.base](../obsidian/Projects.base) into your file as the first entry under `views:`, so `![[Projects.base]]` shows it.

## Home

The round also writes `Home.md` at the top of the vault when it is missing, from [obsidian/Home.md](../obsidian/Home.md). It needs no community plugin: it embeds the status cards of `Projects.base` and lists, with core Search, the open tasks of `projects/` and `daily/`, the commitments you owe (`[owe::]`) and those you wait for (`[wait::]`). The open tasks include the commitments. A `Home.md` you already had is kept: copy the `query` blocks from the linked file into it.

Under `## Tasks by project`, `Home.md` embeds the `## Tasks` section of each project note, with checkboxes you can tick there. An embed shows the tasks once its note has a `## Tasks` section. When the daily run creates a project note, it adds the note's link as a `###` heading and its embed, `![[projects/<name>#Tasks]]`, or `![[projects/<name>/<name>#Tasks]]` for a folder project, in name order. It adds each project once and changes nothing else in `Home.md`. A `Home.md` without the `## Tasks by project` heading stays as it is: add the heading to get the embeds of the projects created from then on. A project created before that gets no entry: add its two lines by hand. A name with one of the characters `[ ] # ^ |`, or one that ends in `.md`, gets none, as no link can carry it: rename the note, then add its two lines by hand.

`Home.md` has no front matter, so the Health check of the daily run does not ask for the keys of a vault note. Keep it that way when you edit it. The `query` blocks need the core Search plugin, which Obsidian switches on by default.

## Open tasks and commitments with Dataview

With Dataview on, paste these queries into a note of your own, such as `Home.md`. Leave that note without front matter, as above. Each query reads `projects/` and `daily/` only, so raw files in `inbox/` and `archive/` stay out.

Open tasks, without the commitments:

````markdown
```dataview
TASK
FROM "projects" OR "daily"
WHERE !completed AND !owe AND !wait
SORT due ASC
```
````

Open commitments you owe:

````markdown
```dataview
TASK
FROM "projects" OR "daily"
WHERE !completed AND owe
SORT due ASC
```
````

Open commitments you wait for:

````markdown
```dataview
TASK
FROM "projects" OR "daily"
WHERE !completed AND wait
SORT due ASC
```
````

Ticking a task in the result ticks it in its note.

Open tasks past their due date. A commitment you moved to a later date keeps its first `due` and gets a `moved to <date>` sub-line, so this query leaves it out; the daily review lists it by its moved date. A task in progress, `[/]`, counts as open. A task with any other mark in its box, such as `[-]` for cancelled, counts as closed:

````markdown
```dataview
TASK
FROM "projects" OR "daily"
WHERE (status = " " OR status = "/") AND due AND due < date(today) AND !any(children, (c) => startswith(c.text, "moved to "))
SORT due ASC
```
````

## Decisions and wins with Dataview

Decisions across projects, from the lines under `## Decisions` in each project note, each with its `[status::]`:

````markdown
```dataview
TABLE WITHOUT ID L.text AS Decision, file.link AS Project
FROM "projects"
FLATTEN file.lists AS L
WHERE meta(L.section).subpath = "Decisions" AND !L.parent
SORT file.name ASC
```
````

Wins per review criterion and month, from the lines under `## Wins` that start with a date and have a `[criterion::]`, newest month first. The month comes from that date:

````markdown
```dataview
TABLE WITHOUT ID key[0] AS Criterion, key[1] AS Month, length(rows) AS Wins
FROM "projects" OR "daily"
FLATTEN file.lists AS L
WHERE meta(L.section).subpath = "Wins" AND L.criterion AND regexmatch("^[0-9]{4}-[0-9]{2}-[0-9]{2}", L.text)
GROUP BY [L.criterion, substring(L.text, 0, 7)]
SORT key[1] DESC, key[0] ASC
```
````

## Hide the inbox and the archive

`inbox/` holds raw files waiting for the daily run, and `archive/` the raw files it has filed, and those whose content it had filed before. Hide both, so search and the graph show your notes only:

1. Open **Settings > Files and links > Excluded files** and select **Manage**.
2. Add `inbox/` and `archive/`.

Excluded files are hidden in search, the graph view and unlinked mentions, and less noticeable in the quick switcher ([settings](https://obsidian.md/help/settings)). The queries of `Home.md` and the Dataview queries above leave them out by their `path:` or `FROM` line.

The [dashboard](../README.md#dashboard) is `dashboard.html` in the config folder (`$SECOND_BRAIN_HOME`), not in the vault, so Obsidian does not show it. Open it in a browser. Keep the config folder outside the vault, so the page is not synced or indexed with your notes.

## While Obsidian is open

Obsidian picks up files changed outside it while it is open ([data storage](https://obsidian.md/help/data-storage)). What the agents and the scheduled daily run write appears without a restart.

- Sync the vault with one service only: Obsidian Sync, iCloud, Dropbox, OneDrive, Git or another, but not two at once. Two services on the same files can cause conflicts ([switch sync](https://obsidian.md/help/sync/switch)).
- Schedule the daily run on one device only. Runs on two synced copies can read the same inbox files before the sync moves them, and file them twice.
