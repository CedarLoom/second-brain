#!/usr/bin/env node
// The brain's config and vault. One config folder ($SECOND_BRAIN_HOME) names exactly one vault.
//   node scripts/vault.mjs init --vault <path> [--offline]   write the config once, then create the vault; --offline also sets offline
//   node scripts/vault.mjs ensure [--online]     create what is missing of the configured vault, print its path; --online fails while offline is on
//   node scripts/vault.mjs offline <on|off>      switch off or on the web for the skills that use it
//   node scripts/vault.mjs templates [add|remove <id>]   list the template packs, or switch one on or off
//   node scripts/vault.mjs inbox <project|general> <file|folder>...   copy the files into inbox/<project>/ or inbox/general/, print each path
//   node scripts/vault.mjs inbox <project|general> --text   save standard input there as <date>.md, print its path
//   node scripts/vault.mjs exports   copy the files of the configured exports folder into the inbox, move them to its _done/
import { closeSync, constants, copyFileSync, existsSync, fchmodSync, fstatSync, futimesSync, linkSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// The group labels that stand for people while the config's people is "roles".
export const GROUPS = ['team', 'management', 'customer side', 'other org'];
export const DIRS = ['inbox', 'archive', 'projects', 'people', 'daily', 'research', 'poc'];
export const FILES = {
  'goals.md': '# Goals\n\nWhat you want to achieve at work, and who should see it.\n',
  'rules.md': '# Rules\n\nWhat may and may not go into this vault, under your employer\'s rules.\n\n## Employer rules\n\n## Your rules\n',
};

export function homeDir() {
  const home = process.env.SECOND_BRAIN_HOME || join(homedir(), '.config', 'second-brain');
  if (!isAbsolute(home)) throw new Error(`SECOND_BRAIN_HOME must be an absolute path: ${home}`);
  return home;
}

export const configPath = () => join(homeDir(), 'config.json');

// A session id goes into file names, so it may hold no path.
export const isSessionId = (id) => typeof id === 'string' && /^[\w.-]+$/.test(id) && !/^\.+$/.test(id);

// A host's folder, from its variable when set, else from the home folder.
function hostDir(variable, fallback) {
  const dir = process.env[variable];
  if (dir && !isAbsolute(dir)) throw new Error(`${variable} must be an absolute path: ${dir}`);
  return dir || join(homedir(), fallback);
}

// The transcript of a session whose host gave no path, where the host keeps it, or null. Names are compared whole, never as a pattern.
// Claude Code: <config>/projects/<folder>/<id>.jsonl. Codex: <home>/sessions/<y>/<m>/<d>/rollout-<time>-<id>.jsonl, or archived_sessions/.
export function findTranscript(host, id) {
  if (!isSessionId(id)) return null;
  // The entries of a folder that pass keep, as sorted paths. A folder that is not there, or that this user cannot read,
  // holds no transcript the daily run could read.
  const entries = (dir, keep) => {
    try {
      return readdirSync(dir, { withFileTypes: true }).filter(keep).map((e) => join(dir, e.name)).sort();
    } catch (e) {
      if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(e.code)) return [];
      throw e;
    }
  };
  const list = (dir) => entries(dir, (e) => e.isDirectory());
  const files = (dir, match) => entries(dir, (e) => e.isFile() && match(e.name));
  if (host === 'claude-code') {
    return list(join(hostDir('CLAUDE_CONFIG_DIR', '.claude'), 'projects')).flatMap((d) => files(d, (n) => n === `${id}.jsonl`))[0] ?? null;
  }
  if (host === 'codex') {
    const root = hostDir('CODEX_HOME', '.codex');
    const days = list(join(root, 'sessions')).flatMap(list).flatMap(list);
    const rollout = (n) => n.match(/^rollout-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-(.+)\.jsonl$/)?.[1] === id;
    return [...days, join(root, 'archived_sessions')].flatMap((d) => files(d, rollout))[0] ?? null;
  }
  return null;
}

// The local date of a time as YYYY-MM-DD, by default today.
export const localDate = (time = Date.now()) => new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// A real calendar date YYYY-MM-DD: 2026-02-30 is refused.
export const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);
// A due date in the Dataview format the plan writes, or in the Obsidian Tasks emoji format (the calendar emoji).
export const DUE = /\s*(?:\[due::\s*(\d{4}-\d{2}-\d{2})\]|\u{1F4C5}️?\s*(\d{4}-\d{2}-\d{2}))/u;
// The value without its YAML comment: a # at the start or after a blank, outside quotes, starts one. A quote opens only
// where a value or a flow list item starts; elsewhere it is plain text.
export const uncomment = (v) => {
  let q = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (q === '"' && c === '\\') i++;
    else if (q === "'" && c === "'" && v[i + 1] === "'") i++;
    else if (q) q = c === q ? null : q;
    else if ((c === '"' || c === "'") && /(^|[[,])\s*$/.test(v.slice(0, i))) q = c;
    else if (c === '#' && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i).trimEnd();
  }
  return v;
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

// Moves a regular file into the folder without overwriting anything there: a taken name gets -1, -2 and so on. Returns the new path.
// A hard link, or on a volume without them (exFAT, FAT) an exclusive copy, fails on a taken name where rename replaces it,
// so a concurrent move that takes the name first keeps its file. A failed removal of the source takes the new name back.
export function moveInto(src, dir, name = basename(src)) {
  const ext = extname(name);
  mkdirSync(dir, { recursive: true });
  let link = true;
  for (let n = 0; ; n++) {
    const dest = join(dir, n ? `${basename(name, ext)}-${n}${ext}` : name);
    try {
      if (link) linkSync(src, dest);
      else copyInto(src, dest);
    } catch (e) {
      if (e.code === 'EEXIST') continue;
      if (!link || (e.code !== 'ENOTSUP' && e.code !== 'EPERM')) throw e;
      link = false;
      n--;
      continue;
    }
    try {
      unlinkSync(src);
    } catch (e) {
      unlinkSync(dest);
      throw e;
    }
    return dest;
  }
}

// Copies the file to a name that must be free, with its modification time; a failed copy leaves no partial file.
function copyInto(src, dest) {
  copyFileSync(src, dest, constants.COPYFILE_EXCL);
  try {
    const { atime, mtime } = statSync(src);
    utimesSync(dest, atime, mtime);
  } catch (e) {
    unlinkSync(dest);
    throw e;
  }
}

const expand = (p) => (p === '~' || p.startsWith('~/') ? join(homedir(), p.slice(1)) : p);

// The path with symlinks resolved as far as it exists, so a link into ~/Documents counts as ~/Documents.
export function realPath(p) {
  const rest = [];
  for (let dir = p; ; ) {
    try {
      return join(realpathSync(dir), ...rest.reverse());
    } catch (e) {
      if (e.code !== 'ENOENT' || dir === dirname(dir)) throw e;
      // A dangling symlink: follow it to where its target would be.
      let target = null;
      try {
        target = readlinkSync(dir);
      } catch (err) {
        if (err.code !== 'ENOENT' && err.code !== 'EINVAL') throw err;
      }
      if (target !== null) {
        dir = resolve(dirname(dir), target);
        continue;
      }
      rest.push(relative(dirname(dir), dir));
      dir = dirname(dir);
    }
  }
}

// Returns the absolute path of the vault, or of the folder `what` names, or throws with the reason it is refused.
export function checkVaultPath(raw, what = 'vault') {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error(`the ${what} path must be a non-empty string`);
  const p = expand(raw.trim());
  if (!isAbsolute(p)) throw new Error(`the ${what} path must be absolute or start with ~/: ${raw}`);
  const vault = resolve(p);
  const up = relative(vault, homedir());
  if (!up.startsWith('..') && !isAbsolute(up)) throw new Error(`the ${what} must be a folder of its own, not your home folder or one above it: ${raw}`);
  if (process.platform === 'darwin') {
    // shortcut: compares case-insensitively as APFS does by default (~/documents is ~/Documents); a case-sensitive volume gets a needless refusal.
    const real = realPath(vault).toLowerCase();
    for (const name of ['Desktop', 'Documents']) {
      const blocked = realPath(join(homedir(), name)).toLowerCase();
      if (real === blocked || real.startsWith(blocked + sep)) {
        throw new Error(`the ${what} may not be under ~/${name}: macOS privacy protection blocks scheduled jobs there, so they could not read or write the ${what}`);
      }
    }
  }
  return vault;
}

export function loadConfig() {
  const file = configPath();
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw new Error(`${file}: ${e.message}`);
  }
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error(`${file}: must hold a JSON object`);
  const thresholds = config.thresholds ?? {};
  if (typeof thresholds !== 'object' || Array.isArray(thresholds)) throw new Error(`${file}: thresholds must be an object`);
  for (const [key, value] of Object.entries(thresholds)) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${file}: thresholds.${key} must be a number of 0 or more`);
  }
  const templates = config.templates === undefined ? [] : config.templates;
  if (!Array.isArray(templates) || !templates.every((t) => typeof t === 'string')) throw new Error(`${file}: templates must be a list of strings`);
  // Refused unless a boolean, so a typo never turns the web back on.
  if (config.offline !== undefined && typeof config.offline !== 'boolean') throw new Error(`${file}: offline must be true or false`);
  // Refused unless a known value, so a typo never turns names or the dashboard back on.
  const people = config.people === undefined ? 'names' : config.people;
  if (!['names', 'roles'].includes(people)) throw new Error(`${file}: people must be "names" or "roles"`);
  const dashboard = config.dashboard === undefined ? 'on' : config.dashboard;
  if (!['on', 'off'].includes(dashboard)) throw new Error(`${file}: dashboard must be "on" or "off"`);
  return { ...config, vault: checkVaultPath(config.vault), thresholds, templates, people, dashboard, sessions: checkSessions(config.sessions, file) };
}

// The exports folder, refused as a vault path is, and where it holds the vault or the config folder or lies in one:
// a topic folder could then be a vault folder, and its notes would move. Checked where it is used, so a bad value stops
// only the exports step.
function checkExports(raw, vault) {
  const dir = checkVaultPath(raw, 'exports folder');
  // Compared as the macOS check above compares, since the volume folds letter case there.
  const key = (p) => (process.platform === 'darwin' ? realPath(p).normalize('NFC').toLowerCase() : realPath(p));
  const [e, home, ...others] = [dir, homedir(), vault, homeDir()].map(key);
  // checkVaultPath compares the path as written, so a symlink to the home folder or to / passes it.
  const up = relative(e, home);
  if (!up.startsWith('..') && !isAbsolute(up)) throw new Error(`the exports folder must be a folder of its own, not your home folder or one above it: ${raw}`);
  if (others.some((o) => e === o || e.startsWith(o + sep) || o.startsWith(e + sep))) {
    throw new Error(`the exports folder may not hold the vault or the config folder, or lie in one: ${raw}`);
  }
  return dir;
}

// Which sessions leave a pointer: undefined for all, 'off' for none, or { allow } with the absolute folders they must run in.
// Anything else is refused, so a typo never turns pointers back on.
function checkSessions(sessions, file) {
  if (sessions === undefined || sessions === 'off') return sessions;
  const bad = new Error(`${file}: sessions must be "off" or {"allow": [<folders>]}, each folder absolute or starting with ~/`);
  if (!sessions || typeof sessions !== 'object' || Array.isArray(sessions) || Object.keys(sessions).join() !== 'allow' || !Array.isArray(sessions.allow)) throw bad;
  return {
    allow: sessions.allow.map((p) => {
      if (typeof p !== 'string' || !isAbsolute(expand(p))) throw bad;
      return resolve(expand(p));
    }),
  };
}

// Creates the missing folders and files; never overwrites one that exists.
// Only init creates the vault folder itself: a missing one may be moved or unmounted, and an empty copy would split the notes.
export function ensureVault(vault, createRoot = false) {
  if (!createRoot && !existsSync(vault)) {
    throw new Error(`the vault folder ${vault} is missing: it may be moved or on a drive that is not mounted. Fix the path in ${configPath()}, or run init with it to create an empty vault there`);
  }
  for (const dir of DIRS) mkdirSync(join(vault, dir), { recursive: true });
  for (const [name, text] of Object.entries(FILES)) {
    try {
      writeFileSync(join(vault, name), text, { flag: 'wx' });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  return vault;
}

export function init(rawVault, offline = false) {
  const vault = checkVaultPath(rawVault);
  const config = loadConfig();
  if (config && config.vault !== vault) {
    throw new Error(`${configPath()} already names the vault ${config.vault}; set SECOND_BRAIN_HOME to another folder for a second brain`);
  }
  // The vault first: a vault that cannot be created leaves no config behind that names it.
  ensureVault(vault, true);
  if (!config) {
    mkdirSync(homeDir(), { recursive: true });
    // offline in the same write, so no failed second write leaves the web on.
    writeFileSync(configPath(), JSON.stringify({ vault, thresholds: {}, templates: [], ...(offline && { offline: true }) }, null, 2) + '\n', { flag: 'wx' });
  } else if (offline) {
    updateConfig((raw) => {
      raw.offline = true;
    });
  }
  return vault;
}

// The configured vault, with what is missing created.
export function configuredVault() {
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}; run: node ${fileURLToPath(import.meta.url)} init --vault <path>`);
  return ensureVault(config.vault);
}

export const templatesDir = fileURLToPath(new URL('../templates/', import.meta.url));

// The pack files in templates/, each with the id, title, summary and setup of its front matter.
export function packs() {
  return readdirSync(templatesDir)
    .filter((f) => f.endsWith('.md') && f !== 'core.md')
    .sort()
    .map((f) => {
      const fm = readFileSync(join(templatesDir, f), 'utf8').match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
      const meta = Object.fromEntries([...fm.matchAll(/^([\w-]+):(.*)$/gm)].map(([, k, v]) => [k, v.trim()]));
      return { ...meta, id: f.slice(0, -3) };
    });
}

// Lists the packs, or switches one on (add) or off (remove) in the config. Other config keys keep their values.
export function templates(action, id) {
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}; set up the vault first`);
  const on = config.templates;
  if (!action) return packs().map((p) => `${p.id}\t${p.title}\t${on.includes(p.id) ? 'on' : 'off'}\t${p.summary}`).join('\n');
  if (action === 'add') {
    if (!packs().some((p) => p.id === id)) throw new Error(`template "${id}" has no pack file in ${templatesDir}`);
    if (on.includes(id)) throw new Error(`template "${id}" is already on`);
    // The where pack answers from the session pointers alone.
    if (id === 'where' && config.sessions === 'off') throw new Error(`template "where" needs session pointers, and sessions is "off" in ${configPath()}`);
  } else if (!on.includes(id)) {
    throw new Error(`template "${id}" is not on`);
  }
  return updateConfig((raw) => {
    raw.templates = action === 'add' ? [...on, id] : on.filter((t) => t !== id);
  }).templates.join('\n');
}

// Switches the web off (on) or back on (off) for the skills that use it: dig and the URL fetch of employer.
export function offline(state) {
  if (!loadConfig()) throw new Error(`no config at ${configPath()}; set up the vault first`);
  return `offline ${updateConfig((raw) => {
    raw.offline = state === 'on';
  }).offline ? 'on' : 'off'}`;
}

// The configured vault for a skill that uses the web, refused before any network call while offline is on.
function onlineVault() {
  if (loadConfig()?.offline) throw new Error(`offline is on in ${configPath()}, so this skill stops before any network call. To allow the web, run: node ${fileURLToPath(import.meta.url)} offline off`);
  return configuredVault();
}

// Rewrites config.json with the change applied to its keys as stored; the other keys keep their values. Returns them.
function updateConfig(change) {
  // The real path, so a symlinked config stays a symlink.
  const file = realpathSync(configPath());
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  change(raw);
  // A temporary file of the same mode and a rename, so a failed write never leaves a half-written config.
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n', { flag: 'wx', mode: statSync(file).mode });
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
  return raw;
}

// Writes the data to a file that must be new, with the mode and times of the stats `like` when given; a write that fails
// halfway leaves no short file.
export function writeNew(dest, data, like) {
  const fd = openSync(dest, 'wx', like ? like.mode & 0o777 : 0o666);
  try {
    writeFileSync(fd, data);
    // The open's mode passes the umask, so the copy never opens wider; fchmod then sets the original's mode exactly.
    if (like) {
      fchmodSync(fd, like.mode & 0o777);
      futimesSync(fd, like.atime, like.mtime);
    }
  } catch (e) {
    unlinkSync(dest);
    throw e;
  } finally {
    closeSync(fd);
  }
}

// Whether an inbox folder is skipped/ or general/, in any case: macOS volumes fold case, so inbox/Skipped/ is the same folder there.
export const isSkipped = (name) => name.toLowerCase() === 'skipped';
export const isGeneral = (name) => name.toLowerCase() === 'general';
// Whether a name is refused as an inbox folder: no name, a path, a dot-name, skipped/, or general/ in another case.
const badFolder = (f) => typeof f !== 'string' || !f || /[/\\]/.test(f) || f.startsWith('.') || isSkipped(f) || (isGeneral(f) && f !== 'general');

// The .md entries of a vault folder and its subfolders other than folders, as { path, file } in path order: the path relative
// to the folder with /, file whether it is a regular file. Dot entries are left out, and a symlinked folder is not entered,
// so no read leaves the vault. A subfolder that cannot be read is left out and added to skipped as { path, code }.
export function notePaths(vault, dir, skipped = []) {
  const out = [];
  const walk = (sub) => {
    let entries;
    try {
      entries = readdirSync(join(vault, dir, sub), { withFileTypes: true });
    } catch (e) {
      if (!sub) throw e;
      skipped.push({ path: sub, code: e.code ?? e.message });
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const path = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path);
      else if (e.name.endsWith('.md')) out.push({ path, file: e.isFile() });
    }
  };
  walk('');
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

// Whether the note's front matter sets merged_into: a merge of the health check folded it into the note it names. A note
// that cannot be read counts as not merged.
export function mergedAway(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    return false;
  }
  return /^merged_into:/m.test(text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1] ?? '');
}

const nfc = (s) => s.normalize('NFC');

// The notes in projects/ shaped as project notes, merged or not: a flat <name>.md, or <name>/<name>.md of a folder project.
export const projectShaped = (vault) =>
  notePaths(vault, 'projects')
    .filter(({ path, file }) => {
      const [first, second, ...rest] = path.split('/');
      return file && !rest.length && (second === undefined || nfc(second) === nfc(`${first}.md`));
    })
    .map((n) => n.path);

// The project notes as paths in projects/: those shaped so, but a merged note, and a folder project's note beside a flat
// note of the same name, which the health check reports as a pair. A folder project's other notes belong to it.
export function projectNotes(vault) {
  const live = projectShaped(vault).filter((path) => !mergedAway(join(vault, 'projects', path)));
  return live.filter((path) => !path.includes('/') || !live.some((p) => nfc(p) === nfc(`${path.split('/')[0]}.md`)));
}

// The path among the paths whose file name is the name with .md, exactly or else up to Unicode normalization, the
// shortest first; undefined when none.
export function named(paths, name) {
  const pick = (same) => paths.filter((p) => same(basename(p, '.md'), name)).sort((a, b) => a.length - b.length)[0];
  return pick((a, b) => a === b) ?? pick((a, b) => nfc(a) === nfc(b));
}

// The project note's path in projects/ as stored, else a merged note's, so a name with only a merged note gets no second
// note; undefined when none.
export const projectNote = (vault, name) => named(projectNotes(vault), name) ?? named(projectShaped(vault), name);

// Saves handed-over items as new files in inbox/<folder>/: a copy of each file with its name and modification time, or the
// text as <date>.md. A folder adds its regular files one level deep, by name; dot-files, symlinks and subfolders in it are
// left out. A taken name gets -1, -2 and so on; nothing is overwritten and the originals stay where they are.
// A project folder needs its project note in projects/, so no folder is made for a project without one.
// Yields each saved path, or the Error of an item that failed, so the rest go on; a bad inbox folder throws before any copy.
export function* inbox(folder, srcs) {
  const vault = configuredVault();
  if (badFolder(folder)) throw new Error(`the inbox folder must be general or a project name: ${folder}`);
  // The note's name as stored, so the folder is named as the note is.
  const note = folder === 'general' ? null : projectNote(vault, folder);
  if (note === undefined) throw new Error(`no project note projects/${folder}.md or projects/${folder}/${folder}.md: save into general instead`);
  if (note) folder = basename(note, '.md');
  const dir = join(vault, 'inbox', folder);
  if (srcs === undefined) {
    const data = readFileSync(0);
    if (!data.length) throw new Error('no text on standard input');
    yield save(vault, dir, `${localDate()}.md`, (tmp) => writeNew(tmp, data));
    return;
  }
  for (const src of srcs) {
    let files;
    try {
      if (!existsSync(src)) throw new Error(`no such file or folder: ${src}`);
      if (!statSync(src).isDirectory()) files = [src];
      else {
        files = readdirSync(src, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => join(src, e.name)).sort();
        if (!files.length) throw new Error(`no files in folder: ${src}`);
      }
    } catch (e) {
      yield e;
      continue;
    }
    for (const file of files) {
      try {
        if (!statSync(file).isFile()) throw new Error(`not a regular file: ${file}`);
        // The native call returns the path as stored, so a path in another letter case on macOS still counts as in the vault.
        if (relative(realpathSync.native(vault), realpathSync.native(file)).split(sep)[0] !== '..') throw new Error(`already in the vault: ${file}`);
      } catch (e) {
        yield e;
        continue;
      }
      yield save(vault, dir, basename(file), (tmp) => copyInto(file, tmp));
    }
  }
}

// Writes one item into the inbox folder under the name; a folder that is not a real folder throws, so no item goes on.
function save(vault, dir, name, write) {
  mkdirSync(dir, { recursive: true });
  if (!lstatSync(dir).isDirectory()) throw new Error(`not a folder: ${dir}`);
  // Written in full in a dot-folder that the screen and the daily run do not read, then moved in, so they never read a part.
  const stage = mkdtempSync(join(vault, 'inbox', '.incoming-'));
  try {
    const tmp = join(stage, name);
    write(tmp);
    return moveInto(tmp, dir);
  } catch (e) {
    return e;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// A file of an exports topic is filed once it is unchanged this long, so a file still being written waits for the next run.
const SETTLED_MS = 60000;
const q = JSON.stringify;
const CONTROL = /[\0-\x1f\x7f]/;
// A control character would split a printed line, and the daily plan refuses it; the plan trims a leading space away.
const badTopic = (n) => CONTROL.test(n) || /^\s/.test(n);
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino;

// Files the configured exports folder, which another assistant writes: each .md or .txt file of exports/<topic>/ is saved
// as a new file in inbox/<topic>/ when the topic has a project note, else in inbox/general/, then moved to
// exports/_done/<topic>/. Last, topics.txt there lists the project names. Whoever writes the folder is not trusted: each step
// runs in a working directory pinned to the real folder it checked, so a folder swapped for a symlink redirects nothing, and
// nothing there is deleted or overwritten but topics.txt and a moved original. Yields one line per file, or the Error of a
// file that stays, so the rest go on; without an exports folder in the config it yields nothing, and a refused one throws.
export function* fileExports(now = Date.now()) {
  const config = loadConfig();
  if (config?.exports === undefined) return;
  const root = checkExports(config.exports, config.vault);
  const vault = configuredVault();
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    throw new Error(`the exports folder ${root} is missing or not a folder: it may be moved or on a drive that is not mounted`);
  }
  const cwd = process.cwd();
  try {
    const topics = readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name.toLowerCase() !== '_done');
    for (const topic of topics.map((e) => e.name).sort()) {
      const from = join(root, topic);
      if (badTopic(topic)) {
        yield `left ${q(from)}`;
        continue;
      }
      try {
        process.chdir(root);
        const at = enter(topic);
        const note = badFolder(topic) ? undefined : projectNote(vault, topic);
        const dir = join(vault, 'inbox', note ? basename(note, '.md') : 'general');
        for (const e of readdirSync('.', { withFileTypes: true }).filter((f) => !f.name.startsWith('.')).sort((a, b) => (a.name < b.name ? -1 : 1))) {
          const src = join(from, e.name);
          if (!e.isFile() || !/\.(md|txt)$/i.test(e.name) || CONTROL.test(e.name)) {
            yield `left ${q(src)}`;
            continue;
          }
          process.chdir(root);
          if (!sameFile(enter(topic), at)) throw new Error(`${q(from)} changed while filed`);
          try {
            yield fileExport(vault, root, topic, at, e.name, dir, now);
          } catch (err) {
            yield new Error(`${q(src)} stays: ${err.message}`);
          }
        }
      } catch (err) {
        yield err;
      }
    }
  } finally {
    process.chdir(cwd);
  }
  yield `wrote ${q(writeTopics(root, vault))}`;
}

// Enters the folder of the working directory by its name, made first when asked, and returns its stats. A symlink there,
// or one swapped in between the check and the entry, throws; once entered, the working directory stays that folder.
function enter(name, make = false) {
  if (make) {
    try {
      mkdirSync(name);
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
  const s = lstatSync(name);
  if (!s.isDirectory()) throw new Error(`not a folder: ${name}`);
  process.chdir(name);
  if (!sameFile(lstatSync('.'), s)) throw new Error(`${name} changed while filed`);
  return s;
}

// Files one exports file of the topic folder the working directory holds: a copy into the inbox folder, a copy of the same
// bytes into _done/<topic>/ under a free name, then the original is removed while it is the file read, unchanged. The
// original goes last, so a failed step leaves it, and the copy that the next run makes is archived unread as a duplicate.
function fileExport(vault, root, topic, at, name, dir, now) {
  const src = join(root, topic, name);
  // No symlink, and no FIFO that would block the open.
  const fd = openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  let stats;
  let data;
  try {
    stats = fstatSync(fd);
    // A second link could be a vault note, which its copy in _done/ would show to the writer.
    if (!stats.isFile() || stats.nlink !== 1) throw new Error('not a regular file with one link');
    if (now - stats.mtimeMs < SETTLED_MS) return `left ${q(src)}: changed within the last minute`;
    data = readFileSync(fd);
  } finally {
    closeSync(fd);
  }
  if (data.length !== stats.size) throw new Error('changed while read');
  // The plugin's mode, not the writer's; the times stay.
  const like = { mode: 0o600, atime: stats.atime, mtime: stats.mtime };
  // _done/<topic>/ is entered before the inbox copy, so a symlink there leaves the inbox as it is.
  process.chdir(root);
  enter('_done', true);
  enter(topic, true);
  const dest = save(vault, dir, name, (tmp) => writeNew(tmp, data, like));
  if (dest instanceof Error) throw dest;
  try {
    const kept = writeFree(name, data, like);
    process.chdir(root);
    if (!sameFile(enter(topic), at)) throw new Error('the topic folder changed while filed');
    const now2 = lstatSync(name);
    if (!sameFile(now2, stats) || now2.size !== stats.size || now2.mtimeMs !== stats.mtimeMs) throw new Error('changed while filed');
    unlinkSync(name);
    return `copied ${q(src)} to ${q(dest)}, moved it to ${q(join(root, '_done', topic, kept))}`;
  } catch (e) {
    throw new Error(`copied to ${q(dest)}, not moved: ${e.message}`);
  }
}

// Writes the data as a new file of the working directory under the name, or with -1, -2 and so on when it is taken.
function writeFree(name, data, like) {
  const ext = extname(name);
  for (let n = 0; ; n++) {
    const free = n ? `${basename(name, ext)}-${n}${ext}` : name;
    try {
      writeNew(free, data, like);
      return free;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
  }
}

// Writes the project names, one per line, to topics.txt in the exports folder, through a new temporary file and a rename,
// so a reader never sees half a list and no planted file is written through. Returns its path.
function writeTopics(root, vault) {
  const names = projectNotes(vault)
    .map((n) => basename(n, '.md'))
    .filter((n) => !badFolder(n) && !isGeneral(n) && n.toLowerCase() !== '_done' && !badTopic(n))
    .sort();
  const file = join(root, 'topics.txt');
  const tmp = join(root, `.topics.txt.${process.pid}.${Date.now()}.tmp`);
  writeNew(tmp, names.map((n) => `${n}\n`).join(''));
  try {
    renameSync(tmp, file);
  } catch (e) {
    unlinkSync(tmp);
    throw e;
  }
  return file;
}

// Prints each line as soon as it is made, so a run cut short still shows what it did; an Error goes to stderr and sets exit 1.
function print(results) {
  for (const r of results) {
    if (r instanceof Error) {
      console.error(`second-brain: ${r.message}`);
      process.exitCode = 1;
    } else console.log(r);
  }
}

function main([command, flag, value, ...rest]) {
  if (command === 'inbox' && flag && value && !(value === '--text' ? rest.length : rest.includes('--text'))) {
    return print(inbox(flag, value === '--text' ? undefined : [value, ...rest]));
  }
  if (command === 'exports' && flag === undefined) return print(fileExports());
  const offlineInit = command === 'init' && rest.length === 1 && rest[0] === '--offline';
  if (rest.length && !offlineInit) throw new Error(`unexpected arguments: ${rest.join(' ')}`);
  if (command === 'init' && flag === '--vault' && value) return init(value, offlineInit);
  if (command === 'ensure' && !value) {
    if (flag === undefined) return configuredVault();
    if (flag === '--online') return onlineVault();
  }
  if (command === 'offline' && ['on', 'off'].includes(flag) && !value) return offline(flag);
  if (command === 'templates' && (flag === undefined || (['add', 'remove'].includes(flag) && value))) return templates(flag, value);
  throw new Error('usage: vault.mjs init --vault <path> [--offline] | vault.mjs ensure [--online] | vault.mjs offline <on|off> | vault.mjs templates [add <id> | remove <id>] | vault.mjs inbox <project|general> <file|folder>... | vault.mjs inbox <project|general> --text | vault.mjs exports');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const out = main(process.argv.slice(2));
    if (out !== undefined) console.log(out);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exitCode = 1;
  }
}
