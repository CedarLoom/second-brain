import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, cpSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, test } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

// A scratch HOME with a copy of the plugin whose tools.json names only fake paths and commands, and an empty bin
// folder as the whole PATH, so no real installer or app is ever found or run.
function setup(plugins = []) {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  dirs.push(home);
  const plugin = join(home, 'plugin');
  for (const d of ['scripts', 'templates', 'obsidian']) cpSync(join(root, d), join(plugin, d), { recursive: true });
  const bin = join(home, 'bin');
  mkdirSync(bin);
  const fake = {
    detect: { paths: ['~/Apps/Fake.app'], commands: ['fake-obsidian'] },
    install: ['fake-installer', '--cask', 'fake'],
    verify: ['fake-verify'],
  };
  const tools = { obsidian: { name: 'Fake', purpose: 'A test tool', download: 'https://example.com/fake', darwin: fake, linux: fake, plugins } };
  writeFileSync(join(plugin, 'tools.json'), JSON.stringify(tools));
  const run = (script, ...args) =>
    spawnSync(process.execPath, [join(plugin, 'scripts', script), ...args], { env: { PATH: bin, HOME: home }, encoding: 'utf8' });
  // A fake command that records its arguments, one call per line, and exits with the code given.
  const command = (name, code = 0, body = '') => {
    writeFileSync(join(bin, name), `#!/bin/sh\necho "$@" >> "${join(home, `${name}.calls`)}"\n${body}\nexit ${code}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  const calls = (name) => (existsSync(join(home, `${name}.calls`)) ? readFileSync(join(home, `${name}.calls`), 'utf8') : null);
  // The opener runs detached, so its record may land after the script exits.
  const opened = (name, n) => {
    for (let i = 0; i < 100 && (calls(name) ?? '').split('\n').length <= n; i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    return calls(name).split('\n')[n - 1];
  };
  return { home, vault: join(home, 'brain'), run, command, calls, opened };
}

test('the manifest names, per platform, how to detect, install and verify each tool, without sudo', () => {
  const tools = JSON.parse(readFileSync(join(root, 'tools.json'), 'utf8'));
  assert.ok(tools.obsidian);
  for (const p of tools.obsidian.plugins) {
    assert.ok(p.id && p.name && /^\d+\.\d+\.\d+$/.test(p.version), p.id);
    for (const [name, a] of Object.entries(p.assets)) {
      assert.ok(a.url.startsWith('https://github.com/') && a.url.endsWith(`/releases/download/${p.version}/${name}`), a.url);
      assert.match(a.sha256, /^[0-9a-f]{64}$/, a.url);
    }
  }
  for (const [id, t] of Object.entries(tools)) {
    assert.ok(t.name && t.purpose, id);
    assert.match(t.download, /^https:\/\//, id);
    for (const os of ['darwin', 'linux']) {
      const p = t[os];
      assert.ok(Array.isArray(p.detect.paths) && Array.isArray(p.detect.commands) && p.detect.paths.length + p.detect.commands.length > 0, `${id} ${os}`);
      for (const argv of [p.install, p.verify]) {
        assert.ok(argv.length > 0 && argv.every((a) => typeof a === 'string'), `${id} ${os}`);
        assert.ok(!argv.includes('sudo'), `${id} ${os}: ${argv.join(' ')}`);
      }
    }
  }
});

test('a missing tool is listed with its install command, and listing runs nothing', () => {
  const { run, command, calls } = setup();
  command('fake-installer');
  const r = run('tools.mjs');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, 'obsidian\tFake\tmissing\tfake-installer --cask fake\tA test tool\n');
  assert.equal(calls('fake-installer'), null);
});

test('without its installer on the PATH, a missing tool is listed with its download link', () => {
  const { run } = setup();
  assert.equal(run('tools.mjs').stdout, 'obsidian\tFake\tmissing\thttps://example.com/fake\tA test tool\n');
  const r = run('tools.mjs', 'install', 'obsidian');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /download it from https:\/\/example\.com\/fake/);
});

test('a tool is present when its app folder exists or its command is on the PATH', () => {
  const { home, run, command } = setup();
  mkdirSync(join(home, 'Apps/Fake.app'), { recursive: true });
  assert.match(run('tools.mjs').stdout, /^obsidian\tFake\tpresent\t/);
  rmSync(join(home, 'Apps'), { recursive: true });
  command('fake-obsidian');
  assert.match(run('tools.mjs').stdout, /^obsidian\tFake\tpresent\t/);
});

test('install runs the install command, then the verify command, and fails when verify fails', () => {
  const { home, run, command, calls } = setup();
  command('fake-installer', 0, `/bin/mkdir -p "${join(home, 'Apps/Fake.app')}"`);
  command('fake-verify', 1);
  const failed = run('tools.mjs', 'install', 'obsidian');
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /fake-verify failed with exit code 1/);
  command('fake-verify');
  const r = run('tools.mjs', 'install', 'obsidian');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'installed Fake');
  assert.equal(calls('fake-installer'), '--cask fake\n--cask fake\n');
  assert.match(run('tools.mjs').stdout, /^obsidian\tFake\tpresent\t/);
});

test('open uses the vault URI only for a vault Obsidian knows, and leaves Obsidian\'s vault list as it was', () => {
  const { home, run, command, opened } = setup();
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  command(opener);
  assert.equal(run('vault.mjs', 'init', '--vault', '~/my brain').status, 0);
  const r = run('obsidian.mjs', 'open');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(opened(opener, 1), 'obsidian://choose-vault');
  assert.match(r.stdout, /Open folder as vault and pick .*my brain/);

  const registry = join(home, process.platform === 'darwin' ? 'Library/Application Support/obsidian' : '.config/obsidian', 'obsidian.json');
  const list = JSON.stringify({ vaults: { a1b2c3d4e5f6a7b8: { path: join(home, 'my brain'), ts: 1, open: true } } });
  mkdirSync(join(registry, '..'), { recursive: true });
  writeFileSync(registry, list);
  const known = run('obsidian.mjs', 'open');
  assert.equal(known.status, 0, known.stderr);
  assert.equal(opened(opener, 2), `obsidian://open?path=${encodeURIComponent(join(home, 'my brain'))}`);
  assert.equal(readFileSync(registry, 'utf8'), list);

  // A vault inside one Obsidian knows would open as that one, so it gets the vault list.
  writeFileSync(registry, JSON.stringify({ vaults: { a1b2c3d4e5f6a7b8: { path: home } } }));
  assert.equal(run('obsidian.mjs', 'open').status, 0);
  assert.equal(opened(opener, 3), 'obsidian://choose-vault');
});

test('open names a vault behind a symlink by the path Obsidian knows it by', () => {
  const { home, run, command, opened } = setup();
  const opener = process.platform === 'darwin' ? 'open' : 'xdg-open';
  command(opener);
  mkdirSync(join(home, 'real/brain'), { recursive: true });
  symlinkSync(join(home, 'real/brain'), join(home, 'brain'));
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  const registry = join(home, process.platform === 'darwin' ? 'Library/Application Support/obsidian' : '.config/obsidian', 'obsidian.json');
  mkdirSync(join(registry, '..'), { recursive: true });
  writeFileSync(registry, JSON.stringify({ vaults: { a1b2c3d4e5f6a7b8: { path: join(home, 'real/brain') } } }));
  assert.equal(run('obsidian.mjs', 'open').status, 0);
  assert.equal(opened(opener, 1), `obsidian://open?path=${encodeURIComponent(join(home, 'real/brain'))}`);
});

test('the health check lists each optional tool as information, not as a finding', () => {
  const { run, command } = setup();
  command('fake-installer');
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  const r = run('health.mjs');
  assert.equal(r.status, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.equal(JSON.parse(lines[0]).findings.length, 0);
  assert.equal(lines.at(-1), 'Optional tool: Fake missing, install: fake-installer --cask fake');
});

// A pinned plugin whose assets are data: URLs, so the download needs no network.
const asset = (text, sum = createHash('sha256').update(text).digest('hex')) => ({ url: `data:text/plain;base64,${Buffer.from(text).toString('base64')}`, sha256: sum });
const tasks = (main = asset('tasks main')) => ({
  id: 'obsidian-tasks-plugin', name: 'Tasks', version: '8.7.0',
  assets: { 'main.js': main, 'manifest.json': asset('{"id":"obsidian-tasks-plugin"}') },
  data: { taskFormat: 'dataview' },
});
const dataview = { id: 'dataview', name: 'Dataview', version: '0.5.68', assets: { 'main.js': asset('dataview main') } };

// Path, modification time and content of every file under the folder, dot files included.
function snapshot(dir, out = {}) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) snapshot(p, out);
    else {
      // One descriptor for stat and read, so both see the same file.
      const fd = openSync(p);
      try { out[p] = [fstatSync(fd).mtimeMs, readFileSync(fd, 'utf8')]; } finally { closeSync(fd); }
    }
  }
  return out;
}

test('a fresh vault gets the two views, the home note and the pinned plugins, and a rerun changes nothing', () => {
  const { vault, run } = setup([tasks(), dataview]);
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  const prepared = run('obsidian.mjs', 'prepare');
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.equal(prepared.stdout, 'created Projects.base\ncreated People.base\ncreated Home.md\n');
  // The first view is the one an embed shows: the cards, grouped by status before the table starts.
  assert.match(readFileSync(join(vault, 'Projects.base'), 'utf8'), /file\.inFolder\("projects"\)[\s\S]*?views:\n {2}- type: cards\n[^-]*?property: note\.status\n[\s\S]*?- type: table\n/);
  assert.match(readFileSync(join(vault, 'People.base'), 'utf8'), /file\.inFolder\("people"\)[\s\S]*property: note\.relation/);
  const home = readFileSync(join(vault, 'Home.md'), 'utf8');
  assert.ok(home.startsWith('# Home\n\n![[Projects.base]]\n'), home);
  assert.deepEqual([...home.matchAll(/^```query\n(.*)\n```$/gm)].map((m) => m[1]), [
    'path:/^(projects|daily)\\// task-todo:/./',
    'path:/^(projects|daily)\\// task-todo:"owe::"',
    'path:/^(projects|daily)\\// task-todo:"wait::"',
  ]);

  const installed = run('obsidian.mjs', 'plugins');
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(installed.stdout, [
    'installed Tasks 8.7.0 in .obsidian/plugins/obsidian-tasks-plugin with {"taskFormat":"dataview"}',
    'installed Dataview 0.5.68 in .obsidian/plugins/dataview',
    'created .obsidian/community-plugins.json: Tasks and Dataview on',
    '',
  ].join('\n'));
  assert.deepEqual(readdirSync(join(vault, '.obsidian')).sort(), ['community-plugins.json', 'plugins']);
  const dir = join(vault, '.obsidian/plugins');
  assert.deepEqual(readdirSync(dir).sort(), ['dataview', 'obsidian-tasks-plugin']);
  assert.equal(readFileSync(join(dir, 'obsidian-tasks-plugin/main.js'), 'utf8'), 'tasks main');
  assert.equal(readFileSync(join(dir, 'obsidian-tasks-plugin/manifest.json'), 'utf8'), '{"id":"obsidian-tasks-plugin"}');
  assert.equal(readFileSync(join(dir, 'dataview/main.js'), 'utf8'), 'dataview main');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'obsidian-tasks-plugin/data.json'), 'utf8')), { taskFormat: 'dataview' });
  assert.deepEqual(JSON.parse(readFileSync(join(vault, '.obsidian/community-plugins.json'), 'utf8')), ['obsidian-tasks-plugin', 'dataview']);

  const before = snapshot(vault);
  const again = [run('obsidian.mjs', 'prepare'), run('obsidian.mjs', 'plugins')];
  assert.deepEqual(again.map((r) => r.status), [0, 0]);
  assert.equal(again[0].stdout, 'kept Projects.base\nkept People.base\nkept Home.md\n');
  assert.equal(again[1].stdout, 'kept .obsidian/plugins/obsidian-tasks-plugin: Tasks is already there\nkept .obsidian/plugins/dataview: Dataview is already there\n');
  assert.deepEqual(snapshot(vault), before);
});

test('settings the user changed are kept and named, never overwritten', () => {
  const { vault, run } = setup([tasks(), dataview]);
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  mkdirSync(join(vault, '.obsidian/plugins/obsidian-tasks-plugin'), { recursive: true });
  writeFileSync(join(vault, '.obsidian/core-plugins.json'), '{"bases":false,"graph":true}');
  writeFileSync(join(vault, '.obsidian/plugins/obsidian-tasks-plugin/main.js'), 'tasks of the user');
  writeFileSync(join(vault, '.obsidian/community-plugins.json'), '["calendar"]');
  writeFileSync(join(vault, 'Projects.base'), 'my own view\n');
  writeFileSync(join(vault, 'Home.md'), '# My home\n');
  const before = snapshot(join(vault, '.obsidian'));

  const prepared = run('obsidian.mjs', 'prepare');
  assert.equal(prepared.status, 0, prepared.stderr);
  assert.equal(prepared.stdout, 'kept Projects.base\ncreated People.base\nkept Home.md\nBases is off in .obsidian/core-plugins.json: switch it on under Settings > Core plugins\n');
  assert.equal(readFileSync(join(vault, 'Projects.base'), 'utf8'), 'my own view\n');
  assert.equal(readFileSync(join(vault, 'Home.md'), 'utf8'), '# My home\n');
  const installed = run('obsidian.mjs', 'plugins');
  assert.equal(installed.status, 0, installed.stderr);
  assert.equal(installed.stdout, [
    'kept .obsidian/plugins/obsidian-tasks-plugin: Tasks is already there',
    'kept the Tasks settings: taskFormat is not set, so the default, not "dataview"; change it in the Tasks settings',
    'installed Dataview 0.5.68 in .obsidian/plugins/dataview',
    'switch on Tasks and Dataview under Settings > Community plugins',
    '',
  ].join('\n'));
  const after = snapshot(join(vault, '.obsidian'));
  for (const [p, v] of Object.entries(before)) assert.deepEqual(after[p], v, p);
  assert.equal(existsSync(join(vault, '.obsidian/plugins/obsidian-tasks-plugin/data.json')), false);
});

test('a plugin whose download does not match its pinned SHA-256 is not written, and the others still install', () => {
  const { vault, run } = setup([tasks(asset('tasks main', '0'.repeat(64))), dataview]);
  assert.equal(run('vault.mjs', 'init', '--vault', '~/brain').status, 0);
  const r = run('obsidian.mjs', 'plugins');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /failed: .*: SHA-256 [0-9a-f]{64} is not the pinned 0{64}; nothing written for Tasks\ninstalled Dataview 0\.5\.68 in \.obsidian\/plugins\/dataview\ncreated \.obsidian\/community-plugins\.json: Dataview on\n/);
  assert.deepEqual(readdirSync(join(vault, '.obsidian')).sort(), ['community-plugins.json', 'plugins']);
  assert.deepEqual(readdirSync(join(vault, '.obsidian/plugins')), ['dataview']);
  assert.deepEqual(JSON.parse(readFileSync(join(vault, '.obsidian/community-plugins.json'), 'utf8')), ['dataview']);
});
