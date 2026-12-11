// Switching template packs on and off in config.json, and the session start lines that name the active packs.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'vitest';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const pack = (id, title, setup) => `---\nid: ${id}\ntitle: ${title}\nsummary: The ${title} pack.\nsetup: ${setup}\n---\n\n## When\n`;

// A scratch HOME with a copy of the plugin that holds two packs, so the tests own the pack files.
function scratch() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  const plugin = join(home, 'plugin');
  for (const d of ['hooks', 'scripts']) cpSync(join(root, d), join(plugin, d), { recursive: true });
  cpSync(join(root, 'templates/core.md'), join(plugin, 'templates/core.md'));
  writeFileSync(join(plugin, 'templates/crm.md'), pack('crm', 'People', 'off'));
  writeFileSync(join(plugin, 'templates/wins.md'), pack('wins', 'Wins', 'on'));
  return { home, plugin };
}

const run = (home, file, args = [], input = '') =>
  spawnSync(process.execPath, [file, ...args], { env: { PATH: process.env.PATH, HOME: home }, input, encoding: 'utf8' });
const config = (home) => join(home, '.config/second-brain/config.json');

function writeConfig(home, value) {
  mkdirSync(join(home, '.config/second-brain'), { recursive: true });
  writeFileSync(config(home), JSON.stringify(value));
}

test('the hook names the core and each active pack in list order, and skips an id without a pack file', () => {
  const { home, plugin } = scratch();
  mkdirSync(join(home, 'brain'));
  writeConfig(home, { vault: '~/brain', templates: ['wins', 'crm'] });
  const hook = (input) => JSON.parse(run(home, join(plugin, 'hooks/hook.mjs'), ['--host', 'claude-code', 'start'], input).stdout).hookSpecificOutput.additionalContext;
  const lines = (text) => text.split('\n\n')[0].split('\n').slice(1);
  assert.deepEqual(lines(hook('{}')), [
    `second-brain core: file ${join(plugin, 'templates/core.md')}.`,
    `second-brain active template: wins, file ${join(plugin, 'templates/wins.md')}.`,
    `second-brain active template: crm, file ${join(plugin, 'templates/crm.md')}.`,
  ]);
  writeConfig(home, { vault: '~/brain', templates: ['gone'] });
  assert.deepEqual(lines(hook('{}')), [
    `second-brain core: file ${join(plugin, 'templates/core.md')}.`,
    'second-brain: template "gone" has no pack file in this version; it is skipped.',
  ]);
});

test('templates lists the packs, adds and removes an id, and keeps the other config keys', () => {
  const { home, plugin } = scratch();
  const script = join(plugin, 'scripts/vault.mjs');
  mkdirSync(join(home, 'brain'));
  writeConfig(home, { vault: '~/brain', thresholds: { days: 3 } });
  assert.equal(run(home, script, ['templates', 'add', 'wins']).status, 0);
  assert.equal(run(home, script, ['templates', 'add', 'crm']).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config(home), 'utf8')), { vault: '~/brain', thresholds: { days: 3 }, templates: ['wins', 'crm'] });
  assert.equal(run(home, script, ['templates']).stdout, 'crm\tPeople\ton\tThe People pack.\nwins\tWins\ton\tThe Wins pack.\n');
  for (const [args, error] of [
    [['add', 'wins'], 'template "wins" is already on'],
    [['add', 'core'], 'template "core" has no pack file'],
    [['add', '../templates/wins'], 'template "../templates/wins" has no pack file'],
    [['remove', 'gone'], 'template "gone" is not on'],
  ]) {
    const r = run(home, script, ['templates', ...args]);
    assert.equal(r.status, 1, args.join(' '));
    assert.ok(r.stderr.includes(error), r.stderr);
  }
  assert.equal(run(home, script, ['templates', 'remove', 'wins']).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(config(home), 'utf8')), { vault: '~/brain', thresholds: { days: 3 }, templates: ['crm'] });
  assert.equal(run(home, script, ['templates']).stdout, 'crm\tPeople\ton\tThe People pack.\nwins\tWins\toff\tThe Wins pack.\n');
});

test('templates keeps a symlinked config a symlink, with its mode, and refuses extra arguments', () => {
  const { home, plugin } = scratch();
  const script = join(plugin, 'scripts/vault.mjs');
  mkdirSync(join(home, 'brain'));
  mkdirSync(join(home, 'dotfiles'));
  writeFileSync(join(home, 'dotfiles/config.json'), JSON.stringify({ vault: '~/brain' }), { mode: 0o600 });
  mkdirSync(join(home, '.config/second-brain'), { recursive: true });
  symlinkSync(join(home, 'dotfiles/config.json'), config(home));
  assert.equal(run(home, script, ['templates', 'add', 'wins', 'crm']).status, 1);
  assert.equal(run(home, script, ['templates', 'add', 'wins']).status, 0);
  assert.ok(lstatSync(config(home)).isSymbolicLink());
  assert.equal(statSync(config(home)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(join(home, 'dotfiles/config.json'), 'utf8')).templates, ['wins']);
});

test('a templates value that is not a list of strings is a config error', () => {
  const { home, plugin } = scratch();
  mkdirSync(join(home, 'brain'));
  for (const templates of ['wins', [1], { wins: true }, null]) {
    writeConfig(home, { vault: '~/brain', templates });
    const r = run(home, join(plugin, 'scripts/vault.mjs'), ['ensure']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /templates must be a list of strings/);
  }
});
