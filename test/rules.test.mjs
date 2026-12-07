import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const vaultScript = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
const rulesScript = fileURLToPath(new URL('../scripts/rules.mjs', import.meta.url));

test('a rule "no notes from channel X" makes ingest skip a fixture file and log it', () => {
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
