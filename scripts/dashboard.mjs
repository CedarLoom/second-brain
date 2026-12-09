#!/usr/bin/env node
// The dashboard: one static page of people, projects, wins and criteria, written outside the vault.
//   node scripts/dashboard.mjs   read the vault, write $SECOND_BRAIN_HOME/dashboard.html with mode 0600, print its path
// The page holds names, dates, counts and the fixed values of fields: no log text, no win text, no aliases and no mail
// addresses. It inlines the libraries of vendor/ and scripts/dashboard-page.js, allows only them by hash and loads nothing.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DUE, isDate } from './daily.mjs';
import { configPath, homeDir, loadConfig, localDate } from './vault.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const SCRIPTS = ['vendor/chart.js/chart.umd.min.js', 'vendor/chartjs-chart-matrix/chartjs-chart-matrix.min.js', 'vendor/cytoscape/cytoscape.min.js', 'scripts/dashboard-page.js'];
const KINDS = ['delivery', 'collaboration', 'docs', 'company', 'learned'];
const RELATIONS = ['manager', 'report', 'peer', 'stakeholder', 'external'];
const FIELD = /\[(\w+)::\s*((?:\[\[[^\]]*\]\]|[^\]])*)\]/g;
const SOURCE_DATE = /\(source:[^)]*?(\d{4}-\d{2}-\d{2})/;

// The .md notes of a vault folder; a missing folder has none. The dashboard creates nothing in the vault.
function notes(vault, dir) {
  let entries;
  try {
    entries = readdirSync(join(vault, dir), { withFileTypes: true });
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
  return entries
    .filter((e) => e.isFile() && e.name.endsWith('.md') && !e.name.startsWith('.'))
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .map((e) => ({ name: e.name.slice(0, -3).normalize('NFC'), text: readFileSync(join(vault, dir, e.name), 'utf8') }));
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

// The front matter keys: a value, or a list written as [a, b] or as "- a" rows.
function frontMatter(text) {
  const out = {};
  let last = null;
  for (const row of text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)?.[1].split(/\r?\n/) ?? []) {
    const kv = row.match(/^([\w-]+):\s*(.*?)\s*$/);
    if (kv) {
      last = kv[1];
      const v = kv[2];
      out[last] = v.startsWith('[') && v.endsWith(']') && !v.startsWith('[[') ? v.slice(1, -1).split(',').map(clean).filter(Boolean) : v ? clean(v) : [];
    } else if (last && Array.isArray(out[last]) && /^\s+-\s+\S/.test(row)) out[last].push(clean(row.replace(/^\s+-\s+/, '')));
  }
  return out;
}

// The rows of a note body with their ## and ### headings; fenced code is left out.
function rows(text) {
  const out = [];
  let h2 = null;
  let h3 = null;
  let fence = false;
  for (const row of text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').split(/\r?\n/)) {
    // shortcut: a fence toggles on any ``` or ~~~ row; a fence inside a list item or of another length may be misread.
    if (/^\s*(```|~~~)/.test(row)) fence = !fence;
    if (fence || /^\s*(```|~~~)/.test(row)) continue;
    const h = row.match(/^(#{1,3})\s+(.*?)\s*$/);
    if (h) {
      if (h[1].length < 3) [h2, h3] = [h[1] === '##' ? h[2] : null, null];
      else h3 = h[2];
      continue;
    }
    out.push({ h2, h3, row });
  }
  return out;
}

function fields(row) {
  const f = {};
  for (const [, k, v] of row.matchAll(FIELD)) f[k.toLowerCase()] ??= v.trim();
  return f;
}

// Reads the vault into the page data: indexes into people, projects and criteria, dates, sources and counts.
function collect(vault, today) {
  const people = [];
  const byKey = new Map();
  const addPerson = (name, extra = {}) => {
    byKey.set(key(name), people.length);
    people.push({ name, ...extra });
    return people.length - 1;
  };
  // A known person by name or alias; a new name becomes a person when create is set. A mail address is never a name.
  const person = (raw, create = true) => {
    const n = clean(raw);
    if (!n) return -1;
    if (byKey.has(key(n))) return byKey.get(key(n));
    return create && !n.includes('@') ? addPerson(n) : -1;
  };
  const persons = (raw) => [...new Set(String(raw).split(',').map((v) => person(v)).filter((p) => p >= 0))];

  const projectNotes = notes(vault, 'projects');
  const projects = projectNotes.map((n) => n.name);
  const projectKeys = new Map(projects.map((p, i) => [key(p), i]));
  // Only a project with a note counts, so a field's free text never reaches the page.
  const project = (raw) => (typeof raw === 'string' ? projectKeys.get(key(clean(raw))) ?? -1 : -1);

  const interactions = [];
  const contact = (p, d, s, j) => p >= 0 && isDate(d) && interactions.push({ p, d, s, j });

  // People notes first, so their aliases resolve the names in fields and meetings.
  const peopleNotes = notes(vault, 'people').filter((n) => !n.name.includes('@'));
  const aliases = [];
  for (const n of peopleNotes) {
    const fm = frontMatter(n.text);
    const org = typeof fm.org === 'string' && fm.org && !fm.org.includes('@') ? fm.org : null;
    const relation = RELATIONS.includes(fm.relation) ? fm.relation : null;
    const p = byKey.get(key(n.name)) ?? addPerson(n.name, { org, relation });
    aliases.push(...(Array.isArray(fm.aliases) ? fm.aliases : [fm.aliases]).filter((a) => typeof a === 'string' && a).map((a) => [a, p]));
  }
  for (const [a, p] of aliases) if (!byKey.has(key(a))) byKey.set(key(a), p);
  for (const n of peopleNotes) {
    const p = byKey.get(key(n.name));
    for (const { h2, row } of rows(n.text)) {
      const m = h2 === 'Log' && row.match(/^- (\d{4}-\d{2}-\d{2})\s/);
      if (m) contact(p, m[1], 'log', project(fields(row).project));
    }
  }

  const goals = rows(read(join(vault, 'goals.md')));
  const criteria = [
    ...new Set(
      goals
        .filter(({ h2, h3, row }) => h2 === 'Review criteria' && h3 === 'Criteria' && row.startsWith('- '))
        .map(({ row }) => clean(row.slice(2).split(':')[0].replace(/\s*\(.*$/, '')))
        .filter(Boolean),
    ),
  ];
  const criterion = (raw) => (raw ? criteria.findIndex((c) => key(c) === key(clean(raw))) : -1);
  const audience = [
    ...new Set(goals.filter(({ h2, row }) => h2 === 'Audience' && row.startsWith('- ')).map(({ row }) => person(row.slice(2).replace(/\s*\(.*$/, '')))),
  ].filter((p) => p >= 0);

  const wins = [];
  const commitments = [];
  const meetings = [];
  for (const [dir, list] of [['projects', projectNotes], ['daily', notes(vault, 'daily')]]) {
    for (const n of list) {
      const noteDate = dir === 'daily' && isDate(n.name) ? n.name : null;
      const noteProject = dir === 'projects' ? projects.indexOf(n.name) : project(frontMatter(n.text).project);
      let open = null;
      for (const { h2, h3, row } of rows(n.text)) {
        // The review and the weekly status are views that may repeat a line of a note; the note counts it once.
        if (dir === 'daily' && (h2 === 'Review' || h2 === 'Weekly status')) continue;
        if (dir === 'daily' && h2 === 'Meetings' && h3) {
          const last = meetings.at(-1);
          if (last?.note === n && last.title === h3) last.text.push(row);
          else meetings.push({ note: n, title: h3, date: noteDate, text: [h3, row] });
        }
        const moved = row.match(/^\s+- moved to (\d{4}-\d{2}-\d{2})\b/);
        if (moved && open && isDate(moved[1])) open.due = moved[1];
        const item = row.match(/^- (?:\[(.)\] )?(.*)$/);
        if (!item) continue;
        open = null;
        const f = fields(row);
        const j = f.project ? project(f.project) : noteProject;
        const lead = row.match(/^- (\d{4}-\d{2}-\d{2})\s/)?.[1];
        const date = [lead, row.match(SOURCE_DATE)?.[1], noteDate].find(isDate) ?? null;
        for (const dir of ['owe', 'wait']) {
          if (!f[dir]) continue;
          for (const p of persons(f[dir])) {
            contact(p, date, dir, j);
            if (item[1] === undefined) continue;
            const m = row.match(DUE);
            const c = { p, dir, open: item[1] === ' ', due: [m?.[1], m?.[2]].find(isDate) ?? null };
            commitments.push(c);
            if (c.open) open = c;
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

  // A meeting names a person by name or alias as a whole word; an alias stays out of the page.
  const names = [...byKey.entries()].map(([k, p]) => [new RegExp(`(?<![\\p{L}\\p{N}_])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu'), p]);
  for (const m of meetings) {
    const text = m.text.join('\n');
    const j = project(fields(text).project);
    for (const p of new Set(names.filter(([re]) => re.test(text)).map(([, p]) => p))) contact(p, m.date, 'meeting', j);
  }

  return {
    today,
    people: people.map(({ name, org = null, relation = null }) => ({ name, org, relation })),
    projects,
    criteria,
    kinds: KINDS,
    audience,
    interactions,
    wins,
    commitments,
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
  if (args.length) throw new Error('usage: dashboard.mjs');
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}; set up the vault first`);
  const home = realpathSync(homeDir());
  const up = relative(realpathSync(config.vault), home);
  if (!up.startsWith('..') && !isAbsolute(up)) throw new Error(`the config folder ${home} lies in the vault; the dashboard is written outside the vault only`);
  const html = page(collect(config.vault, localDate()));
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
