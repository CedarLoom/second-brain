// Lint of the manifests for Claude Code, Codex, Antigravity and Copilot CLI: valid JSON, one name and version, every path they name exists,
// each hook command runs as its agent runs it, and every skill header is one strict importers accept.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const manifests = ['.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.antigravity-plugin/plugin.json', '.github/plugin/plugin.json'];

test('every manifest parses and names the same plugin and version', () => {
  const [claude, ...others] = manifests.map(read);
  assert.match(claude.version, /^\d+\.\d+\.\d+$/);
  assert.equal(claude.name, 'second-brain');
  for (const m of others) assert.deepEqual([m.name, m.version, m.description], [claude.name, claude.version, claude.description]);
  for (const m of [claude, ...others]) assert.ok(m.description?.length > 0);
});

test('the marketplace lists this plugin from the repository root', () => {
  const market = read('.claude-plugin/marketplace.json');
  assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['second-brain', './']]);
});

// Some importers of Agent Skills reject an unquoted or folded description and angle brackets in it, and expect version
// and tags under metadata, a map of strings (https://agentskills.io/specification). Quotes and backslashes inside
// would need escapes.
function skillHeaderErrors(text) {
  const header = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  const keys = [...header.matchAll(/^([\w-]+):/gm)].map((m) => m[1]);
  const errors = [];
  if (!/^description: "[^"\\<>\n]{1,1024}"$/m.test(header)) errors.push('description is not one quoted line without < or >');
  for (const key of ['version', 'tags']) if (keys.includes(key)) errors.push(`${key} outside metadata`);
  return errors;
}

test('every skill header has a quoted one-line description and extra keys under metadata', () => {
  const skills = readdirSync(join(root, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  assert.ok(skills.length > 0);
  for (const s of skills) assert.deepEqual(skillHeaderErrors(readFileSync(join(root, 'skills', s, 'SKILL.md'), 'utf8')), [], s);
});

test('the skill header check names each break', () => {
  const good = '---\nname: dig\ndescription: "Research a question."\nmetadata:\n  version: "1.0.0"\n  tags: research\n---\nBody.\n';
  assert.deepEqual(skillHeaderErrors(good), []);
  const quoteless = ['description is not one quoted line without < or >'];
  const cases = [
    [good.replace('"Research a question."', 'Set up: the vault folder.'), quoteless],
    [good.replace('a question', 'a <topic>'), quoteless],
    [good.replace('"Research a question."', '>-\n  Research a question.'), quoteless],
    [good.replace('"Research a question."', `"${'a'.repeat(1025)}"`), quoteless],
    [good.replace('metadata:\n  version: "1.0.0"\n', 'version: "1.0.0"\nmetadata:\n'), ['version outside metadata']],
    [good.replace('metadata:\n  version: "1.0.0"\n  tags: research\n', 'tags: research\n'), ['tags outside metadata']],
  ];
  for (const [text, errors] of cases) assert.deepEqual(skillHeaderErrors(text), errors, text);
});

test('every path the Codex manifest names exists', () => {
  const codex = read('.codex-plugin/plugin.json');
  for (const p of [codex.hooks, codex.skills]) assert.ok(existsSync(join(root, p)), p);
});

// Copilot CLI reads .github/plugin/plugin.json before .claude-plugin/plugin.json. Without its hooks field it would load
// another host's hooks file. The field and entry keys are the documented ones:
// https://docs.github.com/en/copilot/reference/cli-plugin-reference and https://docs.github.com/en/copilot/reference/hooks-configuration
test('the Copilot CLI manifest names its own hooks file, in the documented hooks format', () => {
  const manifest = read('.github/plugin/plugin.json');
  const fields = ['name', 'version', 'description', 'author', 'homepage', 'repository', 'license', 'keywords', 'category', 'tags', 'agents', 'skills', 'commands', 'hooks', 'mcpServers', 'lspServers', 'extensions'];
  assert.deepEqual(Object.keys(manifest).filter((k) => !fields.includes(k)), []);
  assert.match(manifest.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(manifest.hooks, './hooks/copilot.json');
  const hooks = read('hooks/copilot.json');
  assert.deepEqual(Object.keys(hooks), ['version', 'hooks']);
  assert.equal(hooks.version, 1);
  assert.deepEqual(Object.keys(hooks.hooks), ['sessionStart', 'sessionEnd']);
  const keys = ['type', 'bash', 'powershell', 'command', 'exec', 'args', 'cwd', 'env', 'timeoutSec', 'timeout', 'matcher'];
  for (const entry of Object.values(hooks.hooks).flat()) {
    assert.deepEqual(Object.keys(entry).filter((k) => !keys.includes(k)), []);
    assert.equal(entry.type, 'command');
  }
});

// Claude Code loads hooks/hooks.json and sets CLAUDE_PLUGIN_ROOT, Codex loads hooks/codex.json and sets PLUGIN_ROOT.
// Antigravity loads hooks.json at the plugin root, keyed by hook name, and starts its commands in the plugin folder.
// Copilot CLI loads hooks/copilot.json, sets PLUGIN_ROOT and sends camelCase payloads.
const antigravity = (event) => read('hooks.json')['second-brain'][event][0].command;
const copilot = (event) => read('hooks/copilot.json').hooks[event][0].bash;

test('each agent\'s SessionStart hook command runs and returns context in its agent\'s shape', () => {
  const [claude] = read('hooks/hooks.json').hooks.SessionStart[0].hooks;
  const [codex] = read('hooks/codex.json').hooks.SessionStart[0].hooks;
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const shared = '{"hook_event_name":"SessionStart","hookEventName":"SessionStart"}';
    const cases = [
      ['Claude Code', claude.command, { CLAUDE_PLUGIN_ROOT: root }, (o) => o.hookSpecificOutput.additionalContext, shared],
      ['Codex', codex.command, { PLUGIN_ROOT: root }, (o) => o.hookSpecificOutput.additionalContext, shared],
      ['Antigravity', antigravity('SessionStart'), {}, (o) => o.injectSteps[0].systemMessage.systemMessage, shared],
      ['Copilot CLI', copilot('sessionStart'), { PLUGIN_ROOT: root }, (o) => o.additionalContext, '{"sessionId":"s1","timestamp":1765432100000,"cwd":"/w/p","source":"startup"}'],
    ];
    for (const [agent, command, env, context, input] of cases) {
      assert.match(command, /hooks\/hook\.mjs"? --host [a-z-]+ start$/, agent);
      const r = spawnSync('sh', ['-c', command], { cwd: root, env: { PATH: process.env.PATH, HOME: home, ...env }, input, encoding: 'utf8' });
      assert.equal(r.status, 0, `${agent}: ${r.stderr}`);
      assert.match(context(JSON.parse(r.stdout)), /^second-brain/, agent);
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

// One fixture payload per host, in its own shape, runs through the shared entry to the same pointer. Codex also sets
// CLAUDE_PLUGIN_ROOT for compatibility. Antigravity writes its pointer on Stop. Copilot CLI gives no transcript path.
test('each host\'s session end command runs the shared entry and writes the same pointer', () => {
  const [claude] = read('hooks/hooks.json').hooks.SessionEnd[0].hooks;
  const [codex] = read('hooks/codex.json').hooks.SessionEnd[0].hooks;
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const env = { PATH: process.env.PATH, HOME: home };
    assert.equal(spawnSync(process.execPath, [join(root, 'scripts/vault.mjs'), 'init', '--vault', '~/brain'], { env }).status, 0);
    const cases = [
      ['claude-code', claude.command, { CLAUDE_PLUGIN_ROOT: root }, { hook_event_name: 'SessionEnd', session_id: 's1', transcript_path: '/t.jsonl', cwd: '/w/p', reason: 'exit' }, ''],
      ['codex', codex.command, { PLUGIN_ROOT: root, CLAUDE_PLUGIN_ROOT: root }, { hook_event_name: 'SessionEnd', session_id: 's1', transcript_path: '/t.jsonl', cwd: '/w/p' }, ''],
      ['antigravity', antigravity('Stop'), {}, { hookEventName: 'Stop', conversationId: 's1', transcriptPath: '/t.jsonl', cwd: '/w/p', executionNum: 0, fullyIdle: true }, '{"decision":"stop"}'],
      ['copilot', copilot('sessionEnd'), { PLUGIN_ROOT: root, COPILOT_PLUGIN_ROOT: root, CLAUDE_PLUGIN_ROOT: root }, { sessionId: 's1', timestamp: 1765432100000, cwd: '/w/p', reason: 'complete' }, '', null],
    ];
    for (const [host, command, extra, event, stdout, transcript = '/t.jsonl'] of cases) {
      assert.match(command, new RegExp(`hooks/hook\\.mjs"? --host ${host} end$`), host);
      const r = spawnSync('sh', ['-c', command], { cwd: root, env: { ...env, ...extra }, input: JSON.stringify(event), encoding: 'utf8' });
      assert.equal(r.status, 0, `${host}: ${r.stderr}`);
      assert.equal(r.stdout, stdout, host);
      const [file] = readdirSync(join(home, 'brain/inbox')).filter((f) => f.endsWith(`-${host}-s1.json`));
      const { ended_at, ...pointer } = JSON.parse(readFileSync(join(home, 'brain/inbox', file), 'utf8'));
      assert.deepEqual(pointer, { agent: host, project: 'p', session_id: 's1', transcript_path: transcript }, host);
    }
    assert.equal(readdirSync(join(home, 'brain/inbox')).length, 4);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
