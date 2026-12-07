// SessionStart hook (Claude Code, Codex, Gemini CLI): creates what is missing in the configured vault and tells the session where it is.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { configPath, ensureVault, loadConfig } from '../scripts/vault.mjs';

const script = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
let event = 'SessionStart';
let line;
try {
  event = JSON.parse(readFileSync(0, 'utf8') || '{}').hook_event_name ?? event;
  const config = loadConfig();
  line = config
    ? `second-brain vault: ${ensureVault(config.vault)} (config ${configPath()}).`
    : `second-brain: no vault set up yet (no ${configPath()}). When the user asks for one, run \`node ${JSON.stringify(script)} init --vault <path>\` with the path they name.`;
} catch (e) {
  // Surfaced to the session, so the agent can tell the user what to fix.
  line = `second-brain: ${e.message}`;
}
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: line } }));
