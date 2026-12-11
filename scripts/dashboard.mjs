#!/usr/bin/env node
// The dashboard: one static page of people, projects, wins and criteria, written outside the vault.
//   node scripts/dashboard.mjs          read the vault, write $SECOND_BRAIN_HOME/dashboard.html with mode 0600, append the day's
//                                       task counts to $SECOND_BRAIN_HOME/tasks.csv, print the page's path
//   node scripts/dashboard.mjs --json   print the data the page embeds as JSON and write no file
// While the config's dashboard is "off", both write and print nothing but that. While its people is "roles", the page
// counts only the group labels of GROUPS, so no person name reaches it outside a decision's or task's text, and drops the
// per-person views.
// The page holds names, dates, counts, the fixed values of fields and the text of each decision and of each task line in
// a project note or another note of a folder project, and outside roles mode the paths of those notes: no log or win text,
// and no aliases or mail addresses outside a decision's or task's text. It inlines the libraries of vendor/ and
// scripts/dashboard-page.js, allows only them by hash and loads nothing.
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configPath, DUE, GROUPS, homeDir, isDate, levels, loadConfig, localDate, notePaths, projectNotes as projectPaths, uncomment } from './vault.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const SCRIPTS = ['vendor/chart.js/chart.umd.min.js', 'vendor/chartjs-chart-matrix/chartjs-chart-matrix.min.js', 'vendor/cytoscape/cytoscape.min.js', 'scripts/dashboard-page.js'];
const KINDS = ['delivery', 'collaboration', 'docs', 'company', 'learned'];
const RELATIONS = ['manager', 'report', 'peer', 'stakeholder', 'external'];
const STATUSES = ['active', 'paused', 'done'];
const DECISION_STATUSES = ['accepted', 'superseded'];
// A task line's state by its checkbox. Doing, "- [/]", counts as open in every count, on a commitment line too.
const TASK_STATES = { ' ': 'open', '/': 'doing', x: 'done', X: 'done' };
const FIELD = /\[(\w+)::\s*((?:\[\[[^\]]*\]\]|[^\]])*)\]/g;
const SOURCE_DATE = /\(source:[^)]*?(\d{4}-\d{2}-\d{2})/;
// The source at a line's end: its text is no field, no due date and no name.
const SOURCE = /\s*\(source:.*$/;
const FRONT = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
// A line's text as the page shows it: no fields, and a [[link]] as its target, not its display text.
const plain = (text) => text.replace(FIELD, '').replace(/\[\[([^\]|]*)(?:\|[^\]]*)?\]\]/g, '$1').replace(/\s+/g, ' ').trim();

// The .md notes of a vault folder and its subfolders, or of the top of the folder alone, each with its path in the folder
// and its name; a missing folder has none. The dashboard creates nothing in the vault.
function notes(vault, dir, top = false) {
  let entries;
  try {
    entries = notePaths(vault, dir);
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return entries
    .filter((e) => e.file && !(top && e.path.includes('/')))
    .map(({ path }) => ({ path: path.normalize('NFC'), name: basename(path, '.md').normalize('NFC'), text: readFileSync(join(vault, dir, path), 'utf8') }));
}

const read = (file) => {
  try {
    return readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return '';
    throw e;
  }
};

// A person or project as written: a [[link]] or plain name, without quotes.
const clean = (v) => String(v).trim().replace(/^["']|["']$/g, '').replace(/^\[\[([^\]|]*)(?:\|[^\]]*)?\]\]$/, '$1').trim().normalize('NFC');
const key = (v) => v.toLowerCase();

// The name in a person value: the [[link]], else the text before a note such as ": cares about costs", " (VP)" or " - VP".
// shortcut: a value of more than four words is taken for a note and left out, so a longer name counts only from people/.
function nameOf(raw) {
  const v = String(raw).trim();
  const link = v.match(/^\[\[([^\]|]*)/);
  const n = clean(link ? link[1] : v.split(/[:(,;/]|\s[-\u2013\u2014]\s/)[0]);
  return n.split(/\s+/).length <= 4 ? n : '';
}

// The front matter keys without their YAML comments: a value, or a list written as [a, "b, c"] or as "- a" rows.
function frontMatter(text) {
  const out = {};
  let last = null;
  for (const row of text.match(FRONT)?.[1].split(/\r?\n/) ?? []) {
    const kv = row.match(/^([\w-]+):\s*(.*?)\s*$/);
    if (kv) {
      last = kv[1];
      const v = uncomment(kv[2]);
      out[last] = v.startsWith('[') && v.endsWith(']') ? (v.slice(1, -1).match(/\s*(?:"[^"]*"|'[^']*'|[^,]+)/g) ?? []).map(clean).filter(Boolean) : v ? clean(v) : [];
    } else if (last && Array.isArray(out[last]) && /^\s*-\s+\S/.test(row)) out[last].push(clean(uncomment(row.replace(/^\s*-\s+/, ''))));
  }
  return out;
}

// The rows of a note body, headings included, with their level and their ## and ### headings; fenced code is left out.
function rows(text) {
  const body = text.replace(FRONT, '').split(/\r?\n/);
  let h2 = null;
  let h3 = null;
  return levels(body).flatMap((level, i) => {
    if (level === null) return [];
    const title = body[i].replace(/^#+\s+/, '').trim();
    if (level === 1 || level === 2) [h2, h3] = [level === 2 ? title : null, null];
    else if (level === 3) h3 = title;
    return [{ level, h2, h3, row: body[i] }];
  });
}

function fields(row) {
  const f = {};
  for (const [, k, v] of row.matchAll(FIELD)) f[k.toLowerCase()] ??= v.trim();
  return f;
}

// Reads the vault into the page data: indexes into people, projects and criteria, dates, sources, counts and decisions.
function collect(vault, today, roles) {
  const people = [];
  const byKey = new Map();
  // Each name and alias as written, for the meetings.
  const spelled = [];
  const addPerson = (name, extra = {}) => {
    byKey.set(key(name), people.length);
    spelled.push([name, people.length]);
    people.push({ name, ...extra });
    return people.length - 1;
  };
  if (roles) GROUPS.forEach((g) => addPerson(g));
  // A known person by name or alias, else a new person by the name in the value. A mail address is never a name.
  const person = (raw) => {
    const whole = clean(raw);
    if (byKey.has(key(whole))) return byKey.get(key(whole));
    // In roles mode only a label or a group note's alias, so no person is added.
    if (roles) return byKey.get(key(nameOf(raw))) ?? -1;
    const n = nameOf(raw);
    if (!n) return -1;
    return byKey.get(key(n)) ?? (n.includes('@') ? -1 : addPerson(n));
  };
  // A list splits at commas outside [[links]], so [[Doe, Jane]] stays one person.
  const persons = (raw) => [...new Set((String(raw).match(/(?:\[\[[^\]]*\]\]|[^,])+/g) ?? []).map((v) => person(v)).filter((p) => p >= 0))];

  // The project notes as vault.mjs finds them; a folder project's other notes belong to it and are listed by their path in
  // the folder. A note whose path holds a mail address stays out, as in people/.
  const inProjects = notes(vault, 'projects').filter((n) => !n.path.includes('@'));
  const found = inProjects.length ? projectPaths(vault).map((p) => p.normalize('NFC')) : [];
  const projectNotes = inProjects.filter((n) => found.includes(n.path));
  const projects = projectNotes.map((n) => n.name);
  const projectKeys = new Map(projects.map((p, i) => [key(p), i]));
  // The project of each note in projects/: its own, or the folder project's; a note of a folder without one is left out.
  const owner = (n) => projectNotes.findIndex((p) => p === n || (p.path.includes('/') && n.path.startsWith(`${p.name}/`)));
  const folderNotes = inProjects.filter((n) => !projectNotes.includes(n) && owner(n) >= 0);
  // Only a project with a note counts, so a field's free text never reaches the page.
  const project = (raw) => (typeof raw === 'string' ? projectKeys.get(key(clean(raw))) ?? -1 : -1);
  // Per project note: its status and its last dated line's date.
  const state = projectNotes.map((n) => {
    const status = frontMatter(n.text).status;
    return { status: STATUSES.includes(status) ? status : null, last: null };
  });
  const decisions = [];
  // The task lines of project notes only, so no task of a people note reaches the page.
  const tasks = [];

  const interactions = [];
  const contact = (p, d, s, j) => p >= 0 && isDate(d) && interactions.push({ p, d, s, j });

  // People notes first, so their aliases resolve the names in fields and meetings. In roles mode only the group notes.
  // In roles mode only the label notes at the top of people/.
  const peopleNotes = notes(vault, 'people', roles).filter((n) => !n.path.includes('@') && (!roles || byKey.has(key(n.name))));
  const aliases = [];
  for (const n of peopleNotes) {
    const fm = frontMatter(n.text);
    const org = typeof fm.org === 'string' && fm.org && !fm.org.includes('@') ? fm.org : null;
    const relation = RELATIONS.includes(fm.relation) ? fm.relation : null;
    const p = byKey.get(key(n.name)) ?? addPerson(n.name, { org, relation });
    aliases.push(...(Array.isArray(fm.aliases) ? fm.aliases : [fm.aliases]).filter((a) => typeof a === 'string' && a).map((a) => [a, p]));
  }
  for (const [a, p] of aliases) {
    if (byKey.has(key(a))) continue;
    byKey.set(key(a), p);
    spelled.push([a, p]);
  }
  for (const n of peopleNotes) {
    const p = byKey.get(key(n.name));
    for (const { h2, row } of rows(n.text)) {
      const m = h2 === 'Log' && row.match(/^- (\d{4}-\d{2}-\d{2})\s/);
      if (m) contact(p, m[1], 'log', project(fields(row.replace(SOURCE, '')).project));
    }
  }

  const goals = rows(read(join(vault, 'goals.md')));
  const criteria = [
    ...new Set(
      goals
        .filter(({ h2, h3, row }) => h2 === 'Review criteria' && h3 === 'Criteria' && row.startsWith('- '))
        .map(({ row }) => clean(row.slice(2).split(':')[0]))
        .filter(Boolean),
    ),
  ];
  const criterion = (raw) => (raw ? criteria.findIndex((c) => key(c) === key(clean(raw))) : -1);
  const audience = [
    ...new Set(goals.filter(({ h2, row }) => h2 === 'Audience' && row.startsWith('- ')).map(({ row }) => person(row.slice(2).replace(SOURCE, '')))),
  ].filter((p) => p >= 0);

  const wins = [];
  const commitments = [];
  const meetings = [];
  // Daily notes at the top of daily/ only.
  for (const [dir, list] of [['projects', [...projectNotes, ...folderNotes]], ['daily', notes(vault, 'daily', true)]]) {
    for (const n of list) {
      const noteDate = dir === 'daily' && isDate(n.name) ? n.name : null;
      const noteProject = dir === 'projects' ? owner(n) : project(frontMatter(n.text).project);
      let open = [];
      for (const { level, h2, h3, row } of rows(n.text)) {
        // The review and the weekly status are views that may repeat a line of a note; the note counts it once.
        if (dir === 'daily' && (h2 === 'Review' || h2 === 'Weekly status')) continue;
        if (dir === 'daily' && h2 === 'Meetings' && h3) {
          if (level === 3) meetings.push({ date: noteDate, text: [] });
          meetings.at(-1).text.push(row.replace(SOURCE, ''));
        }
        const moved = row.match(/^\s+- moved to (\d{4}-\d{2}-\d{2})\b/);
        if (moved && isDate(moved[1])) for (const c of open) c.due = moved[1];
        const item = row.match(/^- (?:\[(.)\] )?(.*)$/);
        if (!item) {
          if (level) open = [];
          continue;
        }
        open = [];
        const own = row.replace(SOURCE, '');
        const f = fields(own);
        const j = f.project ? project(f.project) : noteProject;
        const lead = row.match(/^- (\d{4}-\d{2}-\d{2})\s/)?.[1];
        const date = [lead, row.match(SOURCE_DATE)?.[1], noteDate].find(isDate) ?? null;
        if (dir === 'projects') {
          const s = state[noteProject];
          if (date && date <= today && (!s.last || date > s.last)) s.last = date;
          // A decision is dated by its source, as the weekly status dates it; a leading date may name a later event.
          const decided = [row.match(SOURCE_DATE)?.[1], lead].find(isDate);
          // Its text drops the fields, a [[link]]'s display text, and the leading date when that date is the decision's.
          if (h2 === 'Decisions') {
            const text = own.slice(2);
            const t = plain(lead && lead === decided ? text.slice(lead.length) : text);
            decisions.push({ d: decided ?? null, j: noteProject, t, s: DECISION_STATUSES.includes(f.status?.toLowerCase()) ? f.status.toLowerCase() : null });
          }
          if (h2 === 'Tasks' && TASK_STATES[item[1]]) {
            const m = own.match(DUE);
            const t = { j: noteProject, text: plain(own.replace(/^- \[.\] /, '').replace(DUE, ' ')), state: TASK_STATES[item[1]], due: [m?.[1], m?.[2]].find(isDate) ?? null, note: `projects/${(roles ? projectNotes[noteProject] : n).path}` };
            tasks.push(t);
            if (t.state !== 'done') open.push(t);
          }
        }
        for (const dir of ['owe', 'wait']) {
          if (!f[dir]) continue;
          for (const p of persons(f[dir])) {
            contact(p, date, dir, j);
            if (item[1] === undefined) continue;
            const m = own.match(DUE);
            const c = { p, dir, open: ['open', 'doing'].includes(TASK_STATES[item[1]]), due: [m?.[1], m?.[2]].find(isDate) ?? null };
            commitments.push(c);
            if (c.open) open.push(c);
          }
        }
        const seen = f.seen ? persons(f.seen) : [];
        for (const p of seen) contact(p, date, 'seen', j);
        if (h2 === 'Wins' && isDate(lead)) {
          wins.push({ d: lead, k: KINDS.indexOf(f.kind?.toLowerCase()), e: Boolean(f.effect), c: criterion(f.criterion), seen, j });
        }
      }
    }
  }

  // A meeting names a person by name or alias as a whole word, as written, so an alias such as "May" misses "we may".
  // A label is a common word, so in roles mode it matches in any case, as "Management" starting a sentence.
  // An alias stays out of the page.
  const names = spelled.map(([k, p]) => [new RegExp(`(?<![\\p{L}\\p{N}_])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, roles ? 'iu' : 'u'), p]);
  for (const m of meetings) {
    const text = m.text.join('\n').normalize('NFC');
    const j = project(fields(text).project);
    for (const p of new Set(names.filter(([re]) => re.test(text)).map(([, p]) => p))) contact(p, m.date, 'meeting', j);
  }

  return {
    today,
    roles,
    people: people.map(({ name, org = null, relation = null }) => ({ name, org, relation })),
    projects: projects.map((name, j) => {
      const { status, last } = state[j];
      const own = tasks.filter((t) => t.j === j);
      const open = own.filter((t) => t.state !== 'done');
      // In roles mode a note's name could be a person's.
      const listed = roles ? [] : folderNotes.filter((n) => owner(n) === j).map((n) => n.path.slice(name.length + 1, -3));
      return { name, status, open: open.length, overdue: open.filter((t) => t.due && t.due < today).length, done: own.length - open.length, last, notes: listed };
    }),
    // Newest first and undated last. A note appends new lines, so one date and the undated keep the notes' order reversed.
    decisions: decisions.reverse().sort((a, b) => (b.d ?? '').localeCompare(a.d ?? '')),
    criteria,
    kinds: KINDS,
    audience,
    interactions,
    wins,
    commitments,
    tasks: tasks.map((t) => ({ ...t, overdue: t.state !== 'done' && Boolean(t.due) && t.due < today })),
  };
}

const CSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1f2328;--muted:#59636e;--grid:#d1d9e0;--tile:#f6f8fa;--c1:#2563eb;--c2:#d97706;--c3:#059669;--c4:#db2777;--c5:#7c3aed;--c6:#6b7280;--ok:#059669;--warn:#d97706;--bad:#dc2626;--heat:37,99,235}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--fg:#e6edf3;--muted:#9198a1;--grid:#3d444d;--tile:#161b22;--c1:#60a5fa;--c2:#fbbf24;--c3:#34d399;--c4:#f472b6;--c5:#a78bfa;--c6:#9ca3af;--ok:#34d399;--warn:#fbbf24;--bad:#f87171;--heat:96,165,250}}
body{margin:0 auto;max-width:72rem;padding:1rem;background:var(--bg);color:var(--fg);font:15px/1.4 system-ui,sans-serif}
header{display:flex;flex-wrap:wrap;gap:1rem;align-items:center;justify-content:space-between}
h1{font-size:1.4rem;margin:0}h2{font-size:1.1rem;margin:2rem 0 .5rem}
[role=tablist] button{font:inherit;padding:.4rem .8rem;border:1px solid var(--grid);background:var(--bg);color:var(--fg);cursor:pointer}
[role=tablist] button[aria-selected=true]{background:var(--tile);font-weight:600}
select{font:inherit}.muted{color:var(--muted)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(10rem,1fr));gap:.75rem;margin:1rem 0}
.tile{background:var(--tile);border:1px solid var(--grid);border-radius:.4rem;padding:.75rem}.tile b{display:block;font-size:1.6rem}
.chart{position:relative}.graph{height:420px;border:1px solid var(--grid)}
table{border-collapse:collapse;margin:.5rem 0;font-size:.9rem}caption{text-align:left;color:var(--muted)}
th,td{border-bottom:1px solid var(--grid);padding:.2rem .6rem;text-align:left}td.n{text-align:right}
.__________cytoscape_container{position:relative}`;

// A row of tasks.csv: date, open tasks, done tasks.
const TREND_ROW = /^(\d{4}-\d{2}-\d{2}),(\d+),(\d+)$/;

// The open and done tasks per week, Monday first, from the last row of each week up to today. A row in another form is
// left out, so a hand edit cannot stop the page.
function trend(csv, today) {
  const weeks = new Map();
  for (const line of csv.split(/\r?\n/)) {
    const m = line.match(TREND_ROW);
    if (!m || !isDate(m[1]) || m[1] > today) continue;
    const day = new Date(`${m[1]}T00:00:00Z`);
    day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
    const w = day.toISOString().slice(0, 10);
    if (!weeks.has(w) || m[1] >= weeks.get(w).d) weeks.set(w, { d: m[1], open: Number(m[2]), done: Number(m[3]) });
  }
  return [...weeks].sort(([a], [b]) => a.localeCompare(b)).map(([w, { open, done }]) => ({ w, open, done }));
}

const hash = (text) => `'sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}'`;

function page(data) {
  const scripts = SCRIPTS.map((f) => readFileSync(join(root, f), 'utf8'));
  // The data script is not run, so the policy needs no hash for it; < is escaped so no text can end it.
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const csp = `default-src 'none'; script-src ${scripts.map(hash).join(' ')}; style-src ${hash(CSS)}; base-uri 'none'; form-action 'none'`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Second brain dashboard</title>
<style id="__________cytoscape_stylesheet">${CSS}</style>
</head>
<body>
<noscript>The dashboard needs JavaScript.</noscript>
<script type="application/json" id="data">${json}</script>
${scripts.map((s) => `<script>${s}</script>`).join('\n')}
</body>
</html>
`;
}

function main(args) {
  const json = args[0] === '--json';
  if (args.length > Number(json)) throw new Error('usage: dashboard.mjs [--json]');
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}; set up the vault first`);
  if (config.dashboard === 'off') return `dashboard off in ${configPath()}: nothing written`;
  // The native real paths, in the case stored on disk, so ~/Brain on a case-insensitive volume is still the vault ~/brain.
  const home = realpathSync.native(homeDir());
  const up = relative(realpathSync.native(config.vault), home);
  if (up.split(sep)[0] !== '..' && !isAbsolute(up)) throw new Error(`the config folder ${home} lies in the vault; the dashboard is written outside the vault only`);
  const today = localDate();
  const data = collect(config.vault, today, config.people === 'roles');
  // Done tasks carry no date, so the trend comes from the counts each run appends; --json shows today's row unwritten.
  const history = join(home, 'tasks.csv');
  const csv = read(history);
  const count = (k) => data.projects.reduce((n, p) => n + p[k], 0);
  const row = `${csv && !csv.endsWith('\n') ? '\n' : ''}${today},${count('open')},${count('done')}\n`;
  data.trend = trend(csv + row, today);
  if (json) return JSON.stringify(data);
  const html = page(data);
  const out = join(home, 'dashboard.html');
  // A new file of mode 0600 and a rename, so the page is never readable by others, nor half-written.
  const tmp = `${out}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, html, { flag: 'wx', mode: 0o600 });
    renameSync(tmp, out);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  appendFileSync(history, row, { mode: 0o600 });
  return out;
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
