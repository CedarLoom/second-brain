// The hook logic of every host: what a session start says, and the pointer a session end leaves in the vault's inbox/.
// hook.mjs turns each host's payload into these calls. The pointer names the session and its transcript; it copies nothing from it.
// The config's sessions key turns pointers off, or limits them to sessions in listed folders.
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, sep } from 'node:path';
import { configPath, ensureVault, homeDir, isSessionId, loadConfig, packs, realPath, templatesDir } from '../scripts/vault.mjs';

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

// The context line a session starts with. It never throws: an error is surfaced to the session, so the agent can tell the user what to fix.
export function onSessionStart() {
  try {
    const config = loadConfig();
    if (!config) {
      return `second-brain: no vault set up yet (no ${configPath()}). When the user asks for one, have them run the second-brain brain-setup skill (/second-brain:brain-setup in Claude Code and Copilot CLI, $brain-setup in Codex, /brain-setup in Antigravity).`;
    }
    const roles = config.people === 'roles' ? '\nsecond-brain people: roles. Write each person as a group label, by People modes in the core file; never a name.' : '';
    const head = `second-brain vault: ${ensureVault(config.vault)} (config ${configPath()}).\n${templateLines(config.templates)}${roles}`;
    return `${head}\n\n${guide(config.vault, 9000 - head.length)}`;
  } catch (e) {
    return `second-brain: ${e.message}`;
  }
}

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

// A host name goes into file names, so it may hold no path.
export const isHost = (host) => typeof host === 'string' && /^[a-z0-9-]+$/.test(host);

// Leaves one pointer to the session in inbox/.
// folders: every folder the session names; under allow each must lie in a listed one, and a session without one writes
// nothing. A session outside touches neither the vault nor the config folder.
// once: the host ends a session on every turn, so one empty mark per session in <config folder>/<host>/ keeps it to the
// first pointer. The mark outlives the pointer's move out of inbox/ and keeps the vault untouched.
export function onSessionEnd({ host, sessionId: id, transcriptPath, cwd, folders = [cwd], once = false }) {
  const config = loadConfig();
  if (!config || config.sessions === 'off') return;
  if (config.sessions && !(folders.length && folders.every((f) => typeof f === 'string' && isAbsolute(f) && config.sessions.allow.some((dir) => inside(dir, f))))) return;
  if (!isHost(host)) throw new Error(`unusable host: ${JSON.stringify(host)}`);
  if (!isSessionId(id)) throw new Error(`unusable session id: ${JSON.stringify(id)}`);
  const mark = once ? join(homeDir(), host, id) : null;
  // A later end has nothing to write, so it needs no vault.
  if (mark && existsSync(mark)) return;
  const inbox = join(ensureVault(config.vault), 'inbox');
  if (mark) {
    mkdirSync(join(homeDir(), host), { recursive: true });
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
      agent: host,
      project: (typeof cwd === 'string' && basename(cwd)) || null,
      session_id: id,
      transcript_path: (typeof transcriptPath === 'string' && transcriptPath) || null,
      ended_at: ended,
    };
    const file = join(inbox, `session-${ended.replace(/[:.]/g, '-')}-${host}-${id}.json`);
    writeFileSync(file, JSON.stringify(pointer, null, 2) + '\n', { flag: 'wx' });
  } catch (e) {
    // Without its pointer the mark would block every later end of the session.
    if (mark) unlinkSync(mark);
    throw e;
  }
}
