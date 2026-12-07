// SessionEnd hook (Claude Code, Codex, Gemini CLI): leaves one pointer to the ended session in the vault's inbox/.
// The pointer names the session and its transcript; it copies nothing from the transcript.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ensureVault, loadConfig } from '../scripts/vault.mjs';

try {
  const config = loadConfig();
  if (config) {
    const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
    const id = event.session_id;
    // The id goes into the file name, so it may not hold a path.
    if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error(`unusable session_id: ${JSON.stringify(id)}`);
    // Codex names itself in its hook command; Claude Code and Gemini CLI share hooks.json, and only Gemini CLI sets GEMINI_SESSION_ID.
    const agent = process.argv[2] ?? (process.env.GEMINI_SESSION_ID ? 'gemini-cli' : 'claude-code');
    const ended = new Date().toISOString();
    const pointer = {
      agent,
      project: basename(event.cwd || process.cwd()),
      session_id: id,
      transcript_path: event.transcript_path ?? null,
      ended_at: ended,
    };
    const file = join(ensureVault(config.vault), 'inbox', `session-${ended.replace(/[:.]/g, '-')}-${agent}-${id}.json`);
    writeFileSync(file, JSON.stringify(pointer, null, 2) + '\n', { flag: 'wx' });
  }
  // Gemini CLI parses stdout as JSON; the others accept an empty object.
  process.stdout.write('{}');
} catch (e) {
  console.error(`second-brain: ${e.message}`);
  process.exit(1);
}
