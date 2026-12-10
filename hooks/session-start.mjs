// SessionStart hook (Claude Code, Codex, Antigravity): creates what is missing in the configured vault and tells the session where it is.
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
  for (const id of active.filter((t) => ids.has(t))) lines.push(`second-brain active template: ${id}, file ${join(templatesDir, `${id}.md`)}.`);
  const skipped = active.filter((t) => !ids.has(t)).map((id) => `second-brain: template "${id}" has no pack file in this version; it is skipped.`);
  // A long list of skipped ids would crowd out the rules and goals, so only its count is given then.
  if (skipped.join('\n').length < 2000) lines.push(...skipped);
  else lines.push(`second-brain: ${skipped.length} templates in ${configPath()} have no pack file in this version; they are skipped.`);
  return lines.join('\n');
}

let event = 'SessionStart';
let line;
try {
  event = JSON.parse(readFileSync(0, 'utf8') || '{}').hook_event_name ?? event;
  const config = loadConfig();
  if (config) {
    const roles = config.people === 'roles' ? '\nsecond-brain people: roles. Write each person as a group label, by People modes in the core file; never a name.' : '';
    const head = `second-brain vault: ${ensureVault(config.vault)} (config ${configPath()}).\n${templateLines(config.templates)}${roles}`;
    line = `${head}\n\n${guide(config.vault, 9000 - head.length)}`;
  } else {
    line = `second-brain: no vault set up yet (no ${configPath()}). When the user asks for one, have them run the second-brain brain-setup skill (/second-brain:brain-setup in Claude Code, $brain-setup in Codex, /brain-setup in Antigravity).`;
  }
} catch (e) {
  // Surfaced to the session, so the agent can tell the user what to fix.
  line = `second-brain: ${e.message}`;
}
// Antigravity names itself in its hook command and takes context as an injected system message.
const output = process.argv[2] === 'antigravity'
  ? { injectSteps: [{ systemMessage: { systemMessage: line } }] }
  : { hookSpecificOutput: { hookEventName: event, additionalContext: line } };
process.stdout.write(JSON.stringify(output));
