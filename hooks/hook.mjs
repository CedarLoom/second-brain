// The hook entry of every host: node hooks/hook.mjs --host <name> start|end, with the host's JSON payload on standard input.
// Each host's manifest calls it on session start and session end. A new host whose hooks follow Claude Code's shape and
// end a session once needs only its manifest; one that differs gets an entry in HOSTS.
import { readFileSync } from 'node:fs';
import { isHost, onSessionEnd, onSessionStart } from './core.mjs';

// Hosts that differ from Claude Code's shape. Antigravity takes context as an injected system message, has no session end
// and runs its end hook on Stop after every turn, whose output requires a decision; any value but "continue" lets it stop.
// Copilot CLI reads only additionalContext from a session start's output.
const HOSTS = {
  antigravity: { context: (line) => ({ injectSteps: [{ systemMessage: { systemMessage: line } }] }), ended: '{"decision":"stop"}', once: true },
  copilot: { context: (line) => ({ additionalContext: line }) },
};

// The session the payload names, in one form for every host.
function session(host, p) {
  const workspaces = [].concat(p.workspacePaths ?? []);
  // Antigravity starts hooks in the plugin folder, so cwd falls back to a workspace folder, never to the hook's own folder.
  const cwd = p.cwd || workspaces[0];
  return {
    host,
    sessionId: p.session_id ?? p.sessionId ?? p.conversation_id ?? p.conversationId,
    transcriptPath: p.transcript_path || p.transcriptPath,
    cwd,
    // Every folder the session names: the folder it ends in, each workspace and, on Claude Code, the folder it started in (cwd follows cd).
    folders: [cwd, ...workspaces, ...(host === 'claude-code' && process.env.CLAUDE_PROJECT_DIR ? [process.env.CLAUDE_PROJECT_DIR] : [])],
    once: HOSTS[host]?.once ?? false,
  };
}

const [flag, host, step, ...rest] = process.argv.slice(2);
if (flag !== '--host' || !isHost(host) || !['start', 'end'].includes(step) || rest.length) {
  console.error('second-brain: usage: hook.mjs --host <name> start|end');
  process.exit(1);
}
const shape = HOSTS[host] ?? {};

if (step === 'start') {
  let event = 'SessionStart';
  let line;
  try {
    const p = JSON.parse(readFileSync(0, 'utf8') || '{}');
    event = p.hook_event_name ?? p.hookEventName ?? event;
    line = onSessionStart();
  } catch (e) {
    // Surfaced to the session, so the agent can tell the user what to fix.
    line = `second-brain: ${e.message}`;
  }
  const context = shape.context ?? ((l) => ({ hookSpecificOutput: { hookEventName: event, additionalContext: l } }));
  process.stdout.write(JSON.stringify(context(line)));
} else {
  try {
    const p = JSON.parse(readFileSync(0, 'utf8') || '{}');
    // A subagent's end names its root conversation; the pointer belongs to the root alone.
    const s = session(host, p);
    if (!(p.rootConversationId && p.rootConversationId !== s.sessionId)) onSessionEnd(s);
    if (shape.ended) process.stdout.write(shape.ended);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
