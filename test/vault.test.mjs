import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
const hook = fileURLToPath(new URL('../hooks/session-start.mjs', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

// A fresh HOME, so the default config folder and ~ point into the scratch folder.
function scratch() {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  dirs.push(home);
  return home;
}

const run = (file, args, home, env = {}, input = '') =>
  spawnSync(process.execPath, [file, ...args], { env: { PATH: process.env.PATH, HOME: home, ...env }, input, encoding: 'utf8' });

test('init writes the default config and creates the whole vault', () => {
  const home = scratch();
  const r = run(script, ['init', '--vault', '~/brain'], home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), join(home, 'brain'));
  assert.deepEqual(JSON.parse(readFileSync(join(home, '.config/second-brain/config.json'), 'utf8')), { vault: join(home, 'brain'), thresholds: {} });
  for (const p of ['inbox', 'archive', 'projects', 'people', 'daily', 'research', 'poc', 'goals.md', 'rules.md']) {
    assert.ok(existsSync(join(home, 'brain', p)), p);
  }
});

test('ensure recreates missing parts and keeps the user\'s files', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  writeFileSync(join(home, 'brain/goals.md'), 'mine\n');
  rmSync(join(home, 'brain/inbox'), { recursive: true });
  const r = run(script, ['ensure'], home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(home, 'brain/goals.md'), 'utf8'), 'mine\n');
  assert.ok(existsSync(join(home, 'brain/inbox')));
});

test('a second SECOND_BRAIN_HOME runs a separate brain, and one home never takes a second vault', () => {
  const home = scratch();
  const other = join(home, 'private-config');
  assert.equal(run(script, ['init', '--vault', '~/work'], home).status, 0);
  assert.equal(run(script, ['init', '--vault', '~/private'], home, { SECOND_BRAIN_HOME: other }).status, 0);
  assert.equal(JSON.parse(readFileSync(join(other, 'config.json'), 'utf8')).vault, join(home, 'private'));
  assert.equal(run(script, ['ensure'], home, { SECOND_BRAIN_HOME: other }).stdout.trim(), join(home, 'private'));
  const r = run(script, ['init', '--vault', '~/private'], home);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /already names the vault/);
});

test('a relative vault path, the home folder, a relative SECOND_BRAIN_HOME and a bad threshold are refused', () => {
  const home = scratch();
  assert.match(run(script, ['init', '--vault', 'brain'], home).stderr, /must be absolute/);
  for (const vault of ['~', '~/', '/']) assert.match(run(script, ['init', '--vault', vault], home).stderr, /a folder of its own/, vault);
  assert.match(run(script, ['init', '--vault', '~/brain'], home, { SECOND_BRAIN_HOME: 'conf' }).stderr, /SECOND_BRAIN_HOME must be an absolute path/);
  mkdirSync(join(home, '.config/second-brain'), { recursive: true });
  writeFileSync(join(home, '.config/second-brain/config.json'), JSON.stringify({ vault: '~/brain', thresholds: { days: -1 } }));
  assert.match(run(script, ['ensure'], home).stderr, /thresholds\.days must be a number of 0 or more/);
});

test('on macOS the vault is refused under ~/Desktop and ~/Documents, also through a symlink', { skip: process.platform !== 'darwin' }, () => {
  const home = scratch();
  mkdirSync(join(home, 'Documents'));
  symlinkSync(join(home, 'Documents'), join(home, 'docs'));
  symlinkSync(join(home, 'Documents/missing'), join(home, 'dangling'));
  for (const vault of ['~/Desktop/brain', '~/Documents', '~/documents/brain', '~/docs/brain', '~/dangling']) {
    const r = run(script, ['init', '--vault', vault], home);
    assert.equal(r.status, 1, vault);
    assert.match(r.stderr, /macOS privacy protection blocks scheduled jobs/, vault);
  }
  assert.ok(!existsSync(join(home, '.config/second-brain/config.json')));
  assert.equal(run(script, ['init', '--vault', '~/Desktopper'], home).status, 0);
});

test('a vault that cannot be created leaves no config behind', () => {
  const home = scratch();
  mkdirSync(join(home, 'locked'));
  chmodSync(join(home, 'locked'), 0o500);
  const r = run(script, ['init', '--vault', '~/locked/brain'], home);
  chmodSync(join(home, 'locked'), 0o700);
  assert.equal(r.status, 1);
  assert.ok(!existsSync(join(home, '.config/second-brain/config.json')));
});

test('the hook fills in the configured vault, refuses a missing one, or says none is set up', () => {
  const home = scratch();
  const event = JSON.stringify({ hook_event_name: 'SessionStart' });
  const none = JSON.parse(run(hook, [], home, {}, event).stdout).hookSpecificOutput;
  assert.equal(none.hookEventName, 'SessionStart');
  assert.match(none.additionalContext, /no vault set up yet/);
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  rmSync(join(home, 'brain/rules.md'));
  writeFileSync(join(home, 'brain/goals.md'), '# Goals\n\n## Launch the billing page\n');
  const some = JSON.parse(run(hook, [], home, {}, event).stdout).hookSpecificOutput;
  assert.ok(some.additionalContext.includes(`vault: ${join(home, 'brain')}`), some.additionalContext);
  assert.ok(some.additionalContext.includes('## Launch the billing page'), some.additionalContext);
  assert.ok(some.additionalContext.includes("under your employer's rules"), some.additionalContext);
  assert.ok(existsSync(join(home, 'brain/rules.md')));
  rmSync(join(home, 'brain'), { recursive: true });
  const gone = JSON.parse(run(hook, [], home, {}, event).stdout).hookSpecificOutput;
  assert.match(gone.additionalContext, /is missing/);
  assert.ok(!existsSync(join(home, 'brain')));
});
