#!/usr/bin/env node
// The brain's hygiene check: finds decay in the vault without a model and changes nothing.
//   node scripts/health.mjs   check the configured vault; print the result as one JSON line, one summary line, then one line
//                             per optional tool of tools.json, present or missing, as information only
// The daily run (scripts/daily.mjs) runs the same check, makes the two fixes that need no yes and writes `### Health`.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inboxFiles, readRules } from './rules.mjs';
import { tools } from './tools.mjs';
import { DUE, homeDir, isDate, levels, loadConfig, localDate, packs, templatesDir, uncomment } from './vault.mjs';

const THRESHOLDS = { inboxDays: 7, staleProjectDays: 90, undatedTaskDays: 90, overdueTaskDays: 30, quietPersonDays: 180, noteLines: 1000 };
const DAILY = ['inbox-processed', 'inbox-old', 'conflict-copy', 'front-matter-broken', 'front-matter-missing', 'front-matter-value', 'duplicate', 'alias-twice', 'person-unknown', 'links', 'line-pattern'];
const WEEKLY = ['link-unresolved', 'orphan', 'project-stale', 'task-undated', 'task-overdue', 'task-twice', 'note-long'];
const MONTHLY = ['person-quiet'];
// The files the daily run reads in inbox/ and its folders; other dot files (.DS_Store) are not the user's.
const INGEST = /\.(eml|msg|txt|md|json)$/i;
const ANSWER = /^- (H-[0-9a-f]{8}): (yes|no)\s*$/;
const RECORD = /^<!-- health (\{.*\}) -->\s*$/;
// The marker a sync tool puts before the extension of a conflict copy: Syncthing's `.sync-conflict-<date>-<time>-<device>`, and
// ` (<user>'s conflicted copy <date>)` of Dropbox and Nextcloud and ` (Conflicted copy <device> <time>)` of Obsidian Sync, whose
// device name may hold one pair of parentheses, each with a counter such as ` (1)` after it. Without it, the name is the note
// the copy belongs to.
export const CONFLICT = /(\.sync-conflict-[^./]*| \((?:[^()/]|\([^()/]*\))*conflicted copy(?:[^()/]|\([^()/]*\))*\)(?: \(\d+\))?)(?=\.[^./]*$|$)/i;

// A glob over vault paths: * and ? within one folder, ** across folders.
const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m])}$`);
const findingId = (check, path, detail) => `H-${createHash('sha256').update(`${check}\0${path}\0${detail}`).digest('hex').slice(0, 8)}`;
// The days are capped at 100,000 (about 270 years), so a huge threshold means never instead of an invalid date.
const minus = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) - Math.min(days, 1e5) * 864e5).toISOString().slice(0, 10);
// Letters and digits of any script, lowercase and without accents; a name of none of them matches nothing.
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const unquote = (s) => {
  const t = s.trim();
  if (/^"(?:[^"\\]|\\.)*"$/.test(t)) {
    try {
      return JSON.parse(t);
    } catch {
      // A YAML escape JSON does not know: the text between the quotes.
    }
  }
  if (/^'(?:[^']|'')*'$/.test(t)) return t.slice(1, -1).replaceAll("''", "'");
  return t.replace(/^"(.*)"$/, '$1');
};
// A front matter row's comment with one blank before it, so a changed row keeps it; '' without one.
const comment = (raw) => {
  const v = raw.slice(raw.indexOf(':') + 1).trim();
  const c = v.slice(uncomment(v).length).trim();
  return c && ` ${c}`;
};
// A person or note as written in a field: [[name|shown]] or a plain name.
const target = (s) => unquote(s).replace(/^\[\[([^\]|#]*)[^\]]*\]\]$/, '$1').trim();
// A front matter row for a key and value; a value YAML would misread, such as a number, true or null, is quoted.
const row = (key, value) => `${key}: ${/^\w[\w .-]*$/.test(value) && !/^([\d.]+|true|false|null|yes|no|on|off)$/i.test(value) ? value : JSON.stringify(value)}`;

// A [[link]] with a target. Front matter holds it quoted, as "[[name]]": YAML reads it unquoted as a nested list.
const LINK = /\[\[[^[\]]+\]\]/g;
// The text with each quoted string as \x01 and each link as \x02, so what stays shows its YAML structure. A quote opens at
// the start or after a blank, [, {, comma or colon.
const shape = (s) => s.replace(/(^|[\s[{,:])(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')/g, '$1\x01').replace(LINK, '\x02');
// A flow list's items, split at the commas outside [[links]] and outside a quote that opens an item.
function flowItems(s) {
  const out = [];
  for (let i = 0; ; i++) {
    const item = s.slice(i).match(/^\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')?(?:\[\[[^[\]]*\]\]|[^,])*/)[0];
    out.push(item);
    i += item.length;
    if (i >= s.length) return out;
  }
}
// A scalar or list item, quoted when it holds an unquoted link. undefined when quoting would change its type: a map, a
// nested list, a tag, an anchor or an alias around the link.
function quoteUnit(s) {
  const t = s.trim();
  const b = shape(t);
  if (/^["']/.test(t) || !b.includes('\x02')) return s;
  if (/:(\s|$)|^[-?](\s|$)|^[&*![{]/.test(b)) return undefined;
  return s.replace(t, () => JSON.stringify(t));
}
// A value with its links quoted: a flow list item by item, else the value as one scalar. So [[a]] is a link, [[[a]]] a list
// of one, and [[a]], [[b]] the list of two its writer meant.
function quoteValue(v) {
  const t = v.trim();
  const b = shape(t);
  if (!b.includes('\x02')) return v;
  const list = /^\[.*\]$/.test(b);
  if (list && /[[\]{}]/.test(b.slice(1, -1))) return undefined;
  const inner = list ? t.slice(1, -1) : /^\x02(\s*,\s*\x02)+$/.test(b) ? t : null;
  if (inner === null) return quoteUnit(v);
  const items = flowItems(inner).map(quoteUnit);
  return items.includes(undefined) ? undefined : v.replace(t, () => `[${items.join(',')}]`);
}
// A front matter row with its value's links quoted; its key or "- ", its comment and other rows stay as they are.
function quoteRow(r) {
  const m = r.match(/^(\s*-\s+|[^\s#:-][^:]*?:\s+)(.*)$/);
  if (!m) return r;
  const v = uncomment(m[2]);
  const q = quoteValue(v);
  return q === undefined ? undefined : `${m[1]}${q}${m[2].slice(v.length)}`;
}

// The front matter block: null without one, { ok: false } when it never closes or holds a row that is no key, list
// item under a list key, comment or blank (a --- rule at the top of a note, an indented continuation, say), else its keys.
// A key is any text up to ": ". A key's value, without its YAML comment, is a string, or a list for [a, "b"] and for the
// "- item" rows under an empty key. raw holds each key's rows (the key row, and a block list's items with the comments and
// blanks among them), indent the indentation of its first item. A continuation row is refused: a change of one row would drop it.
export function frontMatter(rows) {
  if (rows[0]?.replace(/\r$/, '') !== '---') return null;
  const end = rows.findIndex((r, k) => k > 0 && r.replace(/\r$/, '') === '---');
  if (end < 0) return { ok: false };
  const keys = {};
  const raw = {};
  const indent = {};
  let key = null;
  for (const r of rows.slice(1, end).map((x) => x.replace(/\r$/, ''))) {
    const kv = r.match(/^([^\s#:-][^:]*?):(?:\s+(.*))?$/);
    if (kv) {
      key = kv[1];
      raw[key] = r;
      const v = uncomment((kv[2] ?? '').trim());
      keys[key] = /^\[.*\]$/.test(v) ? (v.slice(1, -1).match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+/g) ?? []).map(unquote).filter(Boolean) : v === '' ? [] : unquote(v);
      continue;
    }
    const block = key && Array.isArray(keys[key]) && !/^\[/.test(raw[key].slice(key.length + 1).trim());
    if (/^\s*(#.*)?$/.test(r)) {
      if (block) raw[key] += `\n${r}`;
      continue;
    }
    const item = r.match(/^(\s*)-\s+(.*)$/);
    if (!item || !block) return { ok: false };
    keys[key].push(unquote(uncomment(item[2])));
    indent[key] ??= item[1];
    raw[key] += `\n${r}`;
  }
  return { ok: true, end, keys, raw, indent };
}

// A note a merge folded into another: left out of the checks that would ask about it again.
const merged = (n) => n.fm?.keys?.merged_into !== undefined;
const asList = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

// The front matter fields of templates/core.md: the keys every note needs, and per field the folder it belongs to,
// its listed values or that it holds a date.
function coreFields() {
  const text = readFileSync(join(templatesDir, 'core.md'), 'utf8');
  const fields = [];
  for (const [, name, where, values] of text.matchAll(/^\| `(\w+)` \| front matter, ([^|]+?) \| ([^|]+) \|$/gm)) {
    const folder = where === 'every note' ? null : where.startsWith('project') ? 'projects' : where.startsWith('person') ? 'people' : undefined;
    const list = /^(`[^`]+`(, )?)+$/.test(values.trim()) ? [...values.matchAll(/`([^`]+)`/g)].map((m) => m[1]) : null;
    fields.push({ name, folder, every: where === 'every note', date: list?.join() === 'YYYY-MM-DD', list: list?.join() === 'YYYY-MM-DD' ? null : list });
  }
  return fields;
}

// Every file in the vault as a path relative to it, and its notes: .md files outside inbox/ and archive/.
// Dot entries and symlinks are left out; an unreadable folder or note is reported as not checked.
function walk(vault, notChecked) {
  const files = [];
  const notes = [];
  const rec = (dir) => {
    let entries;
    try {
      entries = readdirSync(join(vault, dir), { withFileTypes: true });
    } catch (e) {
      notChecked.push(`${dir || '.'} (${e.code ?? e.message})`);
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const path = dir ? `${dir}/${e.name}` : e.name;
      if (e.isDirectory()) rec(path);
      else if (e.isFile()) files.push(path);
    }
  };
  rec('');
  for (const path of files.filter((p) => p.endsWith('.md') && !/^(inbox|archive)\//.test(p)).sort()) {
    try {
      const text = readFileSync(join(vault, path), 'utf8');
      const rows = text.split('\n');
      if (text.endsWith('\n')) rows.pop();
      const slash = path.lastIndexOf('/');
      notes.push({ path, folder: slash < 0 ? '' : path.slice(0, path.indexOf('/')), name: path.slice(slash + 1, -3), text, rows, fm: frontMatter(rows), mtime: statSync(join(vault, path)).mtimeMs });
    } catch (e) {
      notChecked.push(`${path} (${e.code ?? e.message})`);
    }
  }
  return { files, notes };
}

// The rows of a daily note that sit under `### Health` of a `## Review`, outside fenced code: only these hold answers,
// records and undo data, so a filed line elsewhere cannot pose as one.
export function healthRows(rows) {
  const health = inHealth(rows);
  return rows.filter((_, k) => health[k]);
}
// Per row, whether it is one of healthRows.
function inHealth(rows) {
  const level = levels(rows);
  let review = false;
  let health = false;
  return rows.map((r, k) => {
    if (level[k] === null) return false;
    if (level[k] === 1 || level[k] === 2) review = r.trim() === '## Review';
    if (level[k] >= 1 && level[k] <= 3) health = review && r.trim() === '### Health';
    return level[k] === 0 && health;
  });
}
// A daily note whose Health block the runs read.
const dailyNote = (n) => n.folder === 'daily' && n.path.split('/').length === 2 && isDate(n.name);

// The daily notes' records of earlier runs and the user's answers, in date order.
function history(notes, date) {
  const records = [];
  const answers = {};
  for (const n of notes.filter((x) => dailyNote(x) && x.name <= date)) {
    for (const r of healthRows(n.rows).map((x) => x.replace(/\r$/, ''))) {
      const a = r.match(ANSWER);
      if (a) answers[a[1]] = answers[a[1]] === 'no' ? 'no' : a[2];
      const rec = r.match(RECORD);
      if (rec) {
        // A record the user edited out of shape counts as no record.
        try {
          const { counts } = JSON.parse(rec[1]);
          if (counts && typeof counts === 'object' && Object.values(counts).every(Number.isFinite)) records.push({ date: n.name, counts });
        } catch {}
      }
    }
  }
  return { records, answers };
}

// An inbox file is processed when a note already ends a line with its source, as the daily run writes it:
// `file <name> <date it last changed>`, where <name> is its path in inbox/, or its file name while no other inbox file has
// that name and date. Mails and session pointers have other sources and are left to the question. The file must have
// come into the inbox (its ctime: the link, copy and utimes of a save set it) before a note with the source last changed,
// so a later file under a reused name, such as a pasted <date>.md, is not taken for the one filed. notes holds each note's
// text outside a Health block, which names inbox files as they are and so could pose as a source. Every note counts, as a
// conflict copy of a daily note holds the block under another name.
// shortcut: a note edited after such a later file came in lets it pass, and a run stopped between two notes leaves a file
// half filed that the next plan files again before this check. Match per planned line if either happens.
function processed(notes, name, st, vault, unique) {
  if (/\.(eml|msg)$/i.test(name) || /[()]/.test(name)) return null;
  if (/\.json$/i.test(name)) {
    try {
      if (JSON.parse(readFileSync(join(vault, 'inbox', name), 'utf8'))?.session_id !== undefined) return null;
    } catch {
      // Not a pointer: a JSON file the user dropped in has a file source.
    }
  }
  const day = localDate(st.mtimeMs);
  const sources = [name.includes('/') && `file ${name} ${day}`, unique && `file ${basename(name)} ${day}`].filter(Boolean);
  return sources.find((s) => notes.some((n) => n.mtime > st.ctimeMs && n.text.includes(`(source: ${s})`))) ?? null;
}

// The aliases change that adds the names to the note: one row edit, or a new row or block when it has none.
function addAliases(note, names) {
  const have = new Set([note.name, ...asList(note.fm?.keys?.aliases)].map((n) => n.toLowerCase()));
  const fresh = [...new Set(names)].filter((n) => !have.has(n.toLowerCase()));
  if (!fresh.length) return [];
  const raw = note.fm?.raw?.aliases;
  const quoted = (ls) => `[${ls.map((n) => JSON.stringify(n)).join(', ')}]`;
  if (raw === undefined) return [{ op: 'add', path: note.path, line: `aliases: ${quoted(fresh)}` }];
  // A block list keeps its form and indentation: the new items follow the last one.
  if (Array.isArray(note.fm.keys.aliases) && raw.includes('\n')) {
    return [{ op: 'change', path: note.path, from: raw, to: [raw, ...fresh.map((n) => `${note.fm.indent.aliases ?? '  '}- ${JSON.stringify(n)}`)].join('\n') }];
  }
  return [{ op: 'change', path: note.path, from: raw, to: `aliases: ${quoted([...asList(note.fm.keys.aliases), ...fresh])}${comment(raw)}` }];
}

// The check. config holds thresholds and templates; options: date (YYYY-MM-DD, today by default), all (run every
// check, whatever the cadence) and filed (the inbox paths this run filed and archived, whose names a source line may mean).
export function check(vault, config, { date = localDate(), all = false, filed = [] } = {}) {
  const t = { ...THRESHOLDS, ...config.thresholds };
  const on = new Set(config.templates);
  // unreadable: the entries a read failed on; notChecked adds the checks this run leaves out.
  const unreadable = [];
  const notChecked = [];
  const { files, notes } = walk(vault, unreadable);
  const { records, answers } = history(notes, date);
  const monday = minus(date, (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7);
  const cadence = all ? 'monthly' : !records.some((r) => r.date >= `${date.slice(0, 8)}01`) ? 'monthly' : !records.some((r) => r.date >= monday) ? 'weekly' : 'daily';
  const run = [...DAILY, ...(cadence === 'daily' ? [] : WEEKLY), ...(cadence === 'monthly' ? MONTHLY : [])];
  if (cadence === 'daily') notChecked.push('weekly checks (on the first run of the week)');
  if (cadence !== 'monthly') notChecked.push('monthly checks (on the first run of the month)');
  const findings = [];
  const find = (check, path, detail, more = {}) => findings.push({ id: findingId(check, path, detail), check, path, detail, ...more });
  const counts = Object.fromEntries(run.map((c) => [c, 0]));

  // Inbox: the files the screen and the daily run read, processed ones first.
  const inbox = new Map();
  let listed = [];
  try {
    listed = inboxFiles(vault);
  } catch (e) {
    unreadable.push(`inbox (${e.code ?? e.message})`);
  }
  for (const name of listed) {
    if (basename(name).startsWith('.') && !INGEST.test(name)) continue;
    try {
      inbox.set(name, lstatSync(join(vault, 'inbox', name)));
    } catch (e) {
      unreadable.push(`inbox/${name} (${e.code ?? e.message})`);
    }
  }
  const key = (name, st) => `${basename(name)}\0${localDate(st.mtimeMs)}`;
  const shared = new Map();
  const sourced = notes.map((n) => {
    const health = inHealth(n.rows);
    return { mtime: n.mtime, text: health.includes(true) ? n.rows.filter((_, k) => !health[k]).join('\n') : n.text };
  });
  const taken = new Set(filed.map((f) => basename(f)));
  for (const [name, st] of inbox) shared.set(key(name, st), (shared.get(key(name, st)) ?? 0) + 1);
  // A conflict copy and the file it copies are the user's to merge: the conflict check below names the copy, and no fix or
  // question archives either.
  const held = new Set([...inbox.keys()].filter((n) => CONFLICT.test(basename(n))).map((n) => n.replace(CONFLICT, '')));
  for (const [name, st] of [...inbox].filter(([n]) => !CONFLICT.test(basename(n)) && !held.has(n)).sort(([a], [b]) => a.localeCompare(b))) {
    const change = [{ op: 'move', from: `inbox/${name}` }];
    const source = processed(sourced, name, st, vault, shared.get(key(name, st)) === 1 && !taken.has(basename(name)));
    if (source) find('inbox-processed', `inbox/${name}`, source, { fix: 'auto', change });
    else if (localDate(st.mtimeMs) < minus(date, t.inboxDays)) {
      find('inbox-old', `inbox/${name}`, localDate(st.mtimeMs), { ask: `Archive inbox/${name}, unchanged since ${localDate(st.mtimeMs)}?`, change });
    }
  }

  // Sync conflict copies, with the note each belongs to; archive/ and the files a rule kept out are not the user's notes.
  // The listed inbox files hold dot files walk() and the inbox map leave out.
  const named = new Set([...files, ...listed.map((n) => `inbox/${n}`)]);
  for (const path of [...named].filter((p) => !/^(archive|inbox\/skipped)\//i.test(p) && CONFLICT.test(basename(p))).sort()) {
    find('conflict-copy', path, path.replace(CONFLICT, ''));
  }

  // Front matter.
  const fields = coreFields();
  // A project note: projects/<name>.md, or projects/<name>/<name>.md of a folder project.
  const projectNote = (n) => /^projects\/([^/]+)(?:\/\1)?\.md$/.test(n.path.normalize('NFC'));
  for (const n of notes.filter((x) => x.fm)) {
    if (!n.fm.ok) {
      find('front-matter-broken', n.path, '');
      continue;
    }
    for (const f of fields.filter((x) => x.every && !(x.name in n.fm.keys))) {
      // The two keys the note itself gives: the date of a daily note at the top of daily/, and a project note's name.
      const own = f.name === 'date' && dailyNote(n) ? n.name : f.name === 'project' && projectNote(n) ? n.name : null;
      find('front-matter-missing', n.path, f.name, own === null ? {} : { fix: 'auto', change: [{ op: 'add', path: n.path, line: row(f.name, own) }] });
    }
    const valued = fields.filter((x) => (x.list || x.date) && (x.every || x.folder === n.folder));
    for (const f of valued.filter((x) => x.name in n.fm.keys)) {
      const v = n.fm.keys[f.name];
      // An empty value or a list is outside a list of single values, and no case fix makes it fit.
      if (typeof v !== 'string') {
        find('front-matter-value', n.path, n.fm.raw[f.name]);
        continue;
      }
      if (f.date ? isDate(v) : f.list.includes(v)) continue;
      const fixed = f.list?.find((x) => x.toLowerCase() === v.toLowerCase());
      const to = fixed && `${f.name}: ${fixed}${comment(n.fm.raw[f.name])}`;
      find('front-matter-value', n.path, `${f.name}: ${v}`, fixed ? { ask: `Change "${n.fm.raw[f.name]}" to "${to}" in ${n.path}?`, change: [{ op: 'change', path: n.path, from: n.fm.raw[f.name], to }] } : {});
    }
    // An unquoted [[link]], outside the keys above: quoting would not make their values fit. The Ask line names no link,
    // so the Health block adds none; a key holding a bracket gets no Ask.
    for (const [k, raw] of Object.entries(n.fm.raw).filter(([k]) => !valued.some((x) => x.name === k))) {
      const from = raw.split('\n');
      const to = from.map(quoteRow);
      if (to.every((r, i) => r === from[i])) continue;
      const ask = { ask: `Quote the links in ${k} of ${n.path}, so Obsidian shows them as links?`, change: [{ op: 'change', path: n.path, from: raw, to: to.join('\n') }] };
      find('front-matter-value', n.path, from.map((r) => r.trim()).filter(Boolean).join(' '), to.includes(undefined) || /[[\]]/.test(k) ? {} : ask);
    }
  }

  // Duplicate people and projects, and aliases on two notes. People notes count in any folder of people/, such as
  // people/<group>/; of projects/, the project notes, flat or of a folder project.
  const names = (n) => [n.name, ...asList(n.fm?.keys?.aliases)];
  const entity = { people: () => true, projects: projectNote };
  // A merge links the kept note by name, or by its path while another note has that name, so the link names one note; null
  // when the target holds a character a [[link]] cannot carry.
  const linkTo = (n) => {
    const to = notes.filter((x) => x.name.toLowerCase() === n.name.toLowerCase()).length > 1 ? n.path.slice(0, -3) : n.name;
    return /[[\]#^|]/.test(to) ? null : to;
  };
  // A note whose front matter a change may touch: none, or a block that is not broken.
  const editable = (n) => n.fm === null || n.fm.ok;
  const mails = (n) => new Set(n.text.toLowerCase().match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? []);
  const pairs = new Set();
  for (const folder of ['people', 'projects']) {
    const group = notes.filter((n) => n.folder === folder && entity[folder](n) && !merged(n));
    for (const [i, a] of group.entries()) {
      for (const b of group.slice(i + 1)) {
        // The same name, or a name or alias of one among the other's, or a shared mail address.
        const ofB = new Set(names(b).map(norm).filter(Boolean));
        const shared = [...mails(a)].some((m) => mails(b).has(m));
        if (!names(a).map(norm).some((x) => ofB.has(x)) && !shared) continue;
        pairs.add(`${a.path}\0${b.path}`);
        const [kept, dup] = b.rows.length > a.rows.length ? [b, a] : [a, b];
        // The aliases first: a merge that stops after them still counts as a duplicate, so its question stays open.
        const link = linkTo(kept);
        const change = [...addAliases(kept, names(dup)), { op: 'add', path: dup.path, line: `merged_into: ${JSON.stringify(`[[${link}]]`)}` }];
        const ask = `Merge ${dup.path} into ${kept.path}? ${dup.path} gets merged_into and keeps its text; its names become aliases of ${kept.path}.`;
        // The duplicate's path, then the kept one's: a question whose direction changed gets a new id.
        find('duplicate', dup.path, kept.path, editable(a) && editable(b) && link !== null ? { ask, change } : {});
      }
    }
  }
  const holders = new Map();
  for (const n of notes.filter((x) => !merged(x))) for (const al of asList(n.fm?.keys?.aliases).filter((x) => norm(x))) holders.set(norm(al), [...(holders.get(norm(al)) ?? []), [n, al]]);
  for (const list of holders.values()) {
    for (const [i, [a, al]] of list.entries()) {
      for (const [b] of list.slice(i + 1)) if (a !== b && !pairs.has(`${a.path}\0${b.path}`) && !pairs.has(`${b.path}\0${a.path}`)) find('alias-twice', a.path, `${al} ${b.path}`);
    }
  }

  // A person in owe, wait or people with no person note, while the crm pack is on.
  if (on.has('crm')) {
    const people = notes.filter((n) => n.folder === 'people');
    const open = people.filter((n) => !merged(n) && editable(n));
    const known = new Set(people.flatMap((n) => names(n).map(norm)));
    const seen = new Set();
    for (const n of notes) {
      const persons = [...n.text.matchAll(/\[(?:owe|wait)::\s*((?:\[\[[^\]]*\]\]|[^\]])*)\]/g)].map((m) => target(m[1]));
      for (const p of [...persons, ...asList(n.fm?.keys?.people).map(target)]) {
        if (!norm(p) || known.has(norm(p)) || seen.has(norm(p))) continue;
        seen.add(norm(p));
        const first = norm(p.split(/\s+/)[0]);
        const guess = open.filter((x) => norm(x.name.split(/\s+/)[0]) === first);
        const change = guess.length === 1 ? addAliases(guess[0], [p]) : [];
        find('person-unknown', change.length ? guess[0].path : n.path, p, change.length ? { ask: `Add the alias "${p}" to ${guess[0].path}?`, change } : {});
      }
    }
  } else notChecked.push('people in owe, wait and people (crm pack off)');

  // Links: a [[target]] resolves to a vault file by name, with or without .md, or by path.
  const known = new Set(files.flatMap((f) => [f, f.replace(/\.md$/, ''), f.slice(f.lastIndexOf('/') + 1), f.slice(f.lastIndexOf('/') + 1).replace(/\.md$/, '')]).map((s) => s.toLowerCase()));
  const inbound = new Set();
  let unresolved = 0;
  for (const n of notes) {
    const seen = new Set();
    // Links in fenced or inline code are examples, not links, and those of the Health block are the undo data of its changes.
    const lv = levels(n.rows);
    const records = dailyNote(n) ? inHealth(n.rows) : [];
    const prose = n.rows.filter((_, k) => lv[k] !== null && !records[k]).join('\n').replace(/`[^`\n]*`/g, '');
    for (const [, raw] of prose.matchAll(/\[\[([^[\]|#^]*)[^[\]]*\]\]/g)) {
      const to = raw.trim().toLowerCase();
      if (!to) continue;
      if (!known.has(to)) {
        unresolved++;
        if (!seen.has(to) && run.includes('link-unresolved')) find('link-unresolved', n.path, raw.trim());
        seen.add(to);
      } else inbound.add(`${n.path}\0${to.slice(to.lastIndexOf('/') + 1).replace(/\.md$/, '')}`);
    }
    for (const [, url] of prose.matchAll(/\]\(<?([^)>]+)>?\)/g)) {
      let to = url.trim();
      try {
        to = decodeURIComponent(to);
      } catch {
        // A URL that does not decode is matched as written.
      }
      inbound.add(`${n.path}\0${to.slice(to.lastIndexOf('/') + 1).replace(/\.md$/, '').toLowerCase()}`);
    }
  }
  counts.links = unresolved;

  // The notes a rule's `Lines: <glob> <pattern>` names: each line after the front matter that is not blank must match the
  // pattern as a whole, trailing whitespace aside. A finding names the line by its number and the rule, never the line's text.
  let rules = [];
  try {
    if (existsSync(join(vault, 'rules.md'))) rules = readRules(vault);
  } catch (e) {
    unreadable.push(`rules.md (${e.code ?? e.message})`);
  }
  for (const { heading, lines } of rules) {
    for (const { glob, pattern } of lines) {
      let re;
      try {
        // Compiled alone first, so a pattern such as `a)|(.*` cannot close the anchoring group and match any line.
        new RegExp(pattern);
        re = new RegExp(`^(?:${pattern})$`);
      } catch {
        unreadable.push(`rules.md (the Lines pattern of rule "${heading}" is no regular expression)`);
        continue;
      }
      const named = globRe(glob);
      for (const n of notes.filter((x) => named.test(x.path))) {
        const from = n.fm?.ok ? n.fm.end + 1 : 0;
        for (const [k, r] of n.rows.entries()) {
          const text = r.trimEnd();
          if (k >= from && text && !re.test(text)) find('line-pattern', n.path, `line ${k + 1}, rule ${heading}`);
        }
      }
    }
  }

  // The day a note without dated lines began: its front matter date, else the day it last changed.
  const since = (n) => (isDate(n.fm?.keys?.date) && n.fm.keys.date <= date ? n.fm.keys.date : localDate(n.mtime));
  if (cadence !== 'daily') {
    // Orphans: the five oldest notes in these folders no other note links to.
    const linked = new Set([...inbound].flatMap((k) => {
      const [from, to] = k.split('\0');
      return notes.filter((n) => n.name.toLowerCase() === to && n.path !== from).map((n) => n.path);
    }));
    notes.filter((n) => ['people', 'projects', 'research', 'poc'].includes(n.folder) && !merged(n) && !linked.has(n.path))
      .sort((a, b) => a.mtime - b.mtime || a.path.localeCompare(b.path)).slice(0, 5).forEach((n) => find('orphan', n.path, ''));

    // Active projects with no dated line for staleProjectDays, in the project note or another note of its folder.
    for (const n of notes.filter((x) => projectNote(x) && !merged(x) && x.fm?.keys?.status === 'active')) {
      const own = n.path.split('/').length > 2 ? notes.filter((x) => x.path.startsWith(n.path.slice(0, n.path.lastIndexOf('/') + 1))) : [n];
      const dates = own.flatMap((x) => x.rows).filter((r) => /^\s*[-*+] /.test(r)).flatMap((r) => r.match(/\d{4}-\d{2}-\d{2}/g) ?? []).filter((d) => isDate(d) && d <= date);
      const last = dates.sort().at(-1) ?? since(n);
      if (last >= minus(date, t.staleProjectDays)) continue;
      find('project-stale', n.path, '', { ask: `Set status: paused in ${n.path}? It has no dated line since ${last}.`, change: [{ op: 'change', path: n.path, from: n.fm.raw.status, to: `status: paused${comment(n.fm.raw.status)}` }] });
    }

    // Open tasks: undated, overdue, twice. A ref names the item in a tracker or wiki: two lines with one ref are one task
    // whatever their text, and two lines with other refs are two tasks; a line without a ref matches by its text.
    const byRef = new Map(), byText = new Map(), unrefd = new Map();
    for (const n of notes) {
      const level = levels(n.rows);
      let heading = null;
      for (const [k, r] of n.rows.entries()) {
        if (level[k] === null) continue;
        if (level[k] === 2) heading = r.replace(/^#+\s+/, '').trim();
        const m = level[k] === 0 && r.match(/^\s*[-*+] \[[ /]\] (.*)/);
        if (!m) continue;
        const src = m[1].match(/\(source: ([^()]*)\)\s*$/);
        const own = m[1].replace(/\s*\(source: [^()]*\)\s*$/, '');
        const when = own.match(DUE);
        const due = when && (when[1] ?? when[2]);
        const text = own.replace(DUE, '').replace(/\[[\w-]+::\s*(?:\[\[[^\]]*\]\]|[^\]])*\]/g, '').replace(/\s+/g, ' ').trim();
        const more = { heading };
        if (due && due < minus(date, t.overdueTaskDays)) find('task-overdue', n.path, text, more);
        const since = src?.[1].match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? (n.folder === 'daily' && isDate(n.name) ? n.name : null);
        if (!due && since && since < minus(date, t.undatedTaskDays)) find('task-undated', n.path, text, more);
        const id = own.match(/\[ref::\s*([^\]]*?)\s*\]/)?.[1];
        // A bare id matches in any case; a URL keeps its path and query case, which name other pages.
        const ref = id && (URL.canParse(id) && id.includes('://') ? new URL(id).href : id.toLowerCase());
        const key = text.toLowerCase();
        const first = ref ? byRef.get(ref) : byText.get(key);
        const twice = first ?? (ref ? unrefd.get(key) : undefined);
        if (twice) find('task-twice', twice, `${text}${first && ref ? ` (ref ${id})` : ''} ${n.path}`, more);
        if (ref && !byRef.has(ref)) byRef.set(ref, n.path);
        if (!byText.has(key)) byText.set(key, n.path);
        if (!ref && !unrefd.has(key)) unrefd.set(key, n.path);
      }
    }

    for (const n of notes.filter((x) => x.rows.length > t.noteLines)) find('note-long', n.path, '');
  }

  if (cadence === 'monthly') {
    for (const n of notes.filter((x) => x.folder === 'people' && !merged(x))) {
      let inLog = false;
      const dates = [];
      for (const r of n.rows) {
        if (/^#{1,2}\s/.test(r)) inLog = /^## Log\s*$/.test(r);
        const d = inLog && r.match(/^\s*[-*+] (\d{4}-\d{2}-\d{2})/)?.[1];
        if (d && isDate(d) && d <= date) dates.push(d);
      }
      // The latest Log line counts; the note's date or last edit only when it has none.
      const last = dates.sort().at(-1) ?? since(n);
      if (last < minus(date, t.quietPersonDays)) find('person-quiet', n.path, '');
    }
  }

  // An answer no stops the fix and the question for good. A name with a control character gets neither: it would break
  // the line of the Health block that names it. Nor does a change to a conflict copy, which the user merges.
  const copy = (f) => [f.path, f.check === 'duplicate' && f.detail, ...(f.change ?? []).flatMap((c) => [c.path, c.op === 'move' && c.from])].some((p) => p && CONFLICT.test(basename(p)));
  for (const f of findings.filter((x) => answers[x.id] === 'no' || /[\0-\x1f\x7f]/.test(`${x.path}${x.detail}${x.ask ?? ''}`) || copy(x))) {
    delete f.fix;
    delete f.ask;
    if (answers[f.id] === 'no') f.answer = 'no';
  }
  // A finding answered no is the user's choice, so it counts for nothing and starts no streak.
  for (const f of findings) if (f.check !== 'links' && !f.answer) counts[f.check]++;

  // A check of lines under a heading (the task checks) that found something on this run and the three runs before it that
  // ran it, with the active packs whose `## Ingest` names the heading. A check of other things names no pack, so it gets no line.
  const active = packs().filter((p) => on.has(p.id)).map((p) => [p.id, readFileSync(join(templatesDir, `${p.id}.md`), 'utf8').split(/^## /m).find((s) => s.startsWith('Ingest')) ?? '']);
  const streaks = Object.keys(counts).filter((c) => counts[c] > 0 && records.filter((r) => r.counts[c] !== undefined).slice(-3).filter((r) => r.counts[c] > 0).length === 3)
    .map((c) => ({
      check: c,
      headings: [...new Set(findings.filter((f) => f.check === c && f.heading).map((f) => f.heading))]
        .map((h) => ({ heading: h, packs: active.filter(([, text]) => text.includes(`\`## ${h}\``)).map(([id]) => id) })),
    }))
    .filter((s) => s.headings.length);

  return { date, cadence, notes: notes.length, inbox: inbox.size, counts, unreadable: unreadable.map((s) => s.replace(/[\0-\x1f\x7f]/g, '?')), notChecked, previous: Object.assign({}, ...records.map((r) => r.counts)), streaks, findings };
}

const summary = (r) => `${r.notes} notes checked (${r.cadence}), ${r.findings.length} findings, ${r.findings.filter((f) => f.fix).length} fixes without a yes, ${r.findings.filter((f) => f.ask).length} questions.`;

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 2) throw new Error('usage: health.mjs');
    // Not configuredVault(): it creates what is missing, and the check writes nothing.
    const config = loadConfig();
    if (!config) throw new Error(`no config at ${join(homeDir(), 'config.json')}`);
    if (!existsSync(config.vault)) throw new Error(`the vault folder ${config.vault} is missing`);
    const r = check(config.vault, config);
    console.log(JSON.stringify(r));
    console.log(summary(r));
    for (const t of tools()) console.log(`Optional tool: ${t.name} ${t.present ? 'present' : `missing, install: ${t.install}`}`);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
