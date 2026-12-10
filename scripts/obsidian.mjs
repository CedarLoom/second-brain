#!/usr/bin/env node
// The configured vault in Obsidian. Obsidian's own files outside the vault are read, never written. In the vault, each
// command only creates a file that is missing: a file that exists is kept as it is and named in the output.
//   node scripts/obsidian.mjs open      open the vault in Obsidian, or Obsidian's vault list when it does not know the vault yet
//   node scripts/obsidian.mjs prepare   add Projects.base, People.base and Home.md at the top of the vault, and say when Bases is off
//   node scripts/obsidian.mjs plugins   install the community plugins tools.json pins, each checked by its SHA-256
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifest } from './tools.mjs';
import { configuredVault } from './vault.mjs';

// Obsidian's list of the vaults it knows (obsidian.json in its app data folder), as resolved paths. A list it cannot
// read counts as empty: the vault list is then the safe way in.
function knownVaults() {
  const home = homedir();
  const files = process.platform === 'darwin'
    ? [join(home, 'Library/Application Support/obsidian/obsidian.json')]
    : [
      join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'obsidian/obsidian.json'),
      join(home, '.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json'),
      join(home, 'snap/obsidian/current/.config/obsidian/obsidian.json'),
    ];
  const paths = [];
  for (const file of files) {
    try {
      for (const v of Object.values(JSON.parse(readFileSync(file, 'utf8'))?.vaults ?? {})) if (typeof v?.path === 'string') paths.push(resolve(v.path));
    } catch {
      // Missing, unreadable or half-written.
    }
  }
  return paths;
}

const real = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
};

// Its obsidian://open URI opens only a vault Obsidian knows, by the path it stored; for another folder Obsidian shows an
// error, so that gets the vault list, where the user opens the folder once.
export async function open() {
  const vault = configuredVault();
  const known = knownVaults().find((p) => real(p) === real(vault));
  const step = `In Obsidian, choose Open folder as vault and pick ${vault}`;
  if (process.platform !== 'darwin' && process.platform !== 'linux') return `${step}.`;
  const uri = known ? `obsidian://open?path=${encodeURIComponent(known)}` : 'obsidian://choose-vault';
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  // Detached: outside a desktop environment xdg-open may run Obsidian in the foreground until it quits.
  const child = spawn(opener, [uri], { detached: true, stdio: 'ignore' });
  await new Promise((ok, fail) => child.once('spawn', ok).once('error', (e) => fail(new Error(`${opener} ${uri} failed: ${e.message}`))));
  child.unref();
  return known ? `opened ${vault} in Obsidian` : `opened Obsidian's vault list. ${step}; Obsidian then knows the vault.`;
}

const json = (v) => JSON.stringify(v, null, 2) + '\n';

// Writes the file only when it is missing; returns whether it did.
function create(path, data) {
  try {
    writeFileSync(path, data, { flag: 'wx' });
    return true;
  } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    return false;
  }
}

// The JSON of a file, or null when it is missing or does not parse.
function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    if (e instanceof SyntaxError || e.code === 'ENOENT') return null;
    throw e;
  }
}

// Obsidian switches Bases on by default, also where core-plugins.json lacks it, so only an explicit off is the user's.
export function prepare() {
  const vault = configuredVault();
  const lines = [];
  for (const name of ['Projects.base', 'People.base', 'Home.md']) {
    lines.push(`${create(join(vault, name), readFileSync(new URL(`../obsidian/${name}`, import.meta.url))) ? 'created' : 'kept'} ${name}`);
  }
  if (readJson(join(vault, '.obsidian/core-plugins.json'))?.bases === false) lines.push('Bases is off in .obsidian/core-plugins.json: switch it on under Settings > Core plugins');
  return lines.join('\n');
}

// Each asset of the plugin, downloaded in full and checked against its pinned SHA-256 before anything is written.
async function download(plugin) {
  const files = {};
  for (const [name, { url, sha256 }] of Object.entries(plugin.assets)) {
    const fail = (why) => new Error(`${url}: ${why}; nothing written for ${plugin.name}`);
    let data;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw fail(`HTTP ${res.status}`);
      data = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      throw e.message.startsWith(url) ? e : fail(e.cause?.message ?? e.message);
    }
    const sum = createHash('sha256').update(data).digest('hex');
    if (sum !== sha256) throw fail(`SHA-256 ${sum} is not the pinned ${sha256}`);
    files[name] = data;
  }
  return files;
}

const exists = (p) => {
  try {
    lstatSync(p);
    return true;
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return false;
  }
};

// Installs a plugin into its missing folder: written in full outside plugins/, which Obsidian scans, then renamed into
// place, so Obsidian never loads a part. Returns whether it did; a folder that appeared meanwhile is kept.
async function installPlugin(p, vault, target) {
  const files = await download(p);
  if (p.data) files['data.json'] = json(p.data);
  const stage = mkdtempSync(join(vault, '.obsidian/.install-'));
  try {
    for (const [name, data] of Object.entries(files)) writeFileSync(join(stage, name), data, { flag: 'wx' });
    chmodSync(stage, 0o755);
    if (exists(target)) return false;
    renameSync(stage, target);
    return true;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

// Installs each pinned plugin whose folder is missing, with its settings, and switches on those it installs. A plugin
// folder that is there is kept with its settings, even where it has none: Tasks without data.json runs on its emoji
// format, which the user may rely on. A plugin that fails is named and the others go on; the command then fails.
export async function plugins() {
  const vault = configuredVault();
  const dir = join(vault, '.obsidian/plugins');
  mkdirSync(dir, { recursive: true });
  const pinned = manifest().obsidian.plugins;
  const lines = [];
  const installed = [];
  let failed = false;
  for (const p of pinned) {
    const target = join(dir, p.id);
    try {
      if (!exists(target) && (await installPlugin(p, vault, target))) {
        installed.push(p);
        lines.push(`installed ${p.name} ${p.version} in .obsidian/plugins/${p.id}${p.data ? ` with ${JSON.stringify(p.data)}` : ''}`);
        continue;
      }
    } catch (e) {
      failed = true;
      lines.push(`failed: ${e.message}`);
      continue;
    }
    lines.push(`kept .obsidian/plugins/${p.id}: ${p.name} is already there`);
    if (!p.data) continue;
    const have = readJson(join(target, 'data.json'));
    const off = Object.keys(p.data).filter((k) => have?.[k] !== p.data[k]);
    if (off.length) lines.push(`kept the ${p.name} settings: ${off.map((k) => `${k} is ${have?.[k] === undefined ? 'not set, so the default' : JSON.stringify(have[k])}, not ${JSON.stringify(p.data[k])}`).join(', ')}; change it in the ${p.name} settings`);
  }
  const list = join(vault, '.obsidian/community-plugins.json');
  if (installed.length && create(list, json(installed.map((p) => p.id)))) lines.push(`created .obsidian/community-plugins.json: ${installed.map((p) => p.name).join(' and ')} on`);
  const on = readJson(list);
  const off = pinned.filter((p) => exists(join(dir, p.id)) && !(Array.isArray(on) && on.includes(p.id)));
  if (off.length) lines.push(`switch on ${off.map((p) => p.name).join(' and ')} under Settings > Community plugins`);
  if (failed) throw new Error(lines.join('\n'));
  return lines.join('\n');
}

async function main(args) {
  if (args.length === 1 && args[0] === 'open') return open();
  if (args.length === 1 && args[0] === 'prepare') return prepare();
  if (args.length === 1 && args[0] === 'plugins') return plugins();
  throw new Error('usage: obsidian.mjs open | obsidian.mjs prepare | obsidian.mjs plugins');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(await main(process.argv.slice(2)));
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
