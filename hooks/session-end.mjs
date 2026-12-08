// Session end hook: leaves one pointer to a session in the vault's inbox/.
// Claude Code and Codex run it on SessionEnd. Antigravity has no SessionEnd, so it runs it on Stop, after every turn,
// and the first Stop of a conversation writes the pointer.
// The pointer names the session and its transcript; it copies nothing from the transcript.
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ensureVault, homeDir, loadConfig } from '../scripts/vault.mjs';

// Codex and Antigravity name themselves in their hook commands.
const agent = process.argv[2] ?? 'claude-code';
const antigravity = agent === 'antigravity';

function writePointer() {
  const config = loadConfig();
  if (!config) return;
  const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
  const id = antigravity ? event.conversationId : event.session_id;
  // The id goes into file names, so it may not hold a path.
  if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error(`unusable session_id: ${JSON.stringify(id)}`);
  const inbox = join(ensureVault(config.vault), 'inbox');
  // Antigravity starts hooks in the plugin folder, so its cwd falls back to a workspace folder, never to process.cwd().
  const cwd = antigravity ? event.cwd || event.workspacePaths?.[0] : event.cwd || process.cwd();
  let mark;
  if (antigravity) {
    // One empty mark per conversation, in the config folder: it outlives the pointer's move out of inbox/ and keeps the vault untouched.
    mkdirSync(join(homeDir(), 'antigravity'), { recursive: true });
    mark = join(homeDir(), 'antigravity', id);
    try {
      writeFileSync(mark, '', { flag: 'wx' });
    } catch (e) {
      if (e.code === 'EEXIST') return;
      throw e;
    }
  }
  try {
    const ended = new Date().toISOString();
    const pointer = {
      agent,
      project: typeof cwd === 'string' && cwd ? basename(cwd) : null,
      session_id: id,
      transcript_path: (antigravity ? event.transcriptPath : event.transcript_path) ?? null,
      ended_at: ended,
    };
    const file = join(inbox, `session-${ended.replace(/[:.]/g, '-')}-${agent}-${id}.json`);
    writeFileSync(file, JSON.stringify(pointer, null, 2) + '\n', { flag: 'wx' });
  } catch (e) {
    // Without its pointer the mark would block every later Stop of the conversation.
    if (mark) unlinkSync(mark);
    throw e;
  }
}

try {
  writePointer();
  // Antigravity's Stop output requires a decision; any value but "continue" lets the agent stop.
  if (antigravity) process.stdout.write('{"decision":"stop"}');
} catch (e) {
  console.error(`second-brain: ${e.message}`);
  process.exit(1);
}
