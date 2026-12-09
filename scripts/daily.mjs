#!/usr/bin/env node
// The daily run. The agent reads inbox/ and its folders and writes a plan; this script applies it and writes the review.
//   node scripts/daily.mjs apply <plan.json>   add the plan's lines to the notes, each ending with its source, move each planned
//                                              file to archive/<date>/, a file of inbox/<folder>/ to archive/<date>/<folder>/,
//                                              write the weekly status, then append the review to daily/<date>.md
//   node scripts/daily.mjs weekly <plan.json>  write only the weekly status of a plan that holds only "weekly"
// The plan is a JSON object; every key but files[].file and files[].source is optional:
//   { "files": [{ "file": "<path in inbox/, such as web-shop/a.txt>", "source": "<source in the core's form>",
//                 "add": [{ "note": "projects/<name>.md", "heading": "Tasks", "lines": ["- [ ] ..."] }],
//                 "meetings": [{ "date": "YYYY-MM-DD", "time": "HH:MM", "title": "...", "lines": ["- ..."] }],
//                 "fixes": [{ "slug": "<slug>", "error": "<exact error text>", "lines": ["- ..."] }] }],
//     "review": { "<active pack id>": ["- ... (source: ...)"] },
//     "weekly": ["- ... (source: ...)"], "visibility": ["- ... (source: <win>; <person>)"],
//     "conflicts": [{ "note": "<path in the vault>", "rule": "<rule>" }] }
import { closeSync, constants, copyFileSync, fstatSync, fsyncSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { constants as osConstants } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, inboxFiles } from './rules.mjs';
import { configuredVault, isGeneral, loadConfig, localDate, moveInto, packs, projectNote } from './vault.mjs';

// A real calendar date YYYY-MM-DD: 2026-02-30 is refused.
export const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
// A due date in the Dataview format the plan writes, or in the Obsidian Tasks emoji format (the calendar emoji).
export const DUE = /\s*(?:\[due::\s*(\d{4}-\d{2}-\d{2})\]|\u{1F4C5}️?\s*(\d{4}-\d{2}-\d{2}))/u;
// The files the daily run reads in inbox/ and its folders; session pointers are .json files.
const INGEST = /\.(eml|msg|txt|md|json)$/i;
// The headings of templates/core.md the plan may add lines under, by note folder. Meetings go through meetings, the review is the script's.
const HEADINGS = {
  projects: ['Log', 'Tasks', 'Decisions', 'Wins', 'Commitments'],
  people: ['Working with', 'Log'],
  daily: ['Wins', 'Commitments'],
};
// The five-minute limit of the weekly status in templates/core.md, for the whole section.
const WEEKLY_MAX = 20;
const ANY = /\(source: \S.*\)$/;

function oneLine(value, what) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw new Error(`${what} must be one non-empty line`);
  return value.trim();
}

// A list line for a note: an open task line under Tasks and Commitments, else a line that may not turn into a task.
// The source is the script's to add, and a due or completion date must be a real date, so the review reads it.
function line(value, what, task = false) {
  const text = oneLine(value, what);
  if (!text.startsWith('- ')) throw new Error(`${what} must start with "- "`);
  if (task && !/^- \[ \] \S/.test(text)) throw new Error(`${what} must be an open task "- [ ] ..."`);
  if (!task && /^- \[.\]/.test(text)) throw new Error(`${what} may not start with a checkbox`);
  if (/\(source:/i.test(text)) throw new Error(`${what} holds a source: the script adds it`);
  for (const [, key, date] of text.matchAll(/\[(due|completion)::\s*([^\]]*)\]/g)) {
    if (!isDate(date.trim())) throw new Error(`${what} has ${key}:: ${date}: it must be a date YYYY-MM-DD`);
  }
  return text;
}

function list(value, what) {
  const items = value ?? [];
  if (!Array.isArray(items)) throw new Error(`${what} must be an array`);
  return items;
}

// A line of a view the script writes as given: the review, the weekly status and the visibility chances. It names its own
// source and carries no field, so Dataview and Tasks do not count its fact a second time.
function viewLine(value, what) {
  const text = oneLine(value, what);
  if (!/^- (?!\[.\]).*\(source: .+\)$/.test(text)) throw new Error(`${what} must be "- ... (source: ...)" without a checkbox`);
  return text;
}

const lines = (value, what, task) => {
  const items = list(value, what);
  if (!items.length) throw new Error(`${what} must hold at least one line`);
  return items.map((l, k) => line(l, `${what}[${k}]`, task));
};

// The heading level of each row: 0 for other rows, null for fenced code and its fences.
// A fence closes on the same marker, at least as long, with nothing after it but whitespace.
// A backtick line whose rest holds a backtick is inline code, not a fence (CommonMark 0.31.2, 4.5).
export function levels(rows) {
  let fence = null;
  return rows.map((r) => {
    const f = r.match(/^\s*(`{3,}|~{3,})(.*)/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      return null;
    }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) {
      fence = f[1];
      return null;
    }
    return r.match(/^(#{1,6})\s+\S/)?.[1].length ?? 0;
  });
}

// Checks the whole plan before anything is written, so a bad plan changes nothing.
// Each file entry becomes its writes: { note, fresh (the text of a new note), path (headings) and lines, or fix (the whole note) }.
function checkPlan(vault, plan, active) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('the plan must be a JSON object');
  const crm = active.some((p) => p.id === 'crm');
  // The files the rules screen covers, so the daily run takes no file it passed over, such as a symlink or one in skipped/.
  const inbox = inboxFiles(vault);
  const seen = new Set();
  const slugs = new Set();
  const files = list(plan.files, 'files').map((entry, i) => {
    const at = `files[${i}]`;
    if (!entry || typeof entry !== 'object') throw new Error(`${at} must be an object`);
    const named = oneLine(entry.file, `${at}.file`);
    // The listed name, exactly or else in any Unicode normalization: macOS ignores it in names, and an agent may write either form.
    const file = inbox.find((f) => f === named) ?? inbox.find((f) => f.normalize('NFC') === named.normalize('NFC'));
    if (!file || !INGEST.test(file) || seen.has(file)) {
      throw new Error(`${at}.file is not a .eml, .msg, .txt, .md or .json file in inbox/ or one of its folders, or named twice: ${named}`);
    }
    seen.add(file);
    // A file in a project folder belongs to that project: its project lines go to that note alone, as the note is stored, or
    // else as the folder is, so Linux, which keeps both Unicode normalizations apart, gets no second note.
    const folder = file.includes('/') ? file.slice(0, file.indexOf('/')) : null;
    const project = folder && !isGeneral(folder) ? `projects/${projectNote(vault, folder) ?? `${folder}.md`}` : null;
    const source = oneLine(entry.source, `${at}.source`);
    if (/[()]/.test(source)) throw new Error(`${at}.source may not hold parentheses: it ends each line as (source: ...)`);
    const sourced = (ls) => ls.map((l) => `${l} (source: ${source})`);
    const adds = list(entry.add, `${at}.add`).map((a, j) => {
      const w = `${at}.add[${j}]`;
      const note = oneLine(a?.note, `${w}.note`);
      const m = note.match(/^(projects|people|daily)\/([^/\\]+)\.md$/);
      if (!m || m[2].startsWith('.')) throw new Error(`${w}.note must be projects/<name>.md, people/<name>.md or daily/<date>.md: ${note}`);
      if (m[1] === 'daily' && !isDate(m[2])) throw new Error(`${w}.note must name a date YYYY-MM-DD: ${note}`);
      if (m[1] === 'people' && !crm) throw new Error(`${w}.note: people/ notes are written only while the crm pack is on`);
      if (m[1] === 'projects' && project && note.normalize('NFC') !== project.normalize('NFC')) throw new Error(`${w}.note: a file in inbox/${folder}/ files into ${project}: ${note}`);
      const heading = oneLine(a.heading, `${w}.heading`);
      if (!HEADINGS[m[1]].includes(heading)) throw new Error(`${w}.heading must be one of ${HEADINGS[m[1]].join(', ')} in ${m[1]}/: ${heading}`);
      const task = heading === 'Tasks' || heading === 'Commitments';
      return { note: m[1] === 'projects' && project ? project : note, fresh: `# ${m[2]}\n`, path: [`## ${heading}`], lines: sourced(lines(a.lines, `${w}.lines`, task)) };
    });
    const meetings = list(entry.meetings, `${at}.meetings`).map((mt, j) => {
      const w = `${at}.meetings[${j}]`;
      if (!isDate(mt?.date)) throw new Error(`${w}.date must be a date YYYY-MM-DD`);
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(mt.time ?? '')) throw new Error(`${w}.time must be HH:MM`);
      const title = oneLine(mt.title, `${w}.title`);
      return { note: `daily/${mt.date}.md`, fresh: `# ${mt.date}\n`, path: ['## Meetings', `### ${mt.time} ${title}`], lines: sourced(lines(mt.lines, `${w}.lines`)) };
    });
    const fixes = list(entry.fixes, `${at}.fixes`).map((fx, j) => {
      const w = `${at}.fixes[${j}]`;
      if (typeof fx?.slug !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(fx.slug) || slugs.has(fx.slug)) {
        throw new Error(`${w}.slug must be lowercase letters, digits and hyphens, and named once: ${fx?.slug}`);
      }
      slugs.add(fx.slug);
      const note = `research/fix-${fx.slug}.md`;
      const fresh = `# ${oneLine(fx.error, `${w}.error`)}\n\n${sourced(lines(fx.lines, `${w}.lines`)).join('\n')}\n`;
      // A fix note is written once: one that starts with this text is left as it is (a rerun), one with other text is refused.
      const before = readNote(join(vault, note), note);
      if (before !== null && !before.startsWith(fresh)) throw new Error(`${w}: ${note} exists with other text; pick another slug`);
      return { note, fresh, fix: true };
    });
    return { file, path: join(vault, 'inbox', file), folder, writes: [...adds, ...meetings, ...fixes] };
  });
  const ids = active.map((p) => p.id);
  const review = plan.review ?? {};
  if (typeof review !== 'object' || Array.isArray(review)) throw new Error('review must be an object');
  const packLines = {};
  for (const [id, ls] of Object.entries(review)) {
    if (!ids.includes(id)) throw new Error(`review.${id} is not an active pack`);
    packLines[id] = list(ls, `review.${id}`).map((l, k) => viewLine(l, `review.${id}[${k}]`));
  }
  // A view line starts with its text, names a source and holds no Dataview field, in brackets or parentheses.
  const view = (key, source) => list(plan[key], key).map((l, k) => {
    const text = viewLine(l, `${key}[${k}]`);
    if (/^- \s/.test(text) || !source.test(text)) throw new Error(`${key}[${k}] must be "- <text> ${source === ANY ? '(source: <note>)"' : `(source: <win note>; goals.md)"${crm ? ', or people/<name>.md for goals.md' : ''}`}`);
    if (/[[(][^\]()[]*::/.test(text)) throw new Error(`${key}[${k}] may not hold a [field::]: the note it comes from holds it`);
    return text;
  });
  // Absent or null: no weekly status; empty: a status that says none.
  const weekly = plan.weekly == null ? null : view('weekly', ANY);
  if (weekly?.length > WEEKLY_MAX) throw new Error(`weekly holds ${weekly.length} lines: at most ${WEEKLY_MAX}, so it reads in five minutes`);
  // The person's source is goals.md, or a people/ note only while the crm pack is on.
  const visibility = view('visibility', crm ? /\(source: \S.*; (goals\.md|people\/[^/\\]+\.md)\)$/ : /\(source: \S.*; goals\.md\)$/);
  const conflicts = list(plan.conflicts, 'conflicts').map((c, k) => {
    const note = oneLine(c?.note, `conflicts[${k}].note`);
    // Written as the link [note](<../note>), so it may not hold the characters that end either part.
    if (/[\\<>[\]]/.test(note) || !note.endsWith('.md') || note.split('/').some((seg) => !seg || seg === '.' || seg === '..')) {
      throw new Error(`conflicts[${k}].note must be a .md path inside the vault: ${note}`);
    }
    return [note, oneLine(c.rule, `conflicts[${k}].rule`)];
  });
  return { files, review: packLines, weekly, visibility, conflicts };
}

// Adds the lines at the end of the own text of the section the heading path names, such as ['## Meetings', '### 09:30 Sync'],
// adding each missing heading at the end of its parent. A line already in that section, ticked or not, is not added again;
// a row only has to start with it, as Obsidian Tasks appends the completion date when a task is ticked.
function addLines(text, path, add) {
  const rows = (text.endsWith('\n') ? text : `${text}\n`).split('\n');
  rows.pop();
  const level = levels(rows);
  // Inserts the block at the row, with a blank row before a heading that follows it.
  const put = (at, block) => rows.splice(at, 0, ...block, ...(at < rows.length && rows[at].trim() ? [''] : []));
  const back = (end, from) => {
    while (end > from && !rows[end - 1].trim()) end--;
    return end;
  };
  let from = 0;
  let to = rows.length;
  for (const [i, heading] of path.entries()) {
    const depth = heading.indexOf(' ');
    const start = rows.findIndex((r, k) => k >= from && k < to && level[k] === depth && r.trim() === heading);
    if (start < 0) {
      put(back(to, from), [...path.slice(i).flatMap((h) => ['', h]), '', ...add]);
      return `${rows.join('\n')}\n`;
    }
    const end = level.findIndex((l, k) => k > start && l > 0 && l <= depth);
    from = start + 1;
    to = end < 0 ? rows.length : end;
  }
  const fresh = add.filter((l) => !rows.some((r, k) => k >= from && k < to && level[k] === 0 && r.replace(/^- \[.\] /, '- [ ] ').startsWith(l)));
  if (!fresh.length) return text;
  const sub = level.findIndex((l, k) => k >= from && l > 0);
  const end = back(sub < 0 || sub > to ? to : sub, from);
  put(end, end === from ? ['', ...fresh] : fresh);
  return `${rows.join('\n')}\n`;
}

// The note's text, or null when it does not exist. A symlink or a hard-linked note is refused: the replacement below
// would cut it off from its other name.
function readNote(note, name) {
  const refused = new Error(`${name} is not a plain file (a symlink or hard link?); refusing to write it`);
  let fd;
  try {
    // One descriptor for the check and the read; O_NONBLOCK so a FIFO does not hang the open.
    fd = openSync(note, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e.code === 'ELOOP' ? refused : e;
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.nlink > 1) throw refused;
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

// Writes the whole text to the file opened with the flags and flushes it to disk.
function writeAll(path, flags, text) {
  const fd = openSync(path, flags);
  try {
    writeFileSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Changes the note at the vault path: a new note starts as fresh. Returns whether it wrote. An existing note is replaced in
// one step, and only while it still holds the text the new one was built from; a note edited meanwhile stays as it is.
function update(vault, name, fresh, change, file) {
  const note = join(vault, name);
  const before = readNote(note, name);
  const text = change(before ?? fresh);
  if (text === before) return false;
  const changed = new Error(`${name} changed during the run${file ? `; ${file} stayed in inbox/` : ''}`);
  if (before === null) {
    // shortcut: a stop while this new note is written leaves it short, and the rerun adds the cut-off lines again; a new note is a few rows.
    try {
      writeAll(note, 'wx', text);
    } catch (e) {
      throw e.code === 'EEXIST' ? changed : e;
    }
    return true;
  }
  // The copy carries the note's mode.
  // shortcut: the replaced note loses its creation time and extended attributes (macOS Finder tags), which Node cannot copy; write in place with a backup if notes carry them.
  const tmp = join(dirname(note), `.${basename(note)}.${process.pid}.tmp`);
  try {
    copyFileSync(note, tmp, constants.COPYFILE_EXCL);
    writeAll(tmp, constants.O_WRONLY | constants.O_TRUNC, text);
    // shortcut: an editor save in the moment between this check and the rename is lost; no lock exists that editors honor.
    if (readNote(note, name) !== before) throw changed;
    renameSync(tmp, note);
  } finally {
    rmSync(tmp, { force: true });
  }
  return true;
}

// Each file's lines are written before it moves, and printed once written and once moved: a run that stops halfway leaves
// the rest in inbox/, never a file without its lines, and names a file whose lines are written but which did not move.
function apply(vault, files, date) {
  for (const { file, path, folder, writes } of files) {
    // A folder whose archive name an earlier run gave to a file, such as archive/<date>/x.md, archives to x.md-1/ and so on.
    let dir = join(vault, 'archive', date, folder ?? '');
    for (let n = 1; folder && lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === false; n++) dir = join(vault, 'archive', date, `${folder}-${n}`);
    for (const note of new Set(writes.map((w) => w.note))) {
      const mine = writes.filter((w) => w.note === note);
      const change = (text) => mine.reduce((t, w) => {
        if (!w.fix) return addLines(t, w.path, w.lines);
        if (!t.startsWith(w.fresh)) throw new Error(`${note} exists with other text; ${file} stayed in inbox/`);
        return t;
      }, text);
      if (update(vault, note, mine[0].fresh, change, file)) console.log(`added ${file} to ${note}`);
    }
    console.log(`archived ${file} to ${relative(vault, moveInto(path, dir))}`);
  }
}

const SKIP_OPEN = new Set(['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'ENXIO', 'EOPNOTSUPP', 'ENOTSUP', 'ENODEV', 'ENOTDIR']);

// The open lines under `## Tasks` of the project notes due by the date, each with its note as the source.
function dueTasks(vault, date) {
  const due = [];
  for (const name of readdirSync(join(vault, 'projects')).filter((n) => n.endsWith('.md')).sort()) {
    const path = join(vault, 'projects', name);
    let fd;
    try {
      fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
    } catch (e) {
      // On macOS, libuv leaves Darwin EOPNOTSUPP (102, e.g. a socket) unmapped as "Unknown system error -102".
      if (SKIP_OPEN.has(e.code) || (osConstants.errno.EOPNOTSUPP && e.errno === -osConstants.errno.EOPNOTSUPP)) {
        console.error(`second-brain: skipped projects/${name}: ${e.code ?? e.message}`);
        continue;
      }
      throw e;
    }
    let rows;
    try {
      if (!fstatSync(fd).isFile()) continue;
      rows = readFileSync(fd, 'utf8').split(/\r?\n/);
    } finally {
      closeSync(fd);
    }
    const link = `[${name.slice(0, -3)}](<../projects/${name}>)`;
    let section = null;
    const level = levels(rows);
    for (const [k, row] of rows.entries()) {
      if (level[k] === null) continue;
      if (level[k]) {
        if (level[k] <= 2) section = row.replace(/^#+\s+/, '').trim();
        continue;
      }
      const task = section === 'Tasks' && row.match(/^\s*[-*+] \[ \] (.*)/);
      // The due date of the line itself, not one that its source names.
      const own = task && task[1].replace(/\s*\(source: [^()]*\)\s*$/, '');
      const when = own && own.match(DUE);
      const day = when && (when[1] ?? when[2]);
      if (!day || day > date) continue;
      const text = own.replace(DUE, '').trim();
      due.push([day, `- ${day < date ? 'Overdue' : 'Due'} ${day}: ${text} (source: ${link})`]);
    }
  }
  return due.sort(([a], [b]) => a.localeCompare(b)).map(([, l]) => l);
}

// The review: open tasks due by the date, one block per active pack in the config's order, and the possible rule conflicts
// that the audit finds or the plan names.
function review(vault, date, active, plan) {
  const found = audit(vault).map((l) => l.split('\t'));
  const conflicts = [...new Map([...found, ...plan.conflicts].map(([note, rule]) => [`${note}\t${rule}`, `- [${note}](<../${note}>): ${rule} (source: rules.md)`])).values()];
  const blocks = [
    ['Tasks', dueTasks(vault, date)], ...active.map((p) => [p.title, plan.review[p.id] ?? []]),
    ['Visibility chances', plan.visibility], ['Possible rule conflicts', conflicts],
  ];
  return ['## Review\n', ...blocks.map(([title, ls]) => `### ${title}\n\n${(ls.length ? ls : ['- None']).join('\n')}\n`)].join('\n');
}

// The change that adds the weekly status to a note's text. A line already there is not added again, the section keeps to
// the limit unless the user grew it, and "- None" only starts a section.
function weeklyChange(name, ls) {
  return (text) => {
    const rows = text.split('\n');
    const level = levels(rows);
    const start = rows.findIndex((r, k) => level[k] === 2 && r.trim() === '## Weekly status');
    if (start < 0) return addLines(text, ['## Weekly status'], ls.length ? ls : ['- None']);
    const end = level.findIndex((l, k) => k > start && l > 0 && l <= 2);
    const held = rows.slice(start + 1, end < 0 ? rows.length : end).filter((r, k) => level[start + 1 + k] === 0 && r.startsWith('- '));
    const count = held.length + ls.filter((l) => !held.some((r) => r.startsWith(l))).length;
    if (count > WEEKLY_MAX && count > held.length) throw new Error(`${name} would hold ${count} weekly status lines: at most ${WEEKLY_MAX}, so it reads in five minutes`);
    return ls.length ? addLines(text, ['## Weekly status'], ls) : text;
  };
}

// Writes the weekly status and prints so once written.
function weekly(vault, name, date, ls) {
  if (update(vault, name, `# ${date}\n`, weeklyChange(name, ls))) console.log(`weekly status in ${name}`);
}

function main([command, planFile]) {
  if (!['apply', 'weekly'].includes(command) || !planFile) throw new Error('usage: daily.mjs apply|weekly <plan.json>');
  let raw;
  try {
    raw = JSON.parse(readFileSync(planFile, 'utf8'));
  } catch (e) {
    throw new Error(`${planFile}: ${e.message}`);
  }
  const vault = configuredVault();
  const all = packs();
  const active = loadConfig().templates.flatMap((id) => all.filter((p) => p.id === id));
  const date = localDate();
  if (command === 'weekly' && (!raw || typeof raw !== 'object' || Object.keys(raw).join() !== 'weekly' || !Array.isArray(raw.weekly))) {
    throw new Error('a weekly plan holds only the key "weekly", a list of lines');
  }
  const plan = checkPlan(vault, raw, active);
  const name = `daily/${date}.md`;
  if (command === 'weekly') {
    weekly(vault, name, date, plan.weekly);
    return [];
  }
  // The section limit is checked before any file moves; apply() adds no weekly status lines, so the check holds after it.
  if (plan.weekly) weeklyChange(name, plan.weekly)(readNote(join(vault, name), name) ?? `# ${date}\n`);
  apply(vault, plan.files, date);
  if (plan.weekly) weekly(vault, name, date, plan.weekly);
  const body = review(vault, date, active, plan);
  // Appended, one review per run, so a note the user started that day keeps its text.
  update(vault, name, `# ${date}\n`, (text) => `${text}${text.endsWith('\n') ? '' : '\n'}\n${body}`);
  const left = inboxFiles(vault).filter((f) => INGEST.test(f)).length;
  return [`review in ${name}`, `files left in inbox/: ${left}`];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const l of main(process.argv.slice(2))) console.log(l);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
