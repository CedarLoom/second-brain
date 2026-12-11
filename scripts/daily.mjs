#!/usr/bin/env node
// The daily run. The agent reads inbox/ and its folders and writes a plan; this script applies it and writes the review.
//   node scripts/daily.mjs apply <plan.json>   add the plan's lines to the notes, each ending with its source, add each new project
//                                              note's Tasks embed to Home.md under `## Tasks by project`, move each planned
//                                              file to archive/<date>/, a file of inbox/<folder>/ to archive/<date>/<folder>/,
//                                              write the weekly status, run the Health step, then append the review to daily/<date>.md
//   node scripts/daily.mjs weekly <plan.json>  write only the weekly status of a plan that holds only "weekly"
//   node scripts/daily.mjs duplicates          print each inbox file whose content was filed before, or matches an earlier
//                                              file of the list, as the JSON ["<file>", "<file it matches>"]; changes nothing
//   node scripts/daily.mjs transcripts         print each inbox session pointer whose host gave no transcript path, with the path
//                                              its transcript is found at, as the JSON ["<file>", "<transcript>"]; changes nothing
//   node scripts/daily.mjs answer <id> yes|no  record the answer to a Health question; a yes makes its change
//   node scripts/daily.mjs undo <id>           reverse the changes with the id and record the answer no
// The plan is a JSON object; every key but files[].file and files[].source is optional. A file that duplicates lists is
// planned as { "file": "<path in inbox/>", "duplicate": true }: it is archived unread and counted in the review.
//   { "files": [{ "file": "<path in inbox/, such as web-shop/a.txt>", "source": "<source in the core's form>",
//                 "add": [{ "note": "projects/<name>.md", "heading": "Tasks", "lines": ["- [ ] ..."] }],
//                 (a note is projects/<name>.md, projects/<name>/<name>.md, people/[<group>/]<name>.md or daily/<date>.md)
//                 "meetings": [{ "date": "YYYY-MM-DD", "time": "HH:MM", "title": "...", "lines": ["- ..."] }],
//                 "fixes": [{ "slug": "<slug>", "error": "<exact error text>", "lines": ["- ..."] }] }],
//     "review": { "<active pack id>": ["- ... (source: ...)"] },
//     "weekly": ["- ... (source: ...)"], "visibility": ["- ... (source: <win>; <person>)"],
//     "conflicts": [{ "note": "<path in the vault>", "rule": "<rule>" }] }
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, constants, copyFileSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { constants as osConstants } from 'node:os';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, CONFLICT, frontMatter, healthRows } from './health.mjs';
import { audit, inboxFiles } from './rules.mjs';
import { configuredVault, DUE, findTranscript, GROUPS, homeDir, isDate, isGeneral, isSkipped, levels, loadConfig, localDate, mergedAway, moveInto, named, notePaths, packs, projectNotes, projectShaped } from './vault.mjs';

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

// The hash of a file's content with line endings, a BOM, trailing blanks and Unicode normalization evened out, so a
// re-export or a copy saved on another system matches. Bytes that are not UTF-8, such as a .msg, hash as they are.
// Content that is empty once evened out has no hash: a blank or empty file is read like any other. Each blank run is
// matched from its start only, so a long run in untrusted content takes linear time.
function contentHash(bytes) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return createHash('sha256').update(bytes).digest('hex');
  }
  text = text.normalize('NFC').replace(/\r\n?/g, '\n').replace(/(?<![ \t])[ \t]+$/gm, '').replace(/(?<!\n)\n+$/, '');
  return text ? createHash('sha256').update(text).digest('hex') : null;
}

// The hashes of the files the daily run filed, each with its archived path, in the config folder: outside the vault, so
// they are neither synced nor indexed with the notes. A row that is no hash matches nothing. The user may edit it.
// A row counts only while its archived file is in the vault, so a vault restored to before a run files that content again.
const hashFile = () => join(homeDir(), 'filed-hashes.txt');

// Appends a row; a store whose last row lacks its newline, as an editor may save it, gets one first.
function storeHash(hash, path) {
  let text = '';
  try {
    text = readFileSync(hashFile(), 'utf8');
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
  appendFileSync(hashFile(), `${text && !text.endsWith('\n') ? '\n' : ''}${hash}\t${path.replace(/[\t\r\n]/g, ' ')}\n`, { mode: 0o600 });
}

function filedHashes(vault) {
  let text;
  try {
    text = readFileSync(hashFile(), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return new Map();
    throw e;
  }
  const known = new Map();
  for (const [hash, path = ''] of text.replace(/^\uFEFF/, '').split(/\r?\n/).map((r) => r.split('\t'))) {
    if (/^[0-9a-f]{64}$/.test(hash) && !known.has(hash) && path && lstatSync(join(vault, path), { throwIfNoEntry: false })?.isFile()) known.set(hash, path);
  }
  return known;
}

// Whether a sync conflict copy of the file is in the inbox: both stay there until the user merges them.
const hasCopy = (inbox, file) => inbox.some((f) => f !== file && CONFLICT.test(basename(f)) && f.replace(CONFLICT, '') === file);

// The inbox files the daily run reads, in name order, whose content was filed before or matches an earlier one of them,
// each as the JSON ["<file>", "<archived path or inbox/<earlier file>>"], so no name splits a row. A file it cannot read is
// reported and the list goes on.
function duplicates(vault) {
  const inbox = inboxFiles(vault).filter((f) => INGEST.test(f));
  const seen = filedHashes(vault);
  const found = [];
  for (const file of inbox.filter((f) => !CONFLICT.test(basename(f)) && !hasCopy(inbox, f)).sort()) {
    let hash;
    try {
      hash = contentHash(readFileSync(join(vault, 'inbox', file)));
    } catch (e) {
      console.error(`second-brain: ${file} not checked: ${e.message}`);
      process.exitCode = 1;
      continue;
    }
    if (hash && seen.has(hash)) found.push(JSON.stringify([file, seen.get(hash)]));
    else if (hash) seen.set(hash, `inbox/${file}`);
  }
  return found;
}

// The inbox session pointers without a transcript path whose transcript is found, each as the JSON ["<file>", "<transcript>"].
// A .json file that is no pointer is left out; a file it cannot read is reported and the list goes on.
function transcripts(vault) {
  const found = [];
  for (const file of inboxFiles(vault).filter((f) => /\.json$/i.test(f)).sort()) {
    try {
      const p = JSON.parse(readFileSync(join(vault, 'inbox', file), 'utf8'));
      const path = p?.session_id !== undefined && p.transcript_path === null ? findTranscript(p.agent, p.session_id) : null;
      if (path) found.push(JSON.stringify([file, path]));
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      console.error(`second-brain: ${file} not checked: ${e.message}`);
      process.exitCode = 1;
    }
  }
  return found;
}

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

// Checks the whole plan before anything is written, so a bad plan changes nothing.
// Each file entry becomes its writes: { note, fresh (the text of a new note), path (headings) and lines, or fix (the whole note) }.
function checkPlan(vault, plan, active, roles) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) throw new Error('the plan must be a JSON object');
  const crm = active.some((p) => p.id === 'crm');
  // The files the rules screen covers, so the daily run takes no file it passed over, such as a symlink or one in skipped/.
  const inbox = inboxFiles(vault);
  const seen = new Set();
  const slugs = new Set();
  // A project or person note by its name: the note the plan names by its path, else the note of that name, a merged note
  // only when no other has the name, else the path the plan first gave that name, else the path as given, so no name gets
  // a second note in another folder. A name of two stored notes must be given by its path. In roles mode only a label note at the top of
  // people/ matches. A note in a folder that is no real folder, such as a symlink that could lead out of the vault, is refused.
  const people = notePaths(vault, 'people').filter((n) => n.file && (roles !== 'roles' || !n.path.includes('/'))).map((n) => n.path);
  const stored = { projects: projectNotes(vault), people: people.filter((p) => !mergedAway(join(vault, 'people', p))) };
  const all = { projects: projectShaped(vault), people };
  const planned = new Map();
  const resolve = (dir, name, path) => {
    const nfc = (s) => s.normalize('NFC');
    const given = path.slice(dir.length + 1);
    const own = (list) => list.find((p) => p === given) ?? list.find((p) => nfc(p) === nfc(given));
    const same = stored[dir].filter((p) => nfc(basename(p, '.md')) === nfc(name));
    if (!own(stored[dir]) && same.length > 1) throw new Error(`${path} names ${same.map((p) => `${dir}/${p}`).join(' and ')}: name the note by its path`);
    const at = own(stored[dir]) ?? named(stored[dir], name) ?? own(all[dir]) ?? named(all[dir], name);
    const key = `${dir}/${name.normalize('NFC')}`;
    const note = at ? `${dir}/${at}` : planned.get(key) ?? path;
    planned.set(key, note);
    const sub = note.split('/').slice(0, -1).join('/');
    if (sub !== dir && lstatSync(join(vault, sub), { throwIfNoEntry: false })?.isDirectory() === false) throw new Error(`${sub} is not a plain folder (a symlink?); refusing to write ${note}`);
    return note;
  };
  // The notes the plan adds to, so an entry of an inbox folder without a project line still gets the form the plan asks.
  const asked = new Set(list(plan.files, 'files').flatMap((e) => (Array.isArray(e?.add) ? e.add : [])).map((a) => a?.note).filter((n) => typeof n === 'string').map((n) => n.normalize('NFC')));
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
    if (CONFLICT.test(basename(file))) throw new Error(`${at}.file is a sync conflict copy: it stays in inbox/ until you merge it: ${named}`);
    // The original stays too, so the copy's line names a file the user finds, and a merged copy is not filed a second time.
    if (hasCopy(inbox, file)) throw new Error(`${at}.file has a sync conflict copy in inbox/: both stay until you merge them: ${named}`);
    // A file in a project folder belongs to that project: its project lines go to its project note alone, flat or in a
    // folder, as the note is stored, or else as the folder is, so Linux, which keeps both Unicode normalizations apart, gets
    // no second note. A new project gets the folder form when the plan names it so, else the flat one.
    const folder = file.includes('/') ? file.slice(0, file.indexOf('/')) : null;
    const form = folder && asked.has(`projects/${folder}/${folder}.md`.normalize('NFC')) ? `projects/${folder}/${folder}.md` : `projects/${folder}.md`;
    const project = folder && !isGeneral(folder) ? resolve('projects', folder, form) : null;
    const path = join(vault, 'inbox', file);
    const hash = contentHash(readFileSync(path));
    if (entry.duplicate !== undefined) {
      if (entry.duplicate !== true || Object.keys(entry).some((k) => k !== 'file' && k !== 'duplicate')) throw new Error(`${at} must be { "file": "...", "duplicate": true } or a file to file: ${named}`);
      return { at, file, path, folder, hash, duplicate: true, writes: [] };
    }
    const source = oneLine(entry.source, `${at}.source`);
    if (/[()]/.test(source)) throw new Error(`${at}.source may not hold parentheses: it ends each line as (source: ...)`);
    const sourced = (ls) => ls.map((l) => `${l} (source: ${source})`);
    const adds = list(entry.add, `${at}.add`).map((a, j) => {
      const w = `${at}.add[${j}]`;
      const note = oneLine(a?.note, `${w}.note`);
      // A note one folder down: a folder project's note, or a person in a group folder.
      const m = note.match(/^(projects|people|daily)\/(?:([^/\\]+)\/)?([^/\\]+)\.md$/);
      if (CONFLICT.test(basename(note))) throw new Error(`${w}.note is a sync conflict copy: merge it by hand: ${note}`);
      if (!m || [m[2], m[3]].some((s) => s?.startsWith('.')) || (m[2] !== undefined && (m[1] === 'daily' || (m[1] === 'projects' && m[2].normalize('NFC') !== m[3].normalize('NFC'))))) {
        throw new Error(`${w}.note must be projects/<name>.md, projects/<name>/<name>.md, people/<name>.md, people/<group>/<name>.md or daily/<date>.md: ${note}`);
      }
      if (m[1] === 'daily' && !isDate(m[3])) throw new Error(`${w}.note must name a date YYYY-MM-DD: ${note}`);
      if (m[1] === 'people' && !crm) throw new Error(`${w}.note: people/ notes are written only while the crm pack is on`);
      // In roles mode a folder name could be a person's.
      if (m[1] === 'people' && roles === 'roles' && (m[2] !== undefined || !GROUPS.includes(m[3]))) throw new Error(`${w}.note: people is "roles", so a people/ note is one of ${GROUPS.join(', ')}: ${note}`);
      const target = m[1] === 'daily' ? note : resolve(m[1], m[3], note);
      if (m[1] === 'projects' && project && target.normalize('NFC') !== project.normalize('NFC')) throw new Error(`${w}.note: a file in inbox/${folder}/ files into ${project}: ${note}`);
      const heading = oneLine(a.heading, `${w}.heading`);
      if (!HEADINGS[m[1]].includes(heading)) throw new Error(`${w}.heading must be one of ${HEADINGS[m[1]].join(', ')} in ${m[1]}/: ${heading}`);
      const task = heading === 'Tasks' || heading === 'Commitments';
      return { note: m[1] === 'projects' && project ? project : target, fresh: `# ${m[3]}\n`, path: [`## ${heading}`], lines: sourced(lines(a.lines, `${w}.lines`, task)) };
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
    return { at, file, path, folder, hash, writes: [...adds, ...meetings, ...fixes] };
  });
  // The same content is filed once: a file whose content was filed before, or that another entry files, is a duplicate.
  const known = filedHashes(vault);
  const filing = new Map();
  for (const f of files.filter((x) => !x.duplicate && x.hash)) {
    if (known.has(f.hash)) throw new Error(`${f.at}.file holds the content of ${known.get(f.hash)}, filed before: plan it as a duplicate: ${f.file}`);
    if (filing.has(f.hash)) throw new Error(`${f.at}.file holds the same content as ${filing.get(f.hash)}: plan it as a duplicate: ${f.file}`);
    filing.set(f.hash, f.file);
  }
  for (const f of files.filter((x) => x.duplicate && !known.has(x.hash) && !filing.has(x.hash))) {
    throw new Error(`${f.at}.file is no duplicate: its content was not filed before and no entry of the plan files it: ${f.file}`);
  }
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
    if (/^- \s/.test(text) || !source.test(text)) throw new Error(`${key}[${k}] must be "- <text> ${source === ANY ? '(source: <note>)"' : `(source: <win note>; goals.md)"${crm ? ', or people/[<group>/]<name>.md for goals.md' : ''}`}`);
    if (/[[(][^\]()[]*::/.test(text)) throw new Error(`${key}[${k}] may not hold a [field::]: the note it comes from holds it`);
    return text;
  });
  // Absent or null: no weekly status; empty: a status that says none.
  const weekly = plan.weekly == null ? null : view('weekly', ANY);
  if (weekly?.length > WEEKLY_MAX) throw new Error(`weekly holds ${weekly.length} lines: at most ${WEEKLY_MAX}, so it reads in five minutes`);
  // The person's source is goals.md, or a people/ note only while the crm pack is on.
  const visibility = view('visibility', crm ? /\(source: \S.*; (goals\.md|people\/(?:[^/\\]+\/)?[^/\\]+\.md)\)$/ : /\(source: \S.*; goals\.md\)$/);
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

// Whether a row put after these rows sits inside a code fence that never closes.
const fenced = (rows) => levels([...rows, '']).at(-1) === null;

// The source the script ends a line with; a source with parentheses, such as a link, is no suffix here.
const SOURCE = / \(source: [^()]*\)$/;

// Whether a top-level row holds the line, ticked or not: it only has to start with it, as Obsidian Tasks appends the
// completion date when a task is ticked. The same text from another source counts while the row is open, doing or no
// task, so a task closed before, such as done or cancelled, and planned again from a later source is added.
function holds(row, line) {
  const r = row.replace(/^- \[.\] /, '- [ ] ');
  return r.startsWith(line) || (SOURCE.test(line) && /^- (\[[ /]\] |(?!\[.\] ))/.test(row) && r.startsWith(line.replace(SOURCE, ' (source: ')));
}

// The lines neither a row nor an earlier line of the list holds.
const unheld = (rows, ls) => ls.reduce((kept, l) => ([...rows, ...kept].some((r) => holds(r, l)) ? kept : [...kept, l]), []);

// Adds the lines at the end of the own text of the section the heading path names, such as ['## Meetings', '### 09:30 Sync'],
// adding each missing heading at the end of its parent. A line the section holds is not added again.
// Lines that would land inside a code fence that never closes are refused: no reader would see them as rows.
function addLines(name, text, path, add) {
  const rows = (text.endsWith('\n') ? text : `${text}\n`).split('\n');
  rows.pop();
  const level = levels(rows);
  // Inserts the block at the row, with a blank row before a heading that follows it.
  const put = (at, block) => {
    if (fenced(rows.slice(0, at))) throw new Error(`${name}: the new lines would land inside a code fence that never closes; close it and run again`);
    rows.splice(at, 0, ...block, ...(at < rows.length && rows[at].trim() ? [''] : []));
  };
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
  const fresh = unheld(rows.filter((r, k) => k >= from && k < to && level[k] === 0), add);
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

// Changes the note at the vault path: a new note starts as fresh. Returns 'created' for a new note, true for a replaced
// one, false when nothing changed. An existing note is replaced in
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
      // A new folder project or people group gets its folder, one level below an existing one.
      try {
        mkdirSync(dirname(note));
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
      writeAll(note, 'wx', text);
    } catch (e) {
      throw e.code === 'EEXIST' ? changed : e;
    }
    return 'created';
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

// The archive folder of a file of inbox/<folder>/, or of the top of inbox/ without a folder. A folder whose archive name an
// earlier run gave to a file, such as archive/<date>/x.md, archives to x.md-1/ and so on.
function archiveDir(vault, date, folder) {
  let dir = join(vault, 'archive', date, folder ?? '');
  for (let n = 1; folder && lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === false; n++) dir = join(vault, 'archive', date, `${folder}-${n}`);
  return dir;
}

// The change that adds the Tasks embed of a project to the `## Tasks by project` section of Home.md, before the first
// project heading whose name sorts after it. The project is its note's path in projects/ without .md, such as billing or, for
// a folder project, billing/billing. A missing note, a note without the section or with a heading of the project stays as it is.
function homeChange(name) {
  const heading = `### [[projects/${name}|${basename(name)}]]`;
  // A project heading by its wikilink or Markdown link target, with or without projects/ and .md, a folder project's
  // <name>/<name> as <name>; any other heading by its text.
  const key = (row) => {
    const body = row.trim().replace(/^###\s+/, '');
    const [, wiki, angled, bare] = body.match(/^\[\[(?:projects\/)?([^|\]#^]*?)(?:\.md)?(?:\]\]|[|#^])|^\[[^\]]*\]\((?:<(?:projects\/)?([^>#]*?)(?:\.md)?[>#]|(?:projects\/)?([^)#\s]*?)(?:\.md)?[)#\s])/) ?? [];
    const path = angled ?? bare;
    let target = wiki ?? path ?? body;
    // A Markdown link's path is URL-encoded; a malformed escape leaves the path as written.
    if (path !== undefined) try { target = decodeURIComponent(path); } catch {}
    return target.normalize('NFC').replace(/^([^/]+)\/\1$/, '$1');
  };
  return (text) => {
    if (text === null) return null;
    const rows = (text.endsWith('\n') ? text : `${text}\n`).split('\n');
    rows.pop();
    const level = levels(rows);
    const start = rows.findIndex((r, k) => level[k] === 2 && r.trim() === '## Tasks by project');
    if (start < 0) return text;
    const end = level.findIndex((l, k) => k > start && l > 0 && l <= 2);
    const subs = [...rows.keys()].filter((k) => k > start && (end < 0 || k < end) && level[k] === 3);
    const own = basename(name).normalize('NFC');
    if (subs.some((k) => key(rows[k]) === own)) return text;
    // A heading's key drops .md, so a name ending in it would pose as another project.
    if (/[[\]#^|]/.test(name) || name.endsWith('.md')) throw new Error(`${name} holds a character a link cannot carry, or ends in .md: rename the note, then add its entry by hand`);
    // Before the next project, else after the section's last text row.
    let at = subs.find((k) => key(rows[k]).localeCompare(own, 'en') > 0) ?? (end < 0 ? rows.length : end);
    while (!subs.includes(at) && !rows[at - 1].trim()) at--;
    if (fenced(rows.slice(0, at))) throw new Error('the embed would land inside a code fence that never closes; close it');
    rows.splice(at, 0, ...(rows[at - 1].trim() ? [''] : []), heading, '', `![[projects/${name}#Tasks]]`, ...(at < rows.length && rows[at].trim() ? [''] : []));
    return `${rows.join('\n')}\n`;
  };
}

// Adds a new project note's Tasks embed to Home.md. A failure is printed and the run goes on: the embed is a view of the note.
function homeEntry(vault, note) {
  const name = note.slice('projects/'.length, -3);
  try {
    if (update(vault, 'Home.md', null, homeChange(name))) console.log(`Tasks embed of ${note} in Home.md`);
  } catch (e) {
    console.error(`second-brain: no Tasks embed of ${note} in Home.md: ${e.message}`);
  }
}

// Each file's lines are written before it moves, and printed once written and once moved: a run that stops halfway leaves
// the rest in inbox/, never a file without its lines, and names a file whose lines are written but which did not move.
// A filed file's hash is stored once it moved, so a rerun of a file that stayed is no duplicate. Duplicates move last,
// once the file they match is filed: a run that stops before leaves them in inbox/.
function apply(vault, files, date) {
  for (const { file, path, folder, writes, hash, duplicate } of [...files.filter((f) => !f.duplicate), ...files.filter((f) => f.duplicate)]) {
    const dir = archiveDir(vault, date, folder);
    for (const note of new Set(writes.map((w) => w.note))) {
      const mine = writes.filter((w) => w.note === note);
      const change = (text) => mine.reduce((t, w) => {
        if (!w.fix) return addLines(note, t, w.path, w.lines);
        if (!t.startsWith(w.fresh)) throw new Error(`${note} exists with other text; ${file} stayed in inbox/`);
        return t;
      }, text);
      // shortcut: a stop between the new note and its Home.md entry leaves the entry out; the user adds it by hand.
      const wrote = update(vault, note, mine[0].fresh, change, file);
      if (wrote) console.log(`added ${file} to ${note}`);
      if (wrote === 'created' && note.startsWith('projects/')) homeEntry(vault, note);
    }
    const dest = relative(vault, moveInto(path, dir)).split(sep).join('/');
    console.log(`archived ${file} to ${dest}${duplicate ? ' (duplicate)' : ''}`);
    if (hash && !duplicate) storeHash(hash, dest);
  }
}

const SKIP_OPEN = new Set(['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'ENXIO', 'EOPNOTSUPP', 'ENOTSUP', 'ENODEV', 'ENOTDIR']);

// The open lines under `## Tasks` of the notes in projects/ and its folders due by the date, each with its note as the source.
function dueTasks(vault, date) {
  const due = [];
  const skipped = [];
  const names = notePaths(vault, 'projects', skipped).map((n) => n.path);
  for (const { path, code } of skipped) console.error(`second-brain: skipped projects/${path}: ${code}`);
  for (const name of names) {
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
    const link = `[${basename(name, '.md')}](<../projects/${name}>)`;
    let section = null;
    const level = levels(rows);
    for (const [k, row] of rows.entries()) {
      if (level[k] === null) continue;
      if (level[k]) {
        if (level[k] <= 2) section = row.replace(/^#+\s+/, '').trim();
        continue;
      }
      const task = section === 'Tasks' && row.match(/^\s*[-*+] \[[ /]\] (.*)/);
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

// The review: open tasks due by the date, one block per active pack in the config's order, the possible rule conflicts
// that the audit finds or the plan names, the likely secrets the audit finds, the duplicates archived unread, and the
// Health block.
function review(vault, date, active, plan, healthLines) {
  // A parenthesis in a name could pose as a (source: ...) that the Health step takes for a filed file, a bracket or angle
  // bracket as a link or a comment, and a control character would split the line.
  const known = filedHashes(vault);
  const name = (s) => s.replace(/[\0-\x1f\x7f()[\]<>]/g, '?');
  const dups = plan.files.filter((f) => f.duplicate).map((f) => `${name(f.file)}, same as ${name(known.get(f.hash) ?? '?')}`);
  const duplicateLines = dups.length ? [`- ${dups.length} inbox file${dups.length > 1 ? 's' : ''} held content filed before, archived unread: ${dups.join('; ')}.`] : [];
  const conflicts = [...new Map([...audit(vault), ...plan.conflicts].map((row) => {
    const [note, rule, secret] = row;
    return [row.join('\t'), `- [${note}](<../${note}>): ${secret ? `${rule} may hold a secret: ${secret} (source: rules.mjs audit)` : `${rule} (source: rules.md)`}`];
  })).values()];
  const blocks = [
    ['Tasks', dueTasks(vault, date)], ...active.map((p) => [p.title, plan.review[p.id] ?? []]),
    ['Visibility chances', plan.visibility], ['Possible rule conflicts', conflicts], ['Duplicates', duplicateLines], ['Health', healthLines],
  ];
  return ['## Review\n', ...blocks.map(([title, ls]) => `### ${title}\n\n${(ls.length ? ls : ['- None']).join('\n')}\n`)].join('\n');
}

// The change that adds the weekly status to a note's text. A line the section holds is not added again, the section keeps to
// the limit unless the user grew it, and "- None" only starts a section.
function weeklyChange(name, ls) {
  return (text) => {
    const rows = text.split('\n');
    const level = levels(rows);
    const start = rows.findIndex((r, k) => level[k] === 2 && r.trim() === '## Weekly status');
    if (start < 0) return addLines(name, text, ['## Weekly status'], ls.length ? ls : ['- None']);
    const end = level.findIndex((l, k) => k > start && l > 0 && l <= 2);
    const held = rows.slice(start + 1, end < 0 ? rows.length : end).filter((r, k) => level[start + 1 + k] === 0 && r.startsWith('- '));
    const count = held.length + unheld(held, ls).length;
    if (count > WEEKLY_MAX && count > held.length) throw new Error(`${name} would hold ${count} weekly status lines: at most ${WEEKLY_MAX}, so it reads in five minutes`);
    return ls.length ? addLines(name, text, ['## Weekly status'], ls) : text;
  };
}

// Writes the weekly status and prints so once written.
function weekly(vault, name, date, ls) {
  if (update(vault, name, `# ${date}\n`, weeklyChange(name, ls))) console.log(`weekly status in ${name}`);
}

// A Done line of `### Health`: the undo data of one change, its values as JSON strings.
const QUOTED = '"(?:[^"\\\\]|\\\\.)*"';
const DONE = new RegExp(`^- Done (H-[0-9a-f]{8}): (?:moved (${QUOTED}) to (${QUOTED})|added (${QUOTED}) to (${QUOTED})|changed (${QUOTED}) to (${QUOTED}) in (${QUOTED}))\\s*$`);
const ID = /^H-[0-9a-f]{8}$/;
const plain = (r) => r.replace(/\r$/, '');
// A name in one folder: no separator, not . or ..
const isName = (s) => typeof s === 'string' && s !== '.' && s !== '..' && /^[^/\\\0-\x1f\x7f]+$/.test(s);
// The folder of a path in inbox/ that the daily run reads: null at the top, the folder one level down, undefined for any
// other path (deeper, skipped/, a dot folder, a separator in a name).
function inboxFolder(p) {
  const [top, ...rest] = typeof p === 'string' ? p.split('/') : [];
  if (top !== 'inbox' || !rest.length || rest.length > 2 || !rest.every(isName)) return undefined;
  if (rest.length === 1) return null;
  return rest[0].startsWith('.') || isSkipped(rest[0]) ? undefined : rest[0];
}

// A note path the Health fixes may change: a .md file inside the vault, outside inbox/, archive/ and dot folders.
const isNotePath = (p) => typeof p === 'string' && p.endsWith('.md') && p.split('/').every((s) => isName(s) && !s.startsWith('.')) && !/^(inbox|archive)\//.test(p);

// The row index of the closing --- of the note's front matter, or null when it has none. A broken block is refused:
// it is reported and never touched.
function frontEnd(rows, path) {
  const fm = frontMatter(rows);
  if (fm && !fm.ok) throw new Error(`${path}: its front matter is broken, so it stays as it is`);
  return fm && fm.end;
}

// The vault path, once its folder resolves inside the vault: a symlinked folder could lead a change out of it.
function inside(vault, rel) {
  const path = join(vault, rel);
  const root = realpathSync(vault);
  const dir = realpathSync(dirname(path));
  if (dir !== root && !dir.startsWith(root + sep)) throw new Error(`${rel} is outside the vault`);
  return path;
}

// Changes rows inside the front matter only, so the rest of the note stays byte for byte: add a row at its end (a new
// block at the top when the note has none), turn the rows of from into those of to, or remove the last row equal to remove.
function editFront(text, path, { add, from, to, remove }) {
  const rows = text.split('\n');
  const eol = (rows[0] ?? '').endsWith('\r') ? '\r' : '';
  const end = frontEnd(rows, path);
  // The row of the closing --- after the change.
  let want;
  if (add !== undefined) {
    if (end === null) rows.unshift(`---${eol}`, `${add}${eol}`, `---${eol}`);
    else rows.splice(end, 0, `${add}${eol}`);
    want = end === null ? 2 : end + 1;
  } else if (end === null) {
    throw new Error(`${path} has no front matter`);
  } else if (remove !== undefined) {
    const k = rows.slice(0, end).map(plain).lastIndexOf(remove);
    if (k < 1) throw new Error(`${path}: ${JSON.stringify(remove)} is no longer in its front matter`);
    rows.splice(k, 1);
    want = end - 1;
  } else {
    const a = from.split('\n');
    const b = to.split('\n');
    const k = rows.findIndex((_, i) => i > 0 && i + a.length <= end && a.every((x, j) => plain(rows[i + j]) === x));
    if (!from.trim() || k < 0) throw new Error(`${path}: ${JSON.stringify(from)} is no longer in its front matter`);
    rows.splice(k, a.length, ...b.map((x) => `${x}${eol}`));
    want = end - a.length + b.length;
  }
  // A change that would close, move or break the block, such as one from a Done line edited to hold a --- row, is refused.
  const fm = frontMatter(rows);
  if (!fm?.ok || fm.end !== want) throw new Error(`${path}: the change would break its front matter, so it stays as it is`);
  return rows.join('\n');
}

// Makes one change of a finding and returns its Done line. A move goes to archive/<date>/ and never over a file there.
function doChange(vault, id, c, date) {
  const q = JSON.stringify;
  if (c.op === 'move') {
    const folder = inboxFolder(c.from);
    if (folder === undefined) throw new Error(`${c.from} is not a file in inbox/ or one of its folders`);
    const src = inside(vault, c.from);
    if (!lstatSync(src).isFile()) throw new Error(`${c.from} is not a file in inbox/ or one of its folders`);
    // The day's archive folder must resolve inside the vault too: a symlinked archive/ would carry the file out.
    mkdirSync(inside(vault, `archive/${date}`), { recursive: true });
    inside(vault, `archive/${date}/${basename(src)}`);
    const dir = archiveDir(vault, date, folder);
    mkdirSync(dir, { recursive: true });
    inside(vault, `${relative(vault, dir)}/${basename(src)}`);
    return `- Done ${id}: moved ${q(c.from)} to ${q(relative(vault, moveInto(src, dir)).split(sep).join('/'))}`;
  }
  if (!isNotePath(c.path)) throw new Error(`${c.path} is not a note path`);
  inside(vault, c.path);
  let added = c.line;
  update(vault, c.path, null, (text) => {
    if (text === null) throw new Error(`${c.path} is missing`);
    if (c.op === 'change') return editFront(text, c.path, { from: c.from, to: c.to });
    if (frontEnd(text.split('\n'), c.path) === null) added = `---\n${c.line}\n---`;
    return editFront(text, c.path, { add: c.line });
  });
  return c.op === 'add' ? `- Done ${id}: added ${q(added)} to ${q(c.path)}` : `- Done ${id}: changed ${q(c.from)} to ${q(c.to)} in ${q(c.path)}`;
}

// The change that adds the lines under `### Health` of the first `## Review` of the day's note.
const healthChange = (date, lines) => (text) => addLines(`daily/${date}.md`, text, ['## Review', '### Health'], lines);

// Throws when the lines could not be recorded, before any change is made that a record must follow.
function canRecord(vault, date, lines) {
  healthChange(date, lines)(readNote(join(vault, 'daily', `${date}.md`), `daily/${date}.md`) ?? `# ${date}\n`);
}

function record(vault, date, lines) {
  update(vault, `daily/${date}.md`, `# ${date}\n`, healthChange(date, lines));
}

// The Health step of the daily run: the check, the two fixes that need no yes, and the lines of `### Health`.
// A fix that fails is reported in the block and the run goes on.
// shortcut: the Done lines reach the daily note with the review, after the fixes; a review that then fails to write
// leaves them only in the run's output, printed as each fix is made. Write them first if runs fail there.
function health(vault, config, date, filed) {
  const r = check(vault, config, { date, filed });
  const done = [];
  const failed = [];
  const counts = { ...r.counts };
  let moves = 0;
  for (const f of r.findings.filter((x) => x.fix === 'auto')) {
    try {
      for (const c of f.change) {
        done.push(doChange(vault, f.id, c, date));
        console.log(`health: ${done.at(-1).slice(2)}`);
        if (c.op === 'move') moves++;
      }
      counts[f.check]--;
    } catch (e) {
      failed.push(`${f.id} (${e.message})`);
    }
  }
  const was = (c) => r.previous[c] ?? 0;
  const moved = Object.entries(counts).filter(([c, n]) => n !== was(c)).map(([c, n]) => `${c} ${n} (was ${was(c)})`);
  const asks = r.findings.filter((f) => f.ask);
  const copies = r.findings.filter((f) => f.check === 'conflict-copy');
  const shown = r.cadence === 'daily' ? asks.slice(0, 3) : asks;
  const left = r.inbox - moves;
  const end = `<!-- health ${JSON.stringify({ counts })} -->`;
  if (!done.length && !failed.length && !moved.length && !asks.length && !copies.length && !r.streaks.length && !r.unreadable.length) {
    return [`- Ok: ${r.notes.toLocaleString('en-US')} notes checked, ${left ? `inbox ${left} files` : 'inbox empty'}, nothing for you.`, end];
  }
  const pack = (h) => `## ${h.heading} (${h.packs.length ? `${h.packs.join(', ')} pack` : 'core'})`;
  return [
    ...(moved.length ? [`- Moved: ${moved.join(', ')}.`] : []),
    ...done,
    ...failed.map((f) => `- Not fixed: ${f}.`),
    ...shown.map((f) => `- Ask ${f.id}: ${f.ask} Answer "${f.id} yes" or "${f.id} no".`),
    ...(asks.length > shown.length ? [`- ${asks.length - shown.length} more questions wait for the first run of the week.`] : []),
    // A control character in a name would split the line, and a split row could pose as an answer or a record.
    ...copies.map((f) => `- Conflict copy: ${f.path}, a second version of ${f.detail}; merge them by hand.`.replace(/[\0-\x1f\x7f]/g, '?')),
    ...r.streaks.map((s) => `- ${s.check} found something on 4 runs in a row${s.headings.length ? `; its lines sit under ${s.headings.map(pack).join(', ')}` : ''}.`),
    ...(r.unreadable.length || r.notChecked.length ? [`- Not checked: ${[...r.unreadable, ...r.notChecked].join('; ')}.`] : []),
    end,
  ];
}

// Records the user's answer to an open question under today's `### Health`; a yes makes the finding's change first.
function answer(vault, config, id, value, date) {
  const found = check(vault, config, { date, all: true }).findings.filter((x) => x.id === id);
  if (found.length > 1) throw new Error(`${id} names ${found.length} findings and cannot be answered`);
  const f = found[0];
  if (!f?.ask) throw new Error(`${id} is no open question`);
  // The answer is recorded once its change is made; a change that stops halfway records only the steps made, with
  // their undo data, and the question stays open.
  canRecord(vault, date, [`- ${id}: ${value}`]);
  const done = [];
  try {
    // Each Done line is printed as soon as its change is made, so a record that then fails still leaves the undo data.
    for (const c of value === 'yes' ? f.change : []) {
      done.push(doChange(vault, id, c, date));
      console.log(done.at(-1).slice(2));
    }
  } catch (e) {
    if (done.length) record(vault, date, done);
    throw e;
  }
  record(vault, date, [`- ${id}: ${value}`, ...done]);
  return [`recorded ${id}: ${value} in daily/${date}.md`];
}

// Reverses each change with the id, newest first, from the Done lines of the daily notes, and records the answer no so
// the change is not made again. A step whose text changed since is refused and reported; the other steps still run.
function undo(vault, id, date) {
  const steps = [];
  for (const name of readdirSync(join(vault, 'daily')).filter((n) => /^\d{4}-\d{2}-\d{2}\.md$/.test(n)).sort()) {
    for (const r of healthRows((readNote(join(vault, 'daily', name), `daily/${name}`) ?? '').split(/\r?\n/))) {
      const m = r.match(DONE);
      if (m?.[1] !== id) continue;
      try {
        steps.push(m.slice(2).map((x) => (x === undefined ? x : JSON.parse(x))));
      } catch {
        throw new Error(`daily/${name}: a Done line of ${id} does not parse: ${JSON.stringify(r)}`);
      }
    }
  }
  if (!steps.length) throw new Error(`no change with the id ${id} in daily/`);
  canRecord(vault, date, [`- ${id}: no`]);
  const out = [];
  const failed = [];
  for (const [movedFrom, movedTo, line, addedTo, from, to, changedIn] of steps.reverse()) {
    try {
      if (movedFrom !== undefined) {
        // archive/<date>/[<folder>[-<n>]/]<name> goes back to inbox/[<folder>/]<name>, the folder made again when it is gone.
        const folder = inboxFolder(movedFrom);
        const [dir, day, ...rest] = movedTo.split('/');
        const sub = folder === null ? rest.length === 1 : rest.length === 2 && (rest[0] === folder || (rest[0].startsWith(`${folder}-`) && /^\d+$/.test(rest[0].slice(folder.length + 1))));
        // The archived name is the file's own, or that name with the -<n> moveInto gives a taken one.
        const stem = basename(movedFrom, extname(movedFrom));
        const last = rest.at(-1) ?? '';
        const same = last === basename(movedFrom) || (last.startsWith(`${stem}-`) && last.endsWith(extname(movedFrom)) && /^\d+$/.test(last.slice(stem.length + 1, last.length - extname(movedFrom).length)));
        if (folder === undefined || dir !== 'archive' || !isDate(day) || !sub || !same || !rest.every(isName)) throw new Error(`${movedTo} is no archived inbox file`);
        const src = inside(vault, movedTo);
        if (!lstatSync(src).isFile()) throw new Error(`${movedTo} is not a file`);
        if (folder) mkdirSync(inside(vault, `inbox/${folder}`), { recursive: true });
        const back = dirname(inside(vault, movedFrom));
        out.push(`moved ${movedTo} back to ${relative(vault, moveInto(src, back, basename(movedFrom))).split(sep).join('/')}`);
        continue;
      }
      const path = addedTo ?? changedIn;
      if (!isNotePath(path)) throw new Error(`${path} is not a note path`);
      inside(vault, path);
      update(vault, path, null, (text) => {
        if (text === null) throw new Error(`${path} is missing`);
        if (changedIn !== undefined) return editFront(text, path, { from: to, to: from });
        const block = line.split('\n');
        if (block.length === 1) return editFront(text, path, { remove: line });
        // A block the fix created goes as a whole, while it is still the front matter and holds only the added row.
        const rows = text.split('\n');
        const created = block.length === 3 && block[0] === '---' && block[2] === '---' && !block[1].includes('---');
        if (!created || frontEnd(rows, path) !== 2 || !block.every((b, k) => plain(rows[k] ?? '') === b)) throw new Error(`${path}: the front matter it added changed`);
        return rows.slice(3).join('\n');
      });
      out.push(`reversed in ${path}`);
    } catch (e) {
      failed.push(e.message);
    }
  }
  if (out.length) record(vault, date, [`- ${id}: no`]);
  if (failed.length) throw new Error(`${out.length ? `${out.join('; ')}; but ` : ''}not reversed: ${failed.join('; ')}`);
  return [...out, `recorded ${id}: no in daily/${date}.md`];
}

function main([command, arg, value, ...rest]) {
  const usage = 'usage: daily.mjs apply|weekly <plan.json> | daily.mjs duplicates | daily.mjs transcripts | daily.mjs answer <id> yes|no | daily.mjs undo <id>';
  if (rest.length) throw new Error(usage);
  if (command === 'duplicates' && arg === undefined) return duplicates(configuredVault());
  if (command === 'transcripts' && arg === undefined) return transcripts(configuredVault());
  if (command === 'answer' && ID.test(arg ?? '') && ['yes', 'no'].includes(value)) return answer(configuredVault(), loadConfig(), arg, value, localDate());
  if (command === 'undo' && ID.test(arg ?? '') && value === undefined) return undo(configuredVault(), arg, localDate());
  if (!['apply', 'weekly'].includes(command) || !arg || value !== undefined) throw new Error(usage);
  const planFile = arg;
  let raw;
  try {
    raw = JSON.parse(readFileSync(planFile, 'utf8'));
  } catch (e) {
    throw new Error(`${planFile}: ${e.message}`);
  }
  const vault = configuredVault();
  const config = loadConfig();
  const all = packs();
  const active = config.templates.flatMap((id) => all.filter((p) => p.id === id));
  const date = localDate();
  if (command === 'weekly' && (!raw || typeof raw !== 'object' || Object.keys(raw).join() !== 'weekly' || !Array.isArray(raw.weekly))) {
    throw new Error('a weekly plan holds only the key "weekly", a list of lines');
  }
  const plan = checkPlan(vault, raw, active, config.people);
  const name = `daily/${date}.md`;
  if (command === 'weekly') {
    weekly(vault, name, date, plan.weekly);
    return [];
  }
  // The section limit is checked before any file moves; apply() adds no weekly status lines, so the check holds after it.
  if (plan.weekly) weeklyChange(name, plan.weekly)(readNote(join(vault, name), name) ?? `# ${date}\n`);
  // The review is appended at the end, where a code fence that never closes would hide its Health block from later runs.
  if (fenced((readNote(join(vault, name), name) ?? '').split('\n'))) throw new Error(`${name} ends inside a code fence that never closes; close it and run again`);
  apply(vault, plan.files, date);
  if (plan.weekly) weekly(vault, name, date, plan.weekly);
  const healthLines = health(vault, config, date, plan.files.map((f) => f.file));
  const body = review(vault, date, active, plan, healthLines);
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
