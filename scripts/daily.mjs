#!/usr/bin/env node
// The daily run. The agent reads inbox/ and writes a plan; this script applies it and writes the review.
//   node scripts/daily.mjs apply <plan.json>   add the plan's tasks, mentions and notes to the project notes, each with its source,
//                                              move each planned file to archive/<date>/, then append the review to daily/<date>.md
// The plan is a JSON array with one entry per inbox file:
//   { "file": "<name in inbox/>", "source": "<sender, date, subject or session>", "project": "<note name in projects/>",
//     "tasks": [{ "text": "...", "due": "YYYY-MM-DD" }], "mentions": ["..."], "notes": ["..."] }
import { closeSync, constants, existsSync, fstatSync, ftruncateSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { constants as osConstants } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuredVault, localDate, moveInto } from './vault.mjs';

// A real calendar date YYYY-MM-DD: 2026-02-30 is refused.
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
// A due date in the Dataview format the plan writes, or in the Obsidian Tasks emoji format (the calendar emoji).
const DUE = /\s*(?:\[due::\s*(\d{4}-\d{2}-\d{2})\]|\u{1F4C5}\uFE0F?\s*(\d{4}-\d{2}-\d{2}))/u;

function oneLine(value, what) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n]/.test(value)) throw new Error(`${what} must be one non-empty line`);
  return value.trim();
}

// A mention or note may not start like a task line, or it would turn into a task.
function item(value, what) {
  const text = oneLine(value, what);
  if (/^\[.\]/.test(text)) throw new Error(`${what} may not start with a checkbox`);
  return text;
}

// The heading level of each row: 0 for other rows, null for fenced code and its fences.
// A fence closes on the same marker, at least as long, with nothing after it but whitespace.
function levels(rows) {
  let fence = null;
  return rows.map((r) => {
    const f = r.match(/^\s*(`{3,}|~{3,})(.*)/);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = null;
      return null;
    }
    if (f) {
      fence = f[1];
      return null;
    }
    return r.match(/^(#{1,6})\s+\S/)?.[1].length ?? 0;
  });
}

function list(entry, key, at) {
  const value = entry[key] ?? [];
  if (!Array.isArray(value)) throw new Error(`${at}.${key} must be an array`);
  return value;
}

// Checks the whole plan before anything is written, so a bad plan changes nothing.
function checkPlan(vault, plan) {
  if (!Array.isArray(plan)) throw new Error('the plan must be a JSON array');
  const seen = new Set();
  return plan.map((entry, i) => {
    const at = `plan[${i}]`;
    if (!entry || typeof entry !== 'object') throw new Error(`${at} must be an object`);
    const file = oneLine(entry.file, `${at}.file`);
    const path = join(vault, 'inbox', file);
    // lstat: the rules screen passes over symlinks, so ingest takes none either.
    if (basename(file) !== file || seen.has(file) || !existsSync(path) || !lstatSync(path).isFile()) {
      throw new Error(`${at}.file is not a file at the top of inbox/, or named twice: ${file}`);
    }
    seen.add(file);
    const tasks = list(entry, 'tasks', at).map((t, j) => {
      const due = t?.due ?? null;
      if (due !== null && !isDate(due)) throw new Error(`${at}.tasks[${j}].due must be a date YYYY-MM-DD`);
      const text = oneLine(t?.text, `${at}.tasks[${j}].text`);
      if (DUE.test(text)) throw new Error(`${at}.tasks[${j}].text holds a due date: put it in due`);
      return { text, due };
    });
    const mentions = list(entry, 'mentions', at).map((m, j) => item(m, `${at}.mentions[${j}]`));
    const notes = list(entry, 'notes', at).map((n, j) => item(n, `${at}.notes[${j}]`));
    let project = null;
    if (tasks.length + mentions.length + notes.length) {
      project = oneLine(entry.project, `${at}.project`);
      if (/[/\\]/.test(project) || project.startsWith('.')) throw new Error(`${at}.project must be a note name, not a path: ${project}`);
    }
    return { file, path, source: oneLine(entry.source, `${at}.source`), project, tasks, mentions, notes };
  });
}

// Adds lines at the end of the note's `## <heading>` section, or adds the section at the end of the note.
function addToSection(text, heading, lines) {
  const rows = text.split('\n');
  const level = levels(rows);
  const start = rows.findIndex((r, k) => level[k] === 2 && r.trim() === `## ${heading}`);
  if (start < 0) return `${text.trimEnd()}\n\n## ${heading}\n\n${lines.join('\n')}\n`;
  let end = level.findIndex((l, k) => k > start && l > 0);
  if (end < 0) end = rows.length;
  while (end > start + 1 && !rows[end - 1].trim()) end--;
  rows.splice(end, 0, ...(end === start + 1 ? ['', ...lines] : lines));
  return rows.join('\n');
}

function addToNote(vault, entry) {
  const note = join(vault, 'projects', `${entry.project}.md`);
  const fd = openSync(note, constants.O_RDWR | constants.O_CREAT);
  try {
    let text = readFileSync(fd, 'utf8') || `# ${entry.project}\n`;
    const source = `  - Source: ${entry.source}`;
    const sections = [
      ['Tasks', entry.tasks.map((t) => `- [ ] ${t.text}${t.due ? ` [due:: ${t.due}]` : ''}`)],
      ['Mentioned', entry.mentions.map((m) => `- ${m}`)],
      ['Notes', entry.notes.map((n) => `- ${n}`)],
    ];
    for (const [heading, items] of sections) if (items.length) text = addToSection(text, heading, items.flatMap((item) => [item, source]));
    const buf = Buffer.from(text, 'utf8');
    for (let pos = 0; pos < buf.length; ) pos += writeSync(fd, buf, pos, buf.length - pos, pos);
    ftruncateSync(fd, buf.length);
    const written = fstatSync(fd, { bigint: true });
    const atPath = statSync(note, { bigint: true, throwIfNoEntry: false });
    if (!written.nlink || !atPath || atPath.dev !== written.dev || atPath.ino !== written.ino) {
      throw new Error(`projects/${entry.project}.md was replaced during write; ${entry.file} stayed in inbox/`);
    }
  } finally {
    closeSync(fd);
  }
}

// Each entry is written before its file moves, and printed once written and once moved: a run that stops halfway leaves
// the rest in inbox/, never a file without its notes, and names a file whose notes are written but which did not move.
function apply(vault, plan, date) {
  for (const entry of checkPlan(vault, plan)) {
    if (entry.project) {
      addToNote(vault, entry);
      console.log(`added ${entry.file} to projects/${entry.project}.md`);
    }
    console.log(`archived ${entry.file} to ${relative(vault, moveInto(entry.path, join(vault, 'archive', date)))}`);
  }
}

const SKIP_OPEN = new Set(['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'ENXIO', 'EOPNOTSUPP', 'ENOTSUP', 'ENODEV', 'ENOTDIR']);

// The review lines from the project notes: open tasks due by the date, and mentions not made a task.
function review(vault, date) {
  const due = [];
  const mentioned = [];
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
      const task = row.match(/^\s*[-*+] \[ \] (.*)/);
      const when = task?.[1].match(DUE);
      const day = when && (when[1] ?? when[2]);
      if (day && day <= date) due.push([day, `- ${day < date ? 'Overdue' : 'Due'} ${day}: ${task[1].replace(DUE, '').trim()} (${link})`]);
      else if (section === 'Mentioned' && /^[-*+] (?!\[.\] )/.test(row)) mentioned.push(`- ${row.slice(2).trim()} (${link})`);
    }
  }
  due.sort(([a], [b]) => a.localeCompare(b));
  const part = (title, lines) => `### ${title}\n\n${(lines.length ? lines : ['- None']).join('\n')}\n`;
  return ['## Review\n', part('Due or overdue', due.map(([, line]) => line)), part('Mentioned, not yet a task', mentioned)].join('\n');
}

// Appends to the day's note, so a note the user started that day keeps its text.
function writeReview(vault, date) {
  const file = join(vault, 'daily', `${date}.md`);
  const body = review(vault, date);
  try {
    writeFileSync(file, `# ${date}\n\n${body}`, { flag: 'wx' });
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    let fd;
    try {
      fd = openSync(file, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
    } catch (err) {
      if (err.code === 'ELOOP') throw new Error(`daily/${date}.md is a symlink; refusing to write through it`);
      throw err;
    }
    try {
      writeFileSync(fd, `\n${body}`);
    } finally {
      closeSync(fd);
    }
  }
  return `review in ${relative(vault, file)}`;
}

function main([command, planFile]) {
  if (command !== 'apply' || !planFile) throw new Error('usage: daily.mjs apply <plan.json>');
  let plan;
  try {
    plan = JSON.parse(readFileSync(planFile, 'utf8'));
  } catch (e) {
    throw new Error(`${planFile}: ${e.message}`);
  }
  const vault = configuredVault();
  const date = localDate();
  apply(vault, plan, date);
  return [writeReview(vault, date)];
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const line of main(process.argv.slice(2))) console.log(line);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
