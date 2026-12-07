// Lint of the manifests for Claude Code, Codex and Gemini CLI: valid JSON, one name and version, every path they name exists,
// and each hook command runs as its agent runs it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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

// Codex also sets CLAUDE_PLUGIN_ROOT for compatibility; Gemini CLI sets GEMINI_SESSION_ID.
test('each agent\'s SessionEnd hook command writes a pointer that names its agent', () => {
  const [claude] = read('hooks/hooks.json').hooks.SessionEnd[0].hooks;
  const [codex] = read('hooks/codex.json').hooks.SessionEnd[0].hooks;
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const env = { PATH: process.env.PATH, HOME: home };
    assert.equal(spawnSync(process.execPath, [join(root, 'scripts/vault.mjs'), 'init', '--vault', '~/brain'], { env }).status, 0);
    const cases = [
      ['claude-code', claude.command, { CLAUDE_PLUGIN_ROOT: root }],
      ['gemini-cli', claude.command.replaceAll('${extensionPath}', root), { GEMINI_SESSION_ID: 's2' }],
      ['codex', codex.command, { PLUGIN_ROOT: root, CLAUDE_PLUGIN_ROOT: root }],
    ];
    for (const [agent, command, extra] of cases) {
      const input = JSON.stringify({ hook_event_name: 'SessionEnd', session_id: agent, transcript_path: '/t.jsonl', cwd: '/w/p' });
      const r = spawnSync('sh', ['-c', command], { env: { ...env, ...extra }, input, encoding: 'utf8' });
      assert.equal(r.status, 0, `${agent}: ${r.stderr}`);
      const [file] = readdirSync(join(home, 'brain/inbox')).filter((f) => f.endsWith(`-${agent}.json`));
      assert.equal(JSON.parse(readFileSync(join(home, 'brain/inbox', file), 'utf8')).agent, agent);
    }
    assert.equal(readdirSync(join(home, 'brain/inbox')).length, 3);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
