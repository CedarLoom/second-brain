// SessionStart hook (Claude Code, Codex, Gemini CLI): creates what is missing in the configured vault and tells the session where it is.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configPath, ensureVault, loadConfig, packs, templatesDir } from '../scripts/vault.mjs';

// The user's rules and goals, so every skill and the daily run work by them.
// room: the characters the rest of the context leaves below the cut.
function guide(vault, room) {
  const how = 'Follow the rules in all work on the vault and its notes; weigh the work against the goals.';
  let text;
  try {
    text = `${how}\n\n${['rules.md', 'goals.md'].map((n) => readFileSync(join(vault, n), 'utf8').trim()).join('\n\n')}`;
  } catch (e) {
    return `second-brain: cannot load the rules and goals: ${e.message}. Tell the user, and work on the vault only once they are fixed.`;
  }
  // Claude Code cuts hook context over 10,000 characters to a preview, so longer files are named instead.
  return text.length < room ? text : `Read ${join(vault, 'rules.md')} and ${join(vault, 'goals.md')} before any work on the vault. ${how}`;
}

// The core file and each active pack file, in the config's order, so the agent reads a pack only when its work comes up.
function templateLines(active) {
  const ids = new Set(packs().map((p) => p.id));
  const lines = [`second-brain core: file ${join(templatesDir, 'core.md')}.`];
  for (const id of active) {
    lines.push(ids.has(id)
      ? `second-brain active template: ${id}, file ${join(templatesDir, `${id}.md`)}.`
      : `second-brain: template "${id}" has no pack file in this version; it is skipped.`);
  }
  const text = lines.join('\n');
  // A long list would crowd out the rules and goals, so it is named instead.
  return text.length < 3000 ? text : `${lines[0]}\nsecond-brain active templates: the "templates" list in ${configPath()}, each file ${join(templatesDir, '<id>.md')}; an id without a file is skipped.`;
}

let event = 'SessionStart';
let line;
try {
  event = JSON.parse(readFileSync(0, 'utf8') || '{}').hook_event_name ?? event;
  const config = loadConfig();
  if (config) {
    const head = `second-brain vault: ${ensureVault(config.vault)} (config ${configPath()}).\n${templateLines(config.templates)}`;
    line = `${head}\n\n${guide(config.vault, 9000 - head.length)}`;
  } else {
    line = `second-brain: no vault set up yet (no ${configPath()}). When the user asks for one, have them run the second-brain brain-setup skill (/second-brain:brain-setup in Claude Code, $brain-setup in Codex).`;
  }
} catch (e) {
  // Surfaced to the session, so the agent can tell the user what to fix.
  line = `second-brain: ${e.message}`;
}
process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: line } }));
