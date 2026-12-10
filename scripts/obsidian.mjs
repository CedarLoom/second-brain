#!/usr/bin/env node
// The configured vault in Obsidian. Obsidian's own files outside the vault are read, never written. In the vault, each
// command only creates a file that is missing: a file that exists is kept as it is and named in the output.
//   node scripts/obsidian.mjs open      open the vault in Obsidian, or Obsidian's vault list when it does not know the vault yet
//   node scripts/obsidian.mjs prepare   add Projects.base and People.base at the top of the vault, and say when Bases is off
//   node scripts/obsidian.mjs plugins   install the community plugins tools.json pins, each checked by its SHA-256
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifest } from './tools.mjs';
import { configuredVault } from './vault.mjs';

// Obsidian's list of the vaults it knows (obsidian.json in its app data folder), as resolved paths.
function knownVaults() {
  const home = homedir();
  const files = process.platform === 'darwin'
    ? [join(home, 'Library/Application Support/obsidian/obsidian.json')]
    : [join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'obsidian/obsidian.json'), join(home, '.var/app/md.obsidian.Obsidian/config/obsidian/obsidian.json')];
  const paths = [];
  for (const file of files) {
    try {
      const vaults = JSON.parse(readFileSync(file, 'utf8')).vaults ?? {};
      for (const v of Object.values(vaults)) if (typeof v?.path === 'string') paths.push(resolve(v.path));
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`${file}: ${e.message}`);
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

// Its obsidian://open URI opens only a vault Obsidian knows; for another folder Obsidian shows an error, so that
// gets the vault list, where the user opens the folder once.
export function open() {
  const vault = configuredVault();
  const known = knownVaults().some((p) => real(p) === real(vault));
  const step = `In Obsidian, choose Open folder as vault and pick ${vault}`;
  if (process.platform !== 'darwin' && process.platform !== 'linux') return `${step}.`;
  const uri = known ? `obsidian://open?path=${encodeURIComponent(vault)}` : 'obsidian://choose-vault';
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const r = spawnSync(opener, [uri], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error(`${opener} ${uri} failed${r.error ? `: ${r.error.message}` : ` with exit code ${r.status}`}; is Obsidian installed?`);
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
  for (const name of ['Projects.base', 'People.base']) {
    lines.push(`${create(join(vault, name), readFileSync(new URL(`../obsidian/${name}`, import.meta.url))) ? 'created' : 'kept'} ${name}`);
  }
  if (readJson(join(vault, '.obsidian/core-plugins.json'))?.bases === false) lines.push('Bases is off in .obsidian/core-plugins.json: switch it on under Settings > Core plugins');
  return lines.join('\n');
}

// Each asset of the plugin, downloaded in full and checked against its pinned SHA-256 before anything is written.
async function download(plugin) {
  const files = {};
  for (const [name, { url, sha256 }] of Object.entries(plugin.assets)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}; nothing written for ${plugin.name}`);
    const data = Buffer.from(await res.arrayBuffer());
    const sum = createHash('sha256').update(data).digest('hex');
    if (sum !== sha256) throw new Error(`${url}: SHA-256 ${sum} is not the pinned ${sha256}; nothing written for ${plugin.name}`);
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

// Installs each pinned plugin whose folder is missing, with its settings. A plugin folder that is there is kept with its
// settings, even where it has none: Tasks without data.json runs on its emoji format, which the user may rely on.
export async function plugins() {
  const vault = configuredVault();
  const dir = join(vault, '.obsidian/plugins');
  mkdirSync(dir, { recursive: true });
  const pinned = manifest().obsidian.plugins;
  const lines = [];
  for (const p of pinned) {
    const target = join(dir, p.id);
    if (!exists(target)) {
      const files = await download(p);
      if (p.data) files['data.json'] = json(p.data);
      // Written in full outside plugins/, which Obsidian scans, then renamed into place, so Obsidian never loads a part.
      const stage = mkdtempSync(join(vault, '.obsidian/.install-'));
      try {
        for (const [name, data] of Object.entries(files)) writeFileSync(join(stage, name), data, { flag: 'wx' });
        if (!exists(target)) {
          renameSync(stage, target);
          lines.push(`installed ${p.name} ${p.version} in .obsidian/plugins/${p.id}${p.data ? ` with ${JSON.stringify(p.data)}` : ''}`);
          continue;
        }
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }
    lines.push(`kept .obsidian/plugins/${p.id}: ${p.name} is already there`);
    if (!p.data) continue;
    const have = readJson(join(target, 'data.json'));
    const off = Object.keys(p.data).filter((k) => have?.[k] !== p.data[k]);
    if (off.length) lines.push(`kept the ${p.name} settings: ${off.map((k) => `${k} is ${have?.[k] === undefined ? 'not set, so the default' : JSON.stringify(have[k])}, not ${JSON.stringify(p.data[k])}`).join(', ')}; change it in the ${p.name} settings`);
  }
  const there = pinned.filter((p) => exists(join(dir, p.id)));
  const list = join(vault, '.obsidian/community-plugins.json');
  if (create(list, json(there.map((p) => p.id)))) lines.push(`created .obsidian/community-plugins.json: ${there.map((p) => p.name).join(' and ')} on`);
  else {
    const on = readJson(list);
    const off = pinned.filter((p) => !(Array.isArray(on) && on.includes(p.id)));
    if (off.length) lines.push(`kept .obsidian/community-plugins.json: switch on ${off.map((p) => p.name).join(' and ')} under Settings > Community plugins`);
  }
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
