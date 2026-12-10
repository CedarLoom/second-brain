// Session end hook: leaves one pointer to a session in the vault's inbox/.
// Claude Code and Codex run it on SessionEnd. Antigravity has no SessionEnd, so it runs it on Stop, after every turn,
// and the first Stop of a root conversation that finds the vault writes the pointer.
// The pointer names the session and its transcript; it copies nothing from the transcript.
// The config's sessions key turns pointers off, or limits them to sessions in listed folders.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { ensureVault, homeDir, loadConfig, realPath } from '../scripts/vault.mjs';

// Codex and Antigravity name themselves in their hook commands.
const agent = process.argv[2] ?? 'claude-code';
const antigravity = agent === 'antigravity';

// Whether the path is the folder or lies below it, with symlinks resolved, so a link out of the folder counts as outside.
// A listed folder that no longer resolves holds no session; the session's own folder must resolve.
const inside = (dir, path) => {
  const real = realPath(path);
  let root;
  try {
    root = realPath(dir);
  } catch {
    return false;
  }
  const up = relative(root, real);
  return up.split(sep)[0] !== '..' && !isAbsolute(up);
};

function writePointer() {
  const config = loadConfig();
  if (!config || config.sessions === 'off') return;
  const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
  // Antigravity runs Stop inside subagents too; the pointer belongs to the root conversation alone.
  if (antigravity && event.rootConversationId && event.rootConversationId !== event.conversationId) return;
  // Antigravity starts hooks in the plugin folder, so its cwd falls back to a workspace folder, never to process.cwd().
  const cwd = antigravity ? event.cwd || event.workspacePaths?.[0] : event.cwd || process.cwd();
  // Under allow, every folder the session names lies in a listed one: the folder it ends in, the folder Claude Code started
  // it in (cwd follows cd) and each Antigravity workspace. A session outside touches neither the vault nor the config folder.
  // The hook's own folder is no session folder, so a Claude Code or Codex event without cwd writes nothing.
  if (config.sessions) {
    const folders = [antigravity ? cwd : event.cwd, ...(agent === 'claude-code' && process.env.CLAUDE_PROJECT_DIR ? [process.env.CLAUDE_PROJECT_DIR] : []), ...(antigravity ? [].concat(event.workspacePaths ?? []) : [])];
    if (!folders.every((f) => typeof f === 'string' && isAbsolute(f) && config.sessions.allow.some((dir) => inside(dir, f)))) return;
  }
  const id = antigravity ? event.conversationId : event.session_id;
  // The id goes into file names, so it may not hold a path.
  if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || /^\.+$/.test(id)) throw new Error(`unusable ${antigravity ? 'conversationId' : 'session_id'}: ${JSON.stringify(id)}`);
  // One empty mark per conversation, in the config folder: it outlives the pointer's move out of inbox/ and keeps the vault untouched.
  const mark = antigravity ? join(homeDir(), 'antigravity', id) : null;
  // A later Stop has nothing to write, so it needs no vault.
  if (mark && existsSync(mark)) return;
  const inbox = join(ensureVault(config.vault), 'inbox');
  if (mark) {
    mkdirSync(join(homeDir(), 'antigravity'), { recursive: true });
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
      project: (typeof cwd === 'string' && basename(cwd)) || null,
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
