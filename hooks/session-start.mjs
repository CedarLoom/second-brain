// SessionStart hook (Claude Code, Codex, Antigravity): creates what is missing in the configured vault and tells the session where it is.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configPath, ensureVault, loadConfig } from '../scripts/vault.mjs';

// The user's rules and goals, so every skill and the daily run work by them.
function guide(vault) {
  const how = 'Follow the rules in all work on the vault and its notes; weigh the work against the goals.';
  let text;
  try {
    text = `${how}\n\n${['rules.md', 'goals.md'].map((n) => readFileSync(join(vault, n), 'utf8').trim()).join('\n\n')}`;
  } catch (e) {
    return `second-brain: cannot load the rules and goals: ${e.message}. Tell the user, and work on the vault only once they are fixed.`;
  }
  // Claude Code cuts hook context over 10,000 characters to a preview, so longer files are named instead.
  return text.length < 9000 ? text : `Read ${join(vault, 'rules.md')} and ${join(vault, 'goals.md')} before any work on the vault. ${how}`;
}

let event = 'SessionStart';
let line;
try {
  event = JSON.parse(readFileSync(0, 'utf8') || '{}').hook_event_name ?? event;
  const config = loadConfig();
  line = config
    ? `second-brain vault: ${ensureVault(config.vault)} (config ${configPath()}).\n\n${guide(config.vault)}`
    : `second-brain: no vault set up yet (no ${configPath()}). When the user asks for one, have them run the second-brain brain-setup skill (/second-brain:brain-setup in Claude Code, $brain-setup in Codex, /brain-setup in Antigravity).`;
} catch (e) {
  // Surfaced to the session, so the agent can tell the user what to fix.
  line = `second-brain: ${e.message}`;
}
// Antigravity names itself in its hook command and takes context as an injected system message.
const output = process.argv[2] === 'antigravity'
  ? { injectSteps: [{ systemMessage: { systemMessage: line } }] }
  : { hookSpecificOutput: { hookEventName: event, additionalContext: line } };
process.stdout.write(JSON.stringify(output));
