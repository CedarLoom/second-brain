import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, test } from 'vitest';
import { fileURLToPath } from 'node:url';

const scripts = fileURLToPath(new URL('../scripts/', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const mac = process.platform === 'darwin';
const INSTALL = {
  darwin: ['brew install --cask obsidian', 'brew list --cask obsidian'],
  linux: [
    'flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo && flatpak install --user --noninteractive flathub md.obsidian.Obsidian',
    'flatpak info --user md.obsidian.Obsidian',
  ],
}[process.platform];
// Where the tests put Obsidian and its vault list in the scratch HOME.
const APP = mac ? 'Applications/Obsidian.app' : '.local/share/flatpak/app/md.obsidian.Obsidian';
const VAULTS = mac ? 'Library/Application Support/obsidian/obsidian.json' : '.config/obsidian/obsidian.json';
// An Obsidian the host itself has installed, which a scratch HOME cannot hide.
const hostObsidian = (mac ? ['/Applications/Obsidian.app'] : ['/var/lib/flatpak/app/md.obsidian.Obsidian', '/usr/bin/obsidian', '/bin/obsidian']).some((p) => existsSync(p));

// A scratch HOME with a vault at ~/brain, and a bin folder first on PATH whose fake commands log their arguments to calls.log.
function scratch() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  const bin = join(home, 'bin');
  const log = join(home, 'calls.log');
  const fake = (name) => writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n`, { mode: 0o755 });
  mkdirSync(bin);
  for (const name of ['brew', 'flatpak', 'open', 'xdg-open']) fake(name);
  const run = (script, ...args) => spawnSync(process.execPath, [join(scripts, script), ...args], { env: { PATH: `${bin}:/usr/bin:/bin`, HOME: home }, encoding: 'utf8' });
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  const calls = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []);
  return { home, bin, run, calls, fake, app: () => mkdirSync(join(home, APP), { recursive: true }) };
}

test('the manifest lists Obsidian with its purpose, detection, install and verify commands, none with sudo', () => {
  const tools = JSON.parse(readFileSync(join(scripts, 'tools.json'), 'utf8'));
  assert.deepEqual(Object.keys(tools), ['obsidian']);
  const o = tools.obsidian;
  assert.match(o.purpose, /vault/);
  assert.equal(o.download, 'https://obsidian.md/download');
  assert.deepEqual([o.darwin.install, o.darwin.verify], ['brew install --cask obsidian', 'brew list --cask obsidian']);
  assert.match(o.linux.install, /flatpak install --user --noninteractive flathub md\.obsidian\.Obsidian$/);
  assert.equal(o.linux.verify, 'flatpak info --user md.obsidian.Obsidian');
  for (const p of [o.darwin, o.linux]) {
    assert.ok(p.detect.length && p.vaults.length);
    assert.doesNotMatch(`${p.install} ${p.verify}`, /\bsudo\b/);
  }
});

test.skipIf(hostObsidian)('a missing Obsidian is reported with its install command, and install without --yes runs nothing', () => {
  const s = scratch();
  const list = s.run('tools.mjs');
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, new RegExp(`^obsidian\tmissing\t${INSTALL[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\tEditor for the vault`));
  const refused = s.run('tools.mjs', 'install', 'obsidian');
  assert.equal(refused.status, 0, refused.stderr);
  assert.equal(refused.stdout, `install obsidian with: ${INSTALL[0]}\nnothing installed: run again with --yes once the user agrees\n`);
  assert.deepEqual(s.calls(), []);
  const health = s.run('health.mjs');
  assert.equal(health.status, 0, health.stderr);
  assert.equal(health.stdout.split('\n').at(-2), `Optional tool obsidian: missing, install with: ${INSTALL[0]}`);
  assert.equal(s.run('tools.mjs', 'obsidian').stderr, 'second-brain: Obsidian is missing: run node tools.mjs install obsidian\n');
  assert.deepEqual(s.calls(), []);
});

test.skipIf(hostObsidian)('install --yes runs the install command, then the verify command', () => {
  const s = scratch();
  const r = s.run('tools.mjs', 'install', 'obsidian', '--yes');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'installed obsidian\n');
  assert.deepEqual(s.calls(), mac
    ? ['brew install --cask obsidian', 'brew list --cask obsidian']
    : ['flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo', 'flatpak install --user --noninteractive flathub md.obsidian.Obsidian', 'flatpak info --user md.obsidian.Obsidian']);
});

test('Obsidian in the app folder is present, and install runs nothing', () => {
  const s = scratch();
  s.app();
  assert.match(s.run('tools.mjs').stdout, /^obsidian\tpresent\t/);
  assert.equal(s.run('tools.mjs', 'install', 'obsidian', '--yes').stdout, 'obsidian is present\n');
  assert.equal(s.run('health.mjs').stdout.split('\n').at(-2), 'Optional tool obsidian: present');
  assert.deepEqual(s.calls(), []);
});

test.runIf(process.platform === 'linux')('an obsidian command on PATH is present', () => {
  const s = scratch();
  s.fake('obsidian');
  assert.match(s.run('tools.mjs').stdout, /^obsidian\tpresent\t/);
});

test('obsidian opens the vault list for a vault Obsidian does not list, and the vault when it does, without writing its list', () => {
  const s = scratch();
  s.app();
  const vault = join(s.home, 'brain');
  const list = join(s.home, VAULTS);
  mkdirSync(dirname(list), { recursive: true });
  const other = JSON.stringify({ vaults: { a1: { path: join(s.home, 'other'), ts: 1 } } });
  writeFileSync(list, other);
  const first = s.run('tools.mjs', 'obsidian');
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, `opened Obsidian's vault list (obsidian://choose-vault): choose "Open folder as vault" and pick ${vault}\n`);
  const known = JSON.stringify({ vaults: { a1: { path: join(s.home, 'other'), ts: 1 }, b2: { path: vault, ts: 2, open: true } } });
  writeFileSync(list, known);
  const second = s.run('tools.mjs', 'obsidian');
  assert.equal(second.status, 0, second.stderr);
  const uri = `obsidian://open?path=${encodeURIComponent(vault)}`;
  assert.equal(second.stdout, `opened the vault ${vault} in Obsidian (${uri})\n`);
  const opener = mac ? 'open' : 'xdg-open';
  assert.deepEqual(s.calls(), [`${opener} obsidian://choose-vault`, `${opener} ${uri}`]);
  assert.equal(readFileSync(list, 'utf8'), known);
});
