#!/usr/bin/env node
// The optional tools of tools.json: none is required, and the vault works without them.
//   node scripts/tools.mjs                 one line per tool: id, name, present or missing, how to install it, purpose; runs nothing
//   node scripts/tools.mjs install <id>    run the tool's install command, then its verify command
import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, readFileSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const manifest = () => JSON.parse(readFileSync(new URL('../tools.json', import.meta.url), 'utf8'));

const expand = (p) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p);

// Whether an executable of that name is on the PATH.
const onPath = (name) =>
  (process.env.PATH ?? '').split(delimiter).filter(Boolean).some((dir) => {
    try {
      accessSync(join(dir, name), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });

// Each tool with whether it is present, and how to install it here: the command, or the download link where this
// platform has none or its installer is not on the PATH.
export function tools() {
  return Object.entries(manifest()).map(([id, t]) => {
    const p = t[process.platform];
    const present = !!p && (p.detect.paths.some((x) => existsSync(expand(x))) || p.detect.commands.some(onPath));
    const install = p && onPath(p.install[0]) ? p.install.join(' ') : t.download;
    return { id, name: t.name, purpose: t.purpose, present, install };
  });
}

// Runs the install command without a shell, then the verify command; throws when either fails.
export function install(id) {
  const t = manifest()[id];
  if (!t) throw new Error(`no tool "${id}" in tools.json`);
  const p = t[process.platform];
  if (!p || !onPath(p.install[0])) throw new Error(`no install command for ${t.name} here; download it from ${t.download}`);
  for (const argv of [p.install, p.verify]) {
    const r = spawnSync(argv[0], argv.slice(1), { stdio: ['ignore', 'inherit', 'inherit'] });
    if (r.status !== 0) throw new Error(`${argv.join(' ')} failed${r.error ? `: ${r.error.message}` : ` with exit code ${r.status}`}`);
  }
  return `installed ${t.name}`;
}

function main([command, id, ...rest]) {
  if (command === undefined) return tools().map((t) => `${t.id}\t${t.name}\t${t.present ? 'present' : 'missing'}\t${t.install}\t${t.purpose}`).join('\n');
  if (command === 'install' && id && !rest.length) return install(id);
  throw new Error('usage: tools.mjs | tools.mjs install <id>');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
