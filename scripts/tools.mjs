#!/usr/bin/env node
// The optional tools that scripts/tools.json lists. The plugin works without each of them.
//   node scripts/tools.mjs                        list each tool: id, present, missing or unknown, install command or download link, purpose
//   node scripts/tools.mjs install <id> [--yes]   without --yes print the install command; with --yes run it, then its verify command
//   node scripts/tools.mjs obsidian               open the configured vault in Obsidian when Obsidian lists it, else Obsidian's vault list
// Per platform (process.platform), a tool names: detect, entries of which one must exist (a path that starts with ~ or /, else a
// command on PATH); install and verify, shell commands without sudo; and for Obsidian, vaults: the files where it lists its vaults.
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configPath, loadConfig } from './vault.mjs';

export const TOOLS = JSON.parse(readFileSync(new URL('tools.json', import.meta.url), 'utf8'));

const expand = (p) => p.replace(/^~(?=\/)/, homedir());
const onPath = (cmd) => (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((d) => {
  try {
    accessSync(join(d, cmd), constants.X_OK);
    return statSync(join(d, cmd)).isFile();
  } catch {
    return false;
  }
});

// Each tool: present is true or false, or null where tools.json names no way to detect it on this platform.
export function tools() {
  return Object.entries(TOOLS).map(([id, t]) => {
    const p = t[process.platform];
    const present = p ? p.detect.some((d) => (/^[~/]/.test(d) ? existsSync(expand(d)) : onPath(d))) : null;
    return { id, purpose: t.purpose, present, install: p?.install ?? null, verify: p?.verify ?? null, download: t.download };
  });
}

export const state = (t) => (t.present ? 'present' : t.present === false ? 'missing' : 'unknown');

function find(id) {
  const tool = tools().find((t) => t.id === id);
  if (!tool) throw new Error(`no optional tool ${id}: ${Object.keys(TOOLS).join(', ')}`);
  return tool;
}

function install(id, yes) {
  const t = find(id);
  if (t.present) return `${id} is present`;
  if (!t.install) return `no install command for ${process.platform}: download ${id} from ${t.download}`;
  if (!yes) return `install ${id} with: ${t.install}\nnothing installed: run again with --yes once the user agrees`;
  const bin = t.install.split(' ')[0];
  if (!onPath(bin)) throw new Error(`${bin} is not on PATH: download ${id} from ${t.download}`);
  // No standard input: a command that asks for a password fails instead of waiting.
  const run = (command) => spawnSync('sh', ['-c', command], { stdio: ['ignore', 'inherit', 'inherit'] }).status;
  if (run(t.install) !== 0) throw new Error(`the install command failed: ${t.install}; download ${id} from ${t.download}`);
  if (run(t.verify) !== 0) throw new Error(`the install command ran, but the verify command failed: ${t.verify}; download ${id} from ${t.download}`);
  return `installed ${id}`;
}

// Obsidian opens obsidian://open only for a vault in its own list, by its id there, so a vault it does not list gets the vault list.
// Its list is read, never written.
function obsidian() {
  const config = loadConfig();
  if (!config) throw new Error(`no config at ${configPath()}`);
  if (!existsSync(config.vault)) throw new Error(`the vault folder ${config.vault} is missing`);
  const t = find('obsidian');
  if (!t.present) throw new Error(`Obsidian is ${state(t)}: ${t.install ? 'run node tools.mjs install obsidian' : `download it from ${t.download}`}`);
  const real = (p) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const listed = TOOLS.obsidian[process.platform].vaults.flatMap((file) => {
    try {
      return Object.entries(JSON.parse(readFileSync(expand(file), 'utf8')).vaults ?? {}).filter(([, v]) => typeof v?.path === 'string');
    } catch {
      // A missing or unreadable list names no vault: the vault list opens, where the user picks the folder.
      return [];
    }
  });
  const known = listed.find(([, v]) => real(v.path) === real(config.vault));
  const uri = known ? `obsidian://open?vault=${encodeURIComponent(known[0])}` : 'obsidian://choose-vault';
  const r = spawnSync(process.platform === 'darwin' ? 'open' : 'xdg-open', [uri], { stdio: ['ignore', 'ignore', 'inherit'] });
  if (r.status !== 0) throw new Error(`could not open ${uri}${r.error ? `: ${r.error.message}` : ''}`);
  return known ? `opened the vault ${config.vault} in Obsidian (${uri})` : `opened Obsidian's vault list (${uri}): choose "Open folder as vault" and pick ${config.vault}`;
}

function main([command, id, flag, ...rest]) {
  if (command === undefined) return tools().map((t) => [t.id, state(t), t.install ?? `download ${t.download}`, t.purpose].join('\t')).join('\n');
  if (command === 'install' && id && [undefined, '--yes'].includes(flag) && !rest.length) return install(id, flag === '--yes');
  if (command === 'obsidian' && id === undefined) return obsidian();
  throw new Error('usage: tools.mjs | tools.mjs install <id> [--yes] | tools.mjs obsidian');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
