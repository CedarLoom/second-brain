import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const vaultScript = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
const rulesScript = fileURLToPath(new URL('../scripts/rules.mjs', import.meta.url));

test('a rule "no notes from channel X" makes the screen skip a fixture file and log it', () => {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const run = (file, args) => spawnSync(process.execPath, [file, ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
    assert.equal(run(vaultScript, ['init', '--vault', '~/brain']).status, 0);
    const vault = join(home, 'brain');
    writeFileSync(join(vault, 'rules.md'), '# Rules\n\n## No notes from channel X\nNothing from channel X goes into my notes.\nSkip: #channel-x\n');
    writeFileSync(join(vault, 'inbox/standup.json'), '{"channel": "#Channel-X", "text": "the salary list"}\n');
    writeFileSync(join(vault, 'inbox/plan.txt'), 'Posted in #general: the plan.\n');

    const r = run(rulesScript, ['screen']);
    assert.equal(r.status, 0, r.stderr);
    const line = /^\d{4}-\d{2}-\d{2}\tstandup\.json\tNo notes from channel X\n$/;
    assert.match(r.stdout, line);
    assert.match(readFileSync(join(vault, 'skipped.log'), 'utf8'), line);
    assert.ok(!existsSync(join(vault, 'inbox/standup.json')));
    assert.ok(existsSync(join(vault, 'inbox/skipped/standup.json')));
    assert.ok(existsSync(join(vault, 'inbox/plan.txt')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('screen also skips forbidden files in project folders and general/, but leaves skipped/ and symlinked folders alone', () => {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const run = (file, args) => spawnSync(process.execPath, [file, ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
    assert.equal(run(vaultScript, ['init', '--vault', '~/brain']).status, 0);
    const vault = join(home, 'brain');
    const at = (p) => join(vault, p);
    writeFileSync(at('rules.md'), '# Rules\n\n## No payroll\nSkip: #payroll\n\n## No merger\nSkip: acme-merger\n');
    for (const d of ['inbox/web-shop', 'inbox/general', 'inbox/skipped', 'inbox/web-shop/deeper', 'inbox/acme-merger', 'outside']) mkdirSync(at(d));
    // The folder name counts as part of the file's name.
    writeFileSync(at('inbox/acme-merger/notes.txt'), 'the plan\n');
    for (const f of ['inbox/web-shop/pay.txt', 'inbox/general/pay.txt', 'inbox/skipped/old.txt', 'inbox/web-shop/deeper/pay.txt', 'outside/pay.txt']) {
      writeFileSync(at(f), 'from #payroll\n');
    }
    writeFileSync(at('inbox/web-shop/plan.txt'), 'the plan\n');
    symlinkSync(at('outside'), at('inbox/linked'));

    const r = run(rulesScript, ['screen']);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /^(\d{4}-\d{2}-\d{2}\t[\w.-]+\tNo (payroll|merger)\n){3}$/);
    assert.deepEqual(r.stdout.split('\n').filter(Boolean).map((l) => l.split('\t').slice(1).join('\t')).sort(),
      ['notes.txt\tNo merger', 'pay-1.txt\tNo payroll', 'pay.txt\tNo payroll']);
    assert.deepEqual(readdirSync(at('inbox/skipped')).sort(), ['notes.txt', 'old.txt', 'pay-1.txt', 'pay.txt']);
    assert.deepEqual(readdirSync(at('inbox/acme-merger')), []);
    assert.deepEqual(readdirSync(at('inbox/web-shop')).sort(), ['deeper', 'plan.txt']);
    assert.deepEqual(readdirSync(at('inbox/general')), []);
    assert.ok(existsSync(at('inbox/web-shop/deeper/pay.txt')));
    assert.ok(existsSync(at('outside/pay.txt')));

    // skip takes no file through a symlinked folder, so the file outside the vault stays.
    const s = run(rulesScript, ['skip', at('inbox/linked/pay.txt'), 'No payroll']);
    assert.equal(s.status, 1);
    assert.ok(existsSync(at('outside/pay.txt')));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// macOS stores one name per Unicode form, so only Linux holds both beside each other.
test('skip refuses a symlink whose name differs from a listed file only in Unicode form', { skip: process.platform === 'darwin' }, () => {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const run = (file, args) => spawnSync(process.execPath, [file, ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
    assert.equal(run(vaultScript, ['init', '--vault', '~/brain']).status, 0);
    const at = (p) => join(home, 'brain', p);
    writeFileSync(at('rules.md'), '# Rules\n\n## No payroll\nSkip: #payroll\n');
    writeFileSync(at('inbox/Café.txt'), 'menu\n');
    writeFileSync(join(home, 'target.txt'), 'outside\n');
    symlinkSync(join(home, 'target.txt'), at('inbox/Café.txt'));
    const r = run(rulesScript, ['skip', at('inbox/Café.txt'), 'No payroll']);
    assert.equal(r.status, 1);
    assert.deepEqual(readdirSync(at('inbox')).sort(), ['Café.txt', 'Café.txt'].sort());
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
