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

The round writes two views at the top of the vault, each only when the file is missing, from the files linked here, which hold their text: `Projects.base`, projects by `status` (`active`, `paused`, `done`), from [obsidian/Projects.base](../obsidian/Projects.base), and `People.base`, people by `relation` (`manager`, `report`, `peer`, `stakeholder`, `external`) with the `crm` pack on, from [obsidian/People.base](../obsidian/People.base). Open the file to see the table. The views read front matter links only when they are quoted, as the agent writes them: `people: ["[[Riya Patel]]"]`.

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
