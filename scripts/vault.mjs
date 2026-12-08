#!/usr/bin/env node
// The brain's config and vault. One config folder ($SECOND_BRAIN_HOME) names exactly one vault.
//   node scripts/vault.mjs init --vault <path>   write the config once, then create the vault
//   node scripts/vault.mjs ensure                create what is missing of the configured vault, print its path
import { constants, copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, readlinkSync, realpathSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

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

// The local date of a time as YYYY-MM-DD, by default today.
export const localDate = (time = Date.now()) => new Date(time - new Date(time).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// Moves a regular file into the folder without overwriting anything there: a taken name gets -1, -2 and so on. Returns the new path.
// A hard link, or on a volume without them (exFAT, FAT) an exclusive copy, fails on a taken name where rename replaces it,
// so a concurrent move that takes the name first keeps its file. A failed removal of the source takes the new name back.
export function moveInto(src, dir) {
  const name = basename(src);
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
function realPath(p) {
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

// Returns the absolute vault path, or throws with the reason it is refused.
export function checkVaultPath(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('the vault path must be a non-empty string');
  const p = expand(raw.trim());
  if (!isAbsolute(p)) throw new Error(`the vault path must be absolute or start with ~/: ${raw}`);
  const vault = resolve(p);
  const up = relative(vault, homedir());
  if (!up.startsWith('..') && !isAbsolute(up)) throw new Error(`the vault must be a folder of its own, not your home folder or one above it: ${raw}`);
  if (process.platform === 'darwin') {
    // shortcut: compares case-insensitively as APFS does by default (~/documents is ~/Documents); a case-sensitive volume gets a needless refusal.
    const real = realPath(vault).toLowerCase();
    for (const name of ['Desktop', 'Documents']) {
      const blocked = realPath(join(homedir(), name)).toLowerCase();
      if (real === blocked || real.startsWith(blocked + sep)) {
        throw new Error(`the vault may not be under ~/${name}: macOS privacy protection blocks scheduled jobs there, so they could not read or write the vault`);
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
  return { ...config, vault: checkVaultPath(config.vault), thresholds };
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

export function init(rawVault) {
  const vault = checkVaultPath(rawVault);
  const config = loadConfig();
  if (config && config.vault !== vault) {
    throw new Error(`${configPath()} already names the vault ${config.vault}; set SECOND_BRAIN_HOME to another folder for a second brain`);
  }
  // The vault first: a vault that cannot be created leaves no config behind that names it.
  ensureVault(vault, true);
  if (!config) {
    mkdirSync(homeDir(), { recursive: true });
    writeFileSync(configPath(), JSON.stringify({ vault, thresholds: {} }, null, 2) + '\n', { flag: 'wx' });
  }
  return vault;
}

// The configured vault, with what is missing created.
export function configuredVault() {
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}; run: node ${fileURLToPath(import.meta.url)} init --vault <path>`);
  return ensureVault(config.vault);
}

function main([command, flag, value]) {
  if (command === 'init' && flag === '--vault' && value) return init(value);
  if (command === 'ensure') return configuredVault();
  throw new Error('usage: vault.mjs init --vault <path> | vault.mjs ensure');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
