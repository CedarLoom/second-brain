# Dashboard design

[dashboard.html](dashboard.html) is the reference design of the dashboard page. Open it in a browser from a clone: it runs with the Chart.js copy in `vendor/` and loads Albert Sans from Google Fonts. Its data is a synthetic vault embedded in the page.

## Views

- **Home**: what is late today, six tiles with a weekly trend each, the Needs attention list with filters, open and done tasks per week, and wins per month.
- **Projects**: a board of projects by status (Active, Paused, Done, No status), each card with open, overdue and win counts, task progress and a link to its tasks.
- **Tasks**: a board of tasks by state (To do, Doing, Done) with a project filter and late chips.
- **People**: days since last contact, interactions by source and contact per week.
- **Review**: wins per review criterion, strengths and gaps, and the evidence list.
- **Decisions**: a timeline of decisions by month, filtered by project.

## What the design fixes

- Light and dark themes follow the system setting, with a switch. Layouts hold at 1280 px and at 390 px.
- Status never depends on color alone: late items carry an icon and a chip, the Done trend line is dashed, and wins without a measured effect are outlined bars.
- Every chart has a "Show values" table.
- On phone, every control is at least 44 px tall, and the tab strip fades on a side where more tabs hide.
- On the Tasks board, a done task due in the future reads "due", and one due in the past "was due".

## Behavior the build adds

- Filter clicks and theme changes update only what changed: charts do not redraw, and open "Show values" tables stay open.
- Tooltips close on Escape, open on tap and are tied to their trigger with `aria-describedby`. Heatmap cells are reachable by keyboard.
- Tile trends use the same weekly rows as the trend chart, gaps included. With no overdue task, the Overdue tile says "all on time".
- Every Obsidian link has "opens in Obsidian" in its accessible name. Decisions and evidence rows tied to a project link to its note.
- A person never contacted shows "never", and the end labels of the contact chart fit at 390 px.
- Strengths and gaps sit under their own headings. Screen readers read the month headers of the Decisions timeline.

## Out of scope

- An "Overdue only" filter on the Tasks board.
- Sticky column headers on the phone Tasks board.
