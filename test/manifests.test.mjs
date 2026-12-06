// Lint of the manifests for Claude Code, Codex and Gemini CLI: valid JSON, one name and version, and every path they point to exists.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => JSON.parse(readFileSync(root + p, 'utf8'));
const manifests = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'gemini-extension.json'];

test('every manifest and hook file parses and names the same plugin and version', () => {
  const [claude, ...others] = manifests.map(read);
  assert.match(claude.version, /^\d+\.\d+\.\d+$/);
  assert.equal(claude.name, 'second-brain');
  for (const m of others) assert.deepEqual([m.name, m.version], [claude.name, claude.version]);
  for (const m of [claude, ...others]) assert.ok(m.description?.length > 0);
  for (const h of ['hooks/claude-code.json', 'hooks/codex.json', 'hooks/hooks.json']) assert.ok(read(h).hooks?.SessionStart, h);
});

test('the marketplace lists this plugin from the repository root', () => {
  const market = read('.claude-plugin/marketplace.json');
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['second-brain', './']]);
});

test('every path a manifest or hook file names exists', () => {
  const claude = read('.claude-plugin/plugin.json');
  const codex = read('.codex-plugin/plugin.json');
  for (const p of [claude.hooks, codex.hooks, codex.skills]) assert.ok(existsSync(root + p), p);
  for (const h of ['hooks/claude-code.json', 'hooks/codex.json', 'hooks/hooks.json']) {
    for (const [, script] of readFileSync(root + h, 'utf8').matchAll(/(hooks\/[\w-]+\.mjs)/g)) assert.ok(existsSync(root + script), `${h}: ${script}`);
  }
});
