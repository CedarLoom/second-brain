// Lint of the manifests for Claude Code, Codex and Gemini CLI: valid JSON, one name and version, every path they name exists,
// and each hook command runs as its agent runs it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const manifests = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', 'gemini-extension.json'];

test('every manifest parses and names the same plugin and version', () => {
  const [claude, ...others] = manifests.map(read);
  assert.match(claude.version, /^\d+\.\d+\.\d+$/);
  assert.equal(claude.name, 'second-brain');
  for (const m of others) assert.deepEqual([m.name, m.version], [claude.name, claude.version]);
  for (const m of [claude, ...others]) assert.ok(m.description?.length > 0);
});

test('the marketplace lists this plugin from the repository root', () => {
  const market = read('.claude-plugin/marketplace.json');
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['second-brain', './']]);
});

test('every path the Codex manifest names exists', () => {
  const codex = read('.codex-plugin/plugin.json');
  for (const p of [codex.hooks, codex.skills]) assert.ok(existsSync(join(root, p)), p);
});

// Claude Code and Gemini CLI both load hooks/hooks.json: Claude Code sets CLAUDE_PLUGIN_ROOT, Gemini CLI substitutes ${extensionPath}.
test('each agent\'s SessionStart hook command runs and returns context', () => {
  const [claude] = read('hooks/hooks.json').hooks.SessionStart[0].hooks;
  const [codex] = read('hooks/codex.json').hooks.SessionStart[0].hooks;
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const cases = [
      ['Claude Code', claude.command, { CLAUDE_PLUGIN_ROOT: root }],
      ['Gemini CLI', claude.command.replaceAll('${extensionPath}', root), {}],
      ['Codex', codex.command, { PLUGIN_ROOT: root }],
    ];
    for (const [agent, command, env] of cases) {
      const r = spawnSync('sh', ['-c', command], { env: { PATH: process.env.PATH, HOME: home, ...env }, input: '{"hook_event_name":"SessionStart"}', encoding: 'utf8' });
      assert.equal(r.status, 0, `${agent}: ${r.stderr}`);
      assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /^second-brain/, agent);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
