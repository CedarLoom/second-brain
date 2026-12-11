import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'vitest';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
const entry = fileURLToPath(new URL('../hooks/hook.mjs', import.meta.url));
const daily = fileURLToPath(new URL('../scripts/daily.mjs', import.meta.url));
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
  assert.deepEqual(JSON.parse(readFileSync(join(home, '.config/second-brain/config.json'), 'utf8')), { vault: join(home, 'brain'), thresholds: {}, templates: [] });
  for (const p of ['inbox', 'archive', 'projects', 'people', 'daily', 'research', 'poc', 'goals.md', 'rules.md']) {
    assert.ok(existsSync(join(home, 'brain', p)), p);
  }
  assert.match(readFileSync(join(home, 'brain/rules.md'), 'utf8'), /^## Employer rules\n\n## Your rules\n$/m);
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

test('on macOS the exports folder is refused under ~/Documents, and inside the vault in another letter case', { skip: process.platform !== 'darwin' }, () => {
  for (const [path, message, dir] of [['~/Documents/exports', /macOS privacy protection/, 'Documents/exports'], ['~/BRAIN/exports', /may not hold the vault/, 'brain/exports']]) {
    const home = exportsHome(path);
    mkdirSync(join(home, 'Documents/exports'), { recursive: true });
    mkdirSync(join(home, 'brain/exports'), { recursive: true });
    const r = run(script, ['exports'], home);
    assert.equal(r.status, 1, path);
    assert.match(r.stderr, message, path);
    assert.ok(!existsSync(join(home, dir, 'topics.txt')), path);
  }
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

test('inbox copies a handed-over item into its project folder or general/, never over a file, and makes no folder without a note', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const vault = join(home, 'brain');
  writeFileSync(join(vault, 'projects/web-shop.md'), '# web-shop\n');
  writeFileSync(join(vault, 'projects/linked.md'), '# linked\n');
  // A note named General.md still gives no second general folder.
  writeFileSync(join(vault, 'projects/General.md'), '# General\n');
  const mail = join(home, 'mail.eml');
  writeFileSync(mail, 'Subject: Checkout\n');
  utimesSync(mail, new Date('2026-12-01T10:00:00Z'), new Date('2026-12-01T10:00:00Z'));

  const first = run(script, ['inbox', 'web-shop', mail], home);
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, `${join(vault, 'inbox/web-shop/mail.eml')}\n`);
  assert.equal(run(script, ['inbox', 'web-shop', mail], home).stdout, `${join(vault, 'inbox/web-shop/mail-1.eml')}\n`);
  assert.equal(readFileSync(mail, 'utf8'), 'Subject: Checkout\n');
  assert.equal(readFileSync(join(vault, 'inbox/web-shop/mail.eml'), 'utf8'), 'Subject: Checkout\n');
  assert.equal(statSync(join(vault, 'inbox/web-shop/mail.eml')).mtime.toISOString(), '2026-12-01T10:00:00.000Z');

  const day = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  assert.equal(run(script, ['inbox', 'general', '--text'], home, {}, 'first paste').stdout, `${join(vault, `inbox/general/${day}.md`)}\n`);
  assert.equal(run(script, ['inbox', 'general', '--text'], home, {}, 'second paste').stdout, `${join(vault, `inbox/general/${day}-1.md`)}\n`);
  assert.equal(readFileSync(join(vault, `inbox/general/${day}.md`), 'utf8'), 'first paste');

  // No note, the skipped folder in any case, a path, a dot-name, a file already in the vault, a symlinked inbox folder.
  const outside = join(home, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(vault, 'inbox/linked'));
  for (const args of [['billing', mail], ['skipped', mail], ['Skipped', mail], ['../x', mail], ['a/b', mail], ['.x', mail],
    ['General', mail], ['general', join(vault, 'inbox/web-shop/mail.eml')], ['linked', mail], ['general', '--text']]) {
    // The last case has no text on standard input.
    const r = run(script, ['inbox', ...args], home, {}, args[1] === '--text' ? '' : 'x');
    assert.equal(r.status, 1, args.join(' '));
  }
  assert.deepEqual(readdirSync(join(vault, 'inbox')).sort(), ['general', 'linked', 'web-shop']);
  assert.deepEqual(readdirSync(join(vault, 'inbox/general')).sort(), [`${day}-1.md`, `${day}.md`]);
  assert.deepEqual(readdirSync(join(vault, 'inbox/web-shop')).sort(), ['mail-1.eml', 'mail.eml']);
  assert.deepEqual(readdirSync(outside), []);
});

test('inbox saves several files and the files of a folder in one call, and a bad item stops none of the others', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const vault = join(home, 'brain');
  writeFileSync(join(vault, 'projects/web-shop.md'), '# web-shop\n');
  writeFileSync(join(vault, 'projects/api.md'), '# api\n');
  const items = join(home, 'items');
  mkdirSync(join(items, 'export/sub'), { recursive: true });
  for (const [name, text] of [['b.eml', 'b'], ['a.txt', 'a'], ['export/zeta.md', 'zeta'], ['export/alpha.md', 'alpha'], ['export/mid.json', 'mid'],
    ['export/locked.txt', 'locked'], ['export/.DS_Store', 'x'], ['export/sub/deep.txt', 'deep'], ['other/alpha.md', 'other alpha'], ['secret.txt', 'secret']]) {
    mkdirSync(join(items, name, '..'), { recursive: true });
    writeFileSync(join(items, name), text);
  }
  utimesSync(join(items, 'b.eml'), new Date('2026-12-01T10:00:00Z'), new Date('2026-12-01T10:00:00Z'));
  symlinkSync(join(items, 'secret.txt'), join(items, 'export/link.txt'));
  chmodSync(join(items, 'export/locked.txt'), 0o000);
  mkdirSync(join(items, 'empty/sub'), { recursive: true });
  writeFileSync(join(items, 'empty/.hidden'), 'x');
  const at = (name) => join(vault, 'inbox/web-shop', name);

  // Good items only: each path in the order handed over, and exit 0.
  const good = run(script, ['inbox', 'general', join(items, 'b.eml'), join(items, 'a.txt')], home);
  assert.equal(good.status, 0, good.stderr);
  assert.equal(good.stdout, `${join(vault, 'inbox/general/b.eml')}\n${join(vault, 'inbox/general/a.txt')}\n`);

  try {
    const r = run(script, ['inbox', 'web-shop', join(items, 'b.eml'), join(items, 'a.txt'), join(items, 'missing.txt'), join(items, 'export'),
      join(items, 'other/alpha.md'), join(items, 'empty'), join(vault, 'goals.md')], home);
    assert.equal(r.status, 1);
    // In the order handed over, a folder's files by name; the same name from two folders gets -1.
    assert.equal(r.stdout, [at('b.eml'), at('a.txt'), at('alpha.md'), at('mid.json'), at('zeta.md'), at('alpha-1.md')].join('\n') + '\n');
    const errors = r.stderr.split('\n');
    assert.deepEqual(errors.map((e) => e.replace(/^(second-brain: EACCES: permission denied, copyfile '[^']*').*/, '$1')),
      [`no such file or folder: ${join(items, 'missing.txt')}`, `EACCES: permission denied, copyfile '${join(items, 'export/locked.txt')}'`,
        `no files in folder: ${join(items, 'empty')}`, `already in the vault: ${join(vault, 'goals.md')}`, ''].map((m) => m && `second-brain: ${m}`));
  } finally {
    chmodSync(join(items, 'export/locked.txt'), 0o600);
  }
  assert.deepEqual(readdirSync(join(vault, 'inbox/web-shop')).sort(), ['a.txt', 'alpha-1.md', 'alpha.md', 'b.eml', 'mid.json', 'zeta.md']);
  assert.equal(readFileSync(at('alpha.md'), 'utf8'), 'alpha');
  assert.equal(readFileSync(at('alpha-1.md'), 'utf8'), 'other alpha');
  assert.equal(statSync(at('b.eml')).mtime.toISOString(), '2026-12-01T10:00:00.000Z');
  assert.equal(readFileSync(join(items, 'export/zeta.md'), 'utf8'), 'zeta');
  assert.deepEqual(readdirSync(join(vault, 'inbox')).sort(), ['general', 'web-shop']);

  // A bad inbox folder fails before any copy; a call whose every item fails makes no folder; a vault path in another
  // letter case is still in the vault (macOS volumes fold case; elsewhere the path does not exist).
  for (const args of [['billing', join(items, 'a.txt'), join(items, 'export')], ['api', join(items, 'missing.txt')],
    ['api', join(home, 'BRAIN/projects'), join(home, 'Brain/goals.md')]]) {
    const r = run(script, ['inbox', ...args], home);
    assert.equal(r.status, 1, args.join(' '));
    assert.equal(r.stdout, '');
  }
  assert.deepEqual(readdirSync(join(vault, 'inbox')).sort(), ['general', 'web-shop']);
});

// A vault at ~/brain with the project notes, and the config naming the exports folder when given.
function exportsHome(exportsPath, notes = ['web-shop', 'billing']) {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  for (const n of notes) writeFileSync(join(home, 'brain/projects', `${n}.md`), `# ${n}\n`);
  const file = join(home, '.config/second-brain/config.json');
  if (exportsPath !== undefined) writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), exports: exportsPath }));
  return home;
}

// Writes the file with a modification time an hour ago, so the exports run takes it as settled.
function exported(path, text) {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  const old = new Date(Date.now() - 3600000);
  utimesSync(path, old, old);
}

test('exports files each topic into its project folder or general/, moves the original to _done/ and lists the project names', () => {
  const home = exportsHome('~/exports');
  const vault = join(home, 'brain');
  const ex = join(home, 'exports');
  exported(join(ex, 'web-shop/2026-12-10-cart.md'), 'Cart limits\n');
  exported(join(ex, 'unknown/2026-12-10-b.TXT'), 'B\n');
  exported(join(ex, 'general/c.md'), 'C\n');
  exported(join(ex, 'Skipped/d.md'), 'D\n');
  exported(join(ex, 'web-shop/scan.pdf'), 'pdf');
  exported(join(ex, 'web-shop/.hidden.md'), 'hidden');
  exported(join(ex, 'top.md'), 'top');
  exported(join(ex, '_done/old/e.md'), 'E');
  exported(join(home, 'outside/f.md'), 'outside');
  symlinkSync(join(home, 'outside/f.md'), join(ex, 'web-shop/link.md'));
  symlinkSync(join(home, 'outside'), join(ex, 'linked'));
  writeFileSync(join(ex, 'web-shop/fresh.md'), 'still being written');
  chmodSync(join(ex, 'web-shop/2026-12-10-cart.md'), 0o777);
  exported(join(ex, 'x\ny/g.md'), 'G');
  // The daily plan trims a leading space, so it could not name the copy in inbox/ api/.
  writeFileSync(join(vault, 'projects/ api.md'), '# api\n');
  exported(join(ex, ' api/h.md'), 'H');

  const r = run(script, ['exports'], home);
  assert.equal(r.status, 0, r.stderr);
  const line = (src, dest, done) => `copied "${join(ex, src)}" to "${join(vault, 'inbox', dest)}", moved it to "${join(ex, '_done', done)}"`;
  assert.equal(r.stdout, [
    `left "${join(ex, ' api')}"`,
    line('Skipped/d.md', 'general/d.md', 'Skipped/d.md'),
    line('general/c.md', 'general/c.md', 'general/c.md'),
    line('unknown/2026-12-10-b.TXT', 'general/2026-12-10-b.TXT', 'unknown/2026-12-10-b.TXT'),
    line('web-shop/2026-12-10-cart.md', 'web-shop/2026-12-10-cart.md', 'web-shop/2026-12-10-cart.md'),
    `left "${join(ex, 'web-shop/fresh.md')}": changed within the last minute`,
    `left "${join(ex, 'web-shop/link.md')}"`,
    `left "${join(ex, 'web-shop/scan.pdf')}"`,
    `left ${JSON.stringify(join(ex, 'x\ny'))}`,
    `wrote "${join(ex, 'topics.txt')}"`,
  ].join('\n') + '\n');
  assert.equal(readFileSync(join(vault, 'inbox/web-shop/2026-12-10-cart.md'), 'utf8'), 'Cart limits\n');
  // The plugin's mode, not the writer's.
  assert.equal(statSync(join(vault, 'inbox/web-shop/2026-12-10-cart.md')).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(join(vault, 'inbox')).sort(), ['general', 'web-shop']);
  assert.deepEqual(readdirSync(join(vault, 'inbox/general')).sort(), ['2026-12-10-b.TXT', 'c.md', 'd.md']);
  assert.deepEqual(readdirSync(join(ex, 'web-shop')).sort(), ['.hidden.md', 'fresh.md', 'link.md', 'scan.pdf']);
  assert.deepEqual(readdirSync(join(ex, 'unknown')), []);
  assert.deepEqual(readdirSync(join(ex, 'x\ny')), ['g.md']);
  assert.deepEqual(readdirSync(join(ex, ' api')), ['h.md']);
  assert.equal(readFileSync(join(ex, '_done/web-shop/2026-12-10-cart.md'), 'utf8'), 'Cart limits\n');
  assert.deepEqual(readdirSync(join(ex, '_done')).sort(), ['Skipped', 'general', 'old', 'unknown', 'web-shop']);
  assert.equal(readFileSync(join(ex, '_done/old/e.md'), 'utf8'), 'E');
  assert.equal(readFileSync(join(ex, 'top.md'), 'utf8'), 'top');
  assert.deepEqual(readdirSync(join(home, 'outside')), ['f.md']);
  assert.equal(readFileSync(join(ex, 'topics.txt'), 'utf8'), 'billing\nweb-shop\n');
});

test('an exported file filed before is copied under a free name and listed as a duplicate; topics.txt follows the notes', () => {
  const home = exportsHome('~/exports');
  const vault = join(home, 'brain');
  const ex = join(home, 'exports');
  exported(join(ex, 'web-shop/a.md'), 'Same\n');
  assert.equal(run(script, ['exports'], home).status, 0);
  exported(join(ex, 'web-shop/a.md'), 'Same\n');
  writeFileSync(join(vault, 'projects/api.md'), '# api\n');
  writeFileSync(join(vault, 'projects/_done.md'), '# _done\n');
  const r = run(script, ['exports'], home);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(vault, 'inbox/web-shop')).sort(), ['a-1.md', 'a.md']);
  assert.deepEqual(readdirSync(join(ex, '_done/web-shop')).sort(), ['a-1.md', 'a.md']);
  const dup = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/daily.mjs', import.meta.url)), 'duplicates'], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.equal(dup.stdout, '["web-shop/a.md","inbox/web-shop/a-1.md"]\n');
  assert.equal(readFileSync(join(ex, 'topics.txt'), 'utf8'), 'api\nbilling\nweb-shop\n');
});

test('an exports file that cannot be copied stays where it is, and a symlinked _done/ moves nothing', () => {
  const home = exportsHome('~/exports');
  const vault = join(home, 'brain');
  const ex = join(home, 'exports');
  exported(join(ex, 'web-shop/a.md'), 'A');
  exported(join(ex, 'web-shop/locked.md'), 'L');
  chmodSync(join(ex, 'web-shop/locked.md'), 0);
  // A second link to a vault note would show the note to the writer through its copy in _done/.
  linkSync(join(vault, 'goals.md'), join(ex, 'web-shop/goals.md'));
  utimesSync(join(ex, 'web-shop/goals.md'), new Date(Date.now() - 3600000), new Date(Date.now() - 3600000));
  try {
    const r = run(script, ['exports'], home);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /locked\.md" stays: EACCES/);
    assert.match(r.stderr, /goals\.md" stays: not a regular file with one link/);
  } finally {
    chmodSync(join(ex, 'web-shop/locked.md'), 0o600);
  }
  rmSync(join(ex, 'web-shop/goals.md'));
  assert.deepEqual(readdirSync(join(ex, 'web-shop')), ['locked.md']);
  assert.deepEqual(readdirSync(join(ex, '_done/web-shop')), ['a.md']);
  assert.deepEqual(readdirSync(join(vault, 'inbox/web-shop')), ['a.md']);

  rmSync(join(ex, '_done'), { recursive: true });
  symlinkSync(join(vault, 'projects'), join(ex, '_done'));
  const r = run(script, ['exports'], home);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /locked\.md" stays: not a folder: _done/);
  assert.deepEqual(readdirSync(join(ex, 'web-shop')), ['locked.md']);
  assert.deepEqual(readdirSync(join(vault, 'projects')).sort(), ['billing.md', 'web-shop.md']);
  assert.deepEqual(readdirSync(join(vault, 'inbox/web-shop')), ['a.md']);
});

test('an exports folder that holds or lies in the vault or the config folder, is the home folder through a symlink, or is missing, changes nothing; none set prints nothing', () => {
  for (const [path, message] of [['~/brain/exports', /may not hold the vault/], ['~/brain', /may not hold the vault/], ['~/.config', /may not hold the vault/],
    ['~', /a folder of its own/], ['~/home-link', /a folder of its own/], ['exports', /must be absolute/], ['~/missing', /is missing or not a folder/]]) {
    const home = exportsHome(path);
    symlinkSync(home, join(home, 'home-link'));
    exported(join(home, 'brain/exports/web-shop/a.md'), 'A');
    const r = run(script, ['exports'], home);
    assert.equal(r.status, 1, path);
    assert.match(r.stderr, message, path);
    assert.equal(r.stdout, '', path);
    assert.ok(!existsSync(join(home, 'missing')), path);
    assert.deepEqual(readdirSync(join(home, 'brain/inbox')), [], path);
    assert.ok(!existsSync(join(home, 'brain/exports/topics.txt')), path);
    // Only the exports step stops; the other scripts read the config as before.
    assert.equal(run(script, ['ensure'], home).status, 0, path);
  }
  const r = run(script, ['exports'], exportsHome(undefined));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
});

test('the hook fills in the configured vault, refuses a missing one, or says none is set up', () => {
  const home = scratch();
  const event = JSON.stringify({ hook_event_name: 'SessionStart' });
  const none = JSON.parse(run(entry, ['--host', 'claude-code', 'start'], home, {}, event).stdout).hookSpecificOutput;
  assert.equal(none.hookEventName, 'SessionStart');
  assert.match(none.additionalContext, /no vault set up yet/);
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  rmSync(join(home, 'brain/rules.md'));
  writeFileSync(join(home, 'brain/goals.md'), '# Goals\n\n## Launch the billing page\n');
  const some = JSON.parse(run(entry, ['--host', 'claude-code', 'start'], home, {}, event).stdout).hookSpecificOutput;
  assert.ok(some.additionalContext.includes(`vault: ${join(home, 'brain')}`), some.additionalContext);
  assert.ok(some.additionalContext.includes('## Launch the billing page'), some.additionalContext);
  assert.ok(some.additionalContext.includes("under your employer's rules"), some.additionalContext);
  assert.ok(existsSync(join(home, 'brain/rules.md')));
  rmSync(join(home, 'brain'), { recursive: true });
  const gone = JSON.parse(run(entry, ['--host', 'claude-code', 'start'], home, {}, event).stdout).hookSpecificOutput;
  assert.match(gone.additionalContext, /is missing/);
  assert.ok(!existsSync(join(home, 'brain')));
});

test('the end hook writes one pointer into the configured inbox, and nothing without a config or with a path as session id', () => {
  const home = scratch();
  const event = (id) => JSON.stringify({ hook_event_name: 'SessionEnd', session_id: id, transcript_path: '/t/abc.jsonl', cwd: '/work/web-shop', reason: 'exit' });
  const none = run(entry, ['--host', 'claude-code', 'end'], home, {}, event('abc'));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, '');
  assert.deepEqual(readdirSync(home), []);
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const bad = run(entry, ['--host', 'claude-code', 'end'], home, {}, event('../../x'));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /unusable session id/);
  assert.equal(run(entry, ['--host', 'claude-code', 'end'], home, {}, event('..')).status, 1);
  assert.deepEqual(readdirSync(join(home, 'brain/inbox')), []);
  const r = run(entry, ['--host', 'claude-code', 'end'], home, {}, event('abc'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '');
  const [file, ...rest] = readdirSync(join(home, 'brain/inbox'));
  assert.deepEqual(rest, []);
  assert.match(file, /^session-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-claude-code-abc\.json$/);
  const { ended_at, ...pointer } = JSON.parse(readFileSync(join(home, 'brain/inbox', file), 'utf8'));
  assert.deepEqual(pointer, { agent: 'claude-code', project: 'web-shop', session_id: 'abc', transcript_path: '/t/abc.jsonl' });
  assert.ok(Math.abs(Date.parse(ended_at) - Date.now()) < 60_000, ended_at);
});

test('on Antigravity the first Stop of a conversation writes its one pointer, marked outside the vault', () => {
  const home = scratch();
  const stop = (id, extra = {}) => JSON.stringify({ hookEventName: 'Stop', conversationId: id, transcriptPath: '/t/c1/transcript.jsonl', cwd: '/work/web-shop', executionNum: 0, fullyIdle: true, ...extra });
  const none = run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c1'));
  assert.equal(none.status, 0, none.stderr);
  assert.equal(none.stdout, '{"decision":"stop"}');
  assert.deepEqual(readdirSync(home), []);
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const inbox = join(home, 'brain/inbox');
  // A missing vault fails the Stop and leaves no mark, so the next Stop after it is back writes the pointer.
  rmSync(join(home, 'brain'), { recursive: true });
  const gone = run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c1'));
  assert.equal(gone.status, 1);
  assert.match(gone.stderr, /is missing/);
  assert.ok(!existsSync(join(home, '.config/second-brain/antigravity/c1')));
  mkdirSync(join(home, 'brain'));
  for (const extra of [{}, { executionNum: 1 }, {}]) {
    const r = run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c1', extra));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '{"decision":"stop"}');
  }
  const [file, ...rest] = readdirSync(inbox);
  assert.deepEqual(rest, []);
  assert.match(file, /^session-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z-antigravity-c1\.json$/);
  const { ended_at, ...pointer } = JSON.parse(readFileSync(join(inbox, file), 'utf8'));
  assert.deepEqual(pointer, { agent: 'antigravity', project: 'web-shop', session_id: 'c1', transcript_path: '/t/c1/transcript.jsonl' });
  assert.ok(Math.abs(Date.parse(ended_at) - Date.now()) < 60_000, ended_at);
  assert.deepEqual(readdirSync(join(home, '.config/second-brain/antigravity')), ['c1']);
  // Once the daily run moved the pointer out of inbox/, a later Stop still writes nothing.
  rmSync(join(inbox, file));
  assert.equal(run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c1')).status, 0);
  assert.deepEqual(readdirSync(inbox), []);
  // A conversation that has its pointer needs no vault on later Stops.
  rmSync(join(home, 'brain'), { recursive: true });
  assert.equal(run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c1')).status, 0);
  mkdirSync(join(home, 'brain'));
  // Another conversation gets its own pointer; without cwd its project is the workspace folder, never the plugin folder.
  assert.equal(run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c2', { rootConversationId: 'c2', cwd: undefined, workspacePaths: ['/work/api'] })).status, 0);
  const [other] = readdirSync(inbox);
  assert.equal(JSON.parse(readFileSync(join(inbox, other), 'utf8')).project, 'api');
  // A subagent's Stop in that conversation writes nothing.
  assert.equal(run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('s1', { rootConversationId: 'c2' })).status, 0);
  assert.deepEqual(readdirSync(inbox), [other]);
  // A pointer that cannot be written takes its mark back, so a later Stop retries.
  chmodSync(inbox, 0o500);
  try {
    assert.equal(run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('c3')).status, 1);
  } finally {
    chmodSync(inbox, 0o700);
  }
  const bad = run(entry, ['--host', 'antigravity', 'end'], home, {}, stop('../x'));
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /unusable session id/);
  assert.deepEqual(readdirSync(join(home, '.config/second-brain')).sort(), ['antigravity', 'config.json']);
  assert.deepEqual(readdirSync(join(home, '.config/second-brain/antigravity')).sort(), ['c1', 'c2']);
});

test('a host the entry has no shape for writes the same pointer from sessionId, conversation_id and transcriptPath', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const inbox = join(home, 'brain/inbox');
  for (const [host, payload] of [
    ['gemini', { hook_event_name: 'SessionEnd', sessionId: 's1', transcriptPath: '/t.jsonl', cwd: '/w/p' }],
    ['cursor', { hook_event_name: 'stop', conversation_id: 's1', transcript_path: '/t.jsonl', cwd: '/w/p' }],
  ]) {
    const r = run(entry, ['--host', host, 'end'], home, {}, JSON.stringify(payload));
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, '');
    const [file] = readdirSync(inbox).filter((f) => f.endsWith(`-${host}-s1.json`));
    const { ended_at, ...pointer } = JSON.parse(readFileSync(join(inbox, file), 'utf8'));
    assert.deepEqual(pointer, { agent: host, project: 'p', session_id: 's1', transcript_path: '/t.jsonl' });
  }
  const start = JSON.parse(run(entry, ['--host', 'gemini', 'start'], home, {}, '{"hook_event_name":"SessionStart"}').stdout);
  assert.match(start.hookSpecificOutput.additionalContext, /^second-brain vault: /);
  for (const args of [[], ['--host'], ['--host', '../x', 'end'], ['--host', 'codex'], ['--host', 'codex', 'stop'], ['--host', 'codex', 'end', 'more']]) {
    const r = run(entry, args, home, {}, '{}');
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /usage: hook\.mjs --host <name> start\|end/);
  }
  assert.equal(readdirSync(inbox).length, 2);
});

test('a pointer written without a transcript path is completed by the daily resolver, which changes nothing', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const inbox = join(home, 'brain/inbox');
  const claude = join(home, '.claude/projects/-w-p/a1.jsonl');
  const codex = join(home, '.codex/sessions/2026/12/09/rollout-2026-12-09T10-00-00-x1.jsonl');
  const archived = join(home, '.codex/archived_sessions/rollout-2026-12-01T10-00-00-x2.jsonl');
  // A rollout whose id only ends in x4 is another session's.
  const decoy = join(home, '.codex/sessions/2026/12/09/rollout-2026-12-09T11-00-00-other-x4.jsonl');
  for (const f of [claude, codex, archived, decoy]) {
    mkdirSync(join(f, '..'), { recursive: true });
    writeFileSync(f, '{}\n');
  }
  // A day folder this user cannot read holds back no other pointer.
  mkdirSync(join(home, '.codex/sessions/2026/12/10'), { mode: 0o000 });
  // An empty transcript path counts as none.
  for (const [host, id] of [['claude-code', 'a1'], ['codex', 'x1'], ['codex', 'x2'], ['codex', 'x3'], ['codex', 'x4']]) {
    const r = run(entry, ['--host', host, 'end'], home, {}, JSON.stringify({ hook_event_name: 'SessionEnd', session_id: id, transcript_path: id === 'x2' ? '' : undefined, cwd: '/w/p' }));
    assert.equal(r.status, 0, r.stderr);
  }
  // A pointer with its path, and hand-written ones whose id is a path or a pattern, get no line.
  writeFileSync(join(inbox, 'given.json'), JSON.stringify({ agent: 'claude-code', session_id: 'a1', transcript_path: '/t.jsonl' }));
  for (const id of ['../a1', '*', 'a*']) writeFileSync(join(inbox, `odd-${id.replace(/\W/g, '_')}.json`), JSON.stringify({ agent: 'claude-code', session_id: id, transcript_path: null }));
  writeFileSync(join(inbox, 'notes.json'), 'not json');
  const before = readdirSync(inbox).sort().map((f) => [f, readFileSync(join(inbox, f), 'utf8')]);
  const pointers = Object.fromEntries(before.filter(([f]) => f.startsWith('session-')).map(([f, text]) => [JSON.parse(text).session_id, [f, JSON.parse(text)]]));
  for (const [, p] of Object.values(pointers)) assert.equal(p.transcript_path, null);
  const r = run(daily, ['transcripts'], home);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n').map((l) => JSON.parse(l)).sort(), [
    [pointers.a1[0], claude],
    [pointers.x1[0], codex],
    [pointers.x2[0], archived],
  ].sort());
  assert.deepEqual(readdirSync(inbox).sort().map((f) => [f, readFileSync(join(inbox, f), 'utf8')]), before);
  chmodSync(join(home, '.codex/sessions/2026/12/10'), 0o700);
});

// A vault at ~/brain whose config has the given sessions value.
function brainWith(sessions) {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  const file = join(home, '.config/second-brain/config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), sessions }));
  return home;
}
const endEvent = (id, cwd) => JSON.stringify({ hook_event_name: 'SessionEnd', session_id: id, transcript_path: `/t/${id}.jsonl`, cwd, reason: 'exit' });
const stopEvent = (id, extra) => JSON.stringify({ hookEventName: 'Stop', conversationId: id, transcriptPath: `/t/${id}.jsonl`, fullyIdle: true, ...extra });

test('with sessions off no agent writes a pointer or a mark, and a missing vault stays missing', () => {
  const home = brainWith('off');
  rmSync(join(home, 'brain'), { recursive: true });
  for (const [args, input, stdout] of [
    [['claude-code'], endEvent('a1', '/work/web'), ''],
    [['codex'], endEvent('x1', '/work/web'), ''],
    [['antigravity'], stopEvent('c1', { cwd: '/work/web' }), '{"decision":"stop"}'],
  ]) {
    const r = run(entry, ['--host', ...args, 'end'], home, {}, input);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, stdout);
  }
  assert.ok(!existsSync(join(home, 'brain')));
  assert.deepEqual(readdirSync(join(home, '.config/second-brain')), ['config.json']);
});

test('with sessions allow only a session whose every folder lies in a listed folder writes its pointer', () => {
  const home = brainWith({ allow: ['~/work/web/', '/srv/api'] });
  const inbox = join(home, 'brain/inbox');
  for (const [args, input, env] of [
    [['claude-code'], endEvent('a1', join(home, 'work/web')), { CLAUDE_PROJECT_DIR: join(home, 'work/web') }],
    [['codex'], endEvent('x1', '/srv/api/sub'), {}],
    [['antigravity'], stopEvent('c1', { cwd: '/srv/api', workspacePaths: ['/srv/api'] }), {}],
  ]) {
    const r = run(entry, ['--host', ...args, 'end'], home, env, input);
    assert.equal(r.status, 0, r.stderr);
  }
  assert.deepEqual(readdirSync(inbox).map((f) => f.replace(/^session-[\dT-]+Z-/, '')).sort(), ['antigravity-c1.json', 'claude-code-a1.json', 'codex-x1.json']);
  // Without the vault, a hook that reached it would fail: these sessions must stop before it.
  rmSync(join(home, 'brain'), { recursive: true });
  mkdirSync(join(home, 'work/web'), { recursive: true });
  mkdirSync(join(home, 'secret'));
  symlinkSync(join(home, 'secret'), join(home, 'work/web/client'));
  for (const [args, input, env] of [
    [['claude-code'], endEvent('a2', join(home, 'work/web-shop')), {}],
    [['claude-code'], endEvent('a3', `${join(home, 'work/web')}/../hr`), {}],
    // A symlink in the listed folder that leads out of it.
    [['claude-code'], endEvent('a6', join(home, 'work/web/client')), {}],
    [['claude-code'], endEvent('a4', 'work/web'), {}],
    // Started in the home folder, then cd into the listed one.
    [['claude-code'], endEvent('a5', join(home, 'work/web')), { CLAUDE_PROJECT_DIR: home }],
    [['codex'], endEvent('x2', '/srv/apis'), {}],
    [['antigravity'], stopEvent('c2', {}), {}],
    [['antigravity'], stopEvent('c3', { cwd: '/srv/api', workspacePaths: ['/srv/api', '/home/secret'] }), {}],
  ]) {
    const r = run(entry, ['--host', ...args, 'end'], home, env, input);
    assert.equal(r.status, 0, `${input}: ${r.stderr}`);
  }
  assert.ok(!existsSync(join(home, 'brain')));
  assert.deepEqual(readdirSync(join(home, '.config/second-brain/antigravity')), ['c1']);
});

test('a listed folder that no longer resolves leaves the others in force', () => {
  const home = brainWith({ allow: ['~/stale/project', '~/work'] });
  // stale is a file, so stale/project fails to resolve with ENOTDIR.
  writeFileSync(join(home, 'stale'), '');
  for (const [id, cwd] of [['a1', join(home, 'work/web')], ['a2', join(home, 'other')]]) {
    const r = run(entry, ['--host', 'codex', 'end'], home, {}, endEvent(id, cwd));
    assert.equal(r.status, 0, r.stderr);
  }
  assert.deepEqual(readdirSync(join(home, 'brain/inbox')).map((f) => f.replace(/^session-[\dT-]+Z-/, '')), ['codex-a1.json']);
});

test('a sessions value other than off or a list of absolute folders stops the end hook before it writes', () => {
  for (const sessions of ['on', [], {}, null, { allow: '/w' }, { allow: [1] }, { allow: ['work/web'] }, { allow: [''] }, { allow: ['/w'], deny: ['/x'] }]) {
    const home = brainWith(sessions);
    const r = run(entry, ['--host', 'claude-code', 'end'], home, {}, endEvent('a1', '/w'));
    assert.equal(r.status, 1, JSON.stringify(sessions));
    assert.match(r.stderr, /sessions must be "off" or \{"allow"/);
    assert.deepEqual(readdirSync(join(home, 'brain/inbox')), []);
  }
});

test('the where pack refuses to switch on while sessions is off', () => {
  const home = brainWith('off');
  const file = join(home, '.config/second-brain/config.json');
  const before = readFileSync(file, 'utf8');
  const r = run(script, ['templates', 'add', 'where'], home);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /template "where" needs session pointers, and sessions is "off"/);
  assert.equal(readFileSync(file, 'utf8'), before);
  const allowed = brainWith({ allow: ['/w'] });
  assert.equal(run(script, ['templates', 'add', 'where'], allowed).stdout.trim(), 'where');
});

test('while offline is on, ensure --online fails with the reason; off allows it again and keeps the other keys', () => {
  const home = scratch();
  assert.equal(run(script, ['init', '--vault', '~/brain'], home).status, 0);
  assert.equal(run(script, ['ensure', '--online'], home).stdout.trim(), join(home, 'brain'));
  assert.equal(run(script, ['offline', 'on'], home).stdout.trim(), 'offline on');
  const file = join(home, '.config/second-brain/config.json');
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { vault: join(home, 'brain'), thresholds: {}, templates: [], offline: true });
  const r = run(script, ['ensure', '--online'], home);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /offline is on in .*config\.json, so this skill stops before any network call/);
  assert.equal(run(script, ['ensure'], home).stdout.trim(), join(home, 'brain'));
  assert.equal(run(script, ['offline', 'off'], home).stdout.trim(), 'offline off');
  assert.equal(run(script, ['ensure', '--online'], home).status, 0);
});

test('an offline value other than true or false stops ensure --online', () => {
  for (const offline of ['true', 1, null]) {
    const home = brainWith(undefined);
    const file = join(home, '.config/second-brain/config.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), offline }));
    const r = run(script, ['ensure', '--online'], home);
    assert.equal(r.status, 1, JSON.stringify(offline));
    assert.match(r.stderr, /offline must be true or false/);
  }
});

test('the hook names roles mode only while people is roles', () => {
  const home = brainWith(undefined);
  const event = JSON.stringify({ hook_event_name: 'SessionStart' });
  const context = () => JSON.parse(run(entry, ['--host', 'claude-code', 'start'], home, {}, event).stdout).hookSpecificOutput.additionalContext;
  assert.doesNotMatch(context(), /people: roles/);
  const file = join(home, '.config/second-brain/config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), people: 'roles' }));
  assert.ok(context().includes('second-brain people: roles. Write each person as a group label, by People modes in the core file; never a name.'), context());
});

test('a people value other than names or roles, or a dashboard value other than on or off, stops the scripts', () => {
  for (const [key, value, error] of [['people', 'Roles', /people must be "names" or "roles"/], ['people', null, /people must be/], ['dashboard', false, /dashboard must be "on" or "off"/], ['dashboard', null, /dashboard must be/]]) {
    const home = brainWith(undefined);
    const file = join(home, '.config/second-brain/config.json');
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), [key]: value }));
    const r = run(script, ['ensure'], home);
    assert.equal(r.status, 1, key);
    assert.match(r.stderr, error);
  }
});

test('init --offline writes offline in the new config, and sets it in an existing one', () => {
  const home = scratch();
  const file = join(home, '.config/second-brain/config.json');
  assert.equal(run(script, ['init', '--vault', '~/brain', '--offline'], home).stdout.trim(), join(home, 'brain'));
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { vault: join(home, 'brain'), thresholds: {}, templates: [], offline: true });
  assert.equal(run(script, ['ensure', '--online'], home).status, 1);
  const existing = scratch();
  const existingFile = join(existing, '.config/second-brain/config.json');
  assert.equal(run(script, ['init', '--vault', '~/brain'], existing).status, 0);
  assert.equal(run(script, ['init', '--vault', '~/brain', '--offline'], existing).status, 0);
  assert.deepEqual(JSON.parse(readFileSync(existingFile, 'utf8')), { vault: join(existing, 'brain'), thresholds: {}, templates: [], offline: true });
});

test('a folder project takes inbox items and exports like a flat one, and topics.txt lists it once', () => {
  const home = exportsHome('~/exports', ['flat']);
  const vault = join(home, 'brain');
  mkdirSync(join(vault, 'projects/big/designs'), { recursive: true });
  writeFileSync(join(vault, 'projects/big/big.md'), '# big\n');
  writeFileSync(join(vault, 'projects/big/designs/cart.md'), '# cart\n');
  // A folder without its project note is no project.
  mkdirSync(join(vault, 'projects/loose'));
  writeFileSync(join(vault, 'projects/loose/notes.md'), '# notes\n');
  writeFileSync(join(home, 'a.txt'), 'A\n');

  for (const [project, folder] of [['big', 'big'], ['flat', 'flat']]) {
    const r = run(script, ['inbox', project, join(home, 'a.txt')], home);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `${join(vault, 'inbox', folder, 'a.txt')}\n`);
  }
  for (const project of ['loose', 'cart', 'designs']) {
    const r = run(script, ['inbox', project, join(home, 'a.txt')], home);
    assert.equal(r.status, 1);
    assert.match(r.stderr, new RegExp(`no project note projects/${project}\\.md or projects/${project}/${project}\\.md`));
  }

  const ex = join(home, 'exports');
  exported(join(ex, 'big/b.md'), 'B\n');
  exported(join(ex, 'loose/c.md'), 'C\n');
  const r = run(script, ['exports'], home);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(join(vault, 'inbox/big/b.md'), 'utf8'), 'B\n');
  assert.equal(readFileSync(join(vault, 'inbox/general/c.md'), 'utf8'), 'C\n');
  assert.equal(readFileSync(join(ex, 'topics.txt'), 'utf8'), 'big\nflat\n');
});
