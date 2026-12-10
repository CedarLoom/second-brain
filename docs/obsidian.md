# Open the vault in Obsidian

The vault is a plain folder of Markdown files, so [Obsidian](https://obsidian.md/) opens it as it is. This page shows how to see its tasks, commitments, people and projects there. Obsidian is free for personal and work use ([license](https://obsidian.md/license)), and no step here needs Obsidian Sync, Publish or another paid service.

## Open the vault

Round 6 of brain-setup (`full`, or picked on a rerun) does this for you. It checks for Obsidian and, when it is missing, shows the install command and runs it only after your yes, never with sudo: `brew install --cask obsidian` on macOS, the Flathub app `md.obsidian.Obsidian` as a user install on Linux. On Windows it gives the [download link](https://obsidian.md/download). Then it opens the vault through `obsidian://open` when Obsidian already lists it, else Obsidian's vault list (`obsidian://choose-vault`), where you take step 1 below. It reads Obsidian's vault list and never writes Obsidian's files.

By hand:

1. In Obsidian, choose **Open folder as vault** and pick the vault folder, the `vault` of your `config.json`, by default `~/second-brain`.
2. Obsidian adds its settings folder `.obsidian/` to the vault. The plugin's scripts skip folders that start with a dot, so they leave it alone.

Open the existing vault folder rather than creating a new vault elsewhere. On macOS the vault may not be under `~/Desktop` or `~/Documents`: see [the vault](../README.md#the-vault).

## Plugins

| Plugin | Kind | Reads |
|---|---|---|
| [Bases](https://obsidian.md/help/bases) | core | front matter, such as `status` of a project and `relation` of a person |
| [Tasks](https://publish.obsidian.md/tasks/) | community | task lines with `[due::]` and `[completion::]` |
| [Dataview](https://blacksmithgu.github.io/obsidian-dataview/) | community | inline fields such as `[owe::]` and `[wait::]` on task lines |

- Bases: switch it on under **Settings > Core plugins**.
- Tasks and Dataview: install them under **Settings > Community plugins > Browse**, then enable them. Both are free.
- Tasks: under its settings, set **Task Format** to **Dataview**. Tasks then reads and writes `[due:: 2026-12-11]` and `[completion:: 2026-12-11]`, the format the agent writes ([Dataview format](https://publish.obsidian.md/tasks/Reference/Task+Formats/Dataview+Format)). In this format Tasks no longer reads its emoji dates.

## Projects and people

Save each view below as a file with the `.base` extension at the top of the vault, for example `Projects.base` and `People.base`. Open the file to see the table. The views read front matter links only when they are quoted, as the agent writes them: `people: ["[[Riya Patel]]"]`.

Projects by `status` (`active`, `paused`, `done`):

```yaml
filters:
  and:
    - file.inFolder("projects")
    - file.ext == "md"
views:
  - type: table
    name: Projects by status
    groupBy:
      property: note.status
      direction: ASC
    order:
      - file.name
      - status
      - people
      - repos
```

People by `relation` (`manager`, `report`, `peer`, `stakeholder`, `external`), with the `crm` pack on:

```yaml
filters:
  and:
    - file.inFolder("people")
    - file.ext == "md"
views:
  - type: table
    name: People by relation
    groupBy:
      property: note.relation
      direction: ASC
    order:
      - file.name
      - relation
      - role
      - org
```

Embed a view in any note with `![[Projects.base]]`.

## Open tasks and commitments

Paste these Dataview queries into a note of your own, for example `Open items.md` at the top of the vault. Leave that note without front matter, so the Health check of the daily run does not ask for the keys of a vault note. Each query reads `projects/` and `daily/` only, so raw files in `inbox/` and `archive/` stay out.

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

## Hide the inbox and the archive

`inbox/` holds raw files waiting for the daily run, and `archive/` the raw files it has read. Hide both, so search and the graph show your notes only:

1. Open **Settings > Files and links > Excluded files** and select **Manage**.
2. Add `inbox/` and `archive/`.

Excluded files are hidden in search, the graph view and unlinked mentions, and less noticeable in the quick switcher ([settings](https://obsidian.md/help/settings)). The Dataview queries above leave them out by their `FROM` line.

The [dashboard](../README.md#dashboard) is `dashboard.html` in the config folder (`$SECOND_BRAIN_HOME`), not in the vault, so Obsidian does not show it. Open it in a browser. Keep the config folder outside the vault, so the page is not synced or indexed with your notes.

## While Obsidian is open

Obsidian picks up files changed outside it while it is open ([data storage](https://obsidian.md/help/data-storage)). What the agents and the scheduled daily run write appears without a restart.

- Sync the vault with one service only: Obsidian Sync, iCloud, Dropbox, OneDrive, Git or another, but not two at once. Two services on the same files can cause conflicts ([switch sync](https://obsidian.md/help/sync/switch)).
- Schedule the daily run on one device only. Runs on two synced copies can read the same inbox files before the sync moves them, and file them twice.
