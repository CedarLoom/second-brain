import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { type Addition, append, read, type VaultEvent } from './src/index.ts';

// A scratch config folder and vault per test, and a git identity and config of their own: never the real ones.
let dir: string;
let vault: string;
let home: string;
let note: string;
const path = 'projects/billing.md';
const plain = '# Billing\n\n## Log\n\n- 2026-12-01 Started (source: chat)\n';
const log: Addition = { kind: 'log', text: '- 2026-12-12 Sent the invoices (source: chat)' };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'audit-'));
  vault = join(dir, 'vault');
  home = join(dir, 'home');
  mkdirSync(join(vault, 'projects'), { recursive: true });
  mkdirSync(home);
  note = join(vault, path);
  writeFileSync(note, plain);
  writeFileSync(join(dir, 'gitconfig'), '');
  vi.stubEnv('HOME', dir);
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(dir, 'gitconfig'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  for (const role of ['AUTHOR', 'COMMITTER']) {
    vi.stubEnv(`GIT_${role}_NAME`, 'Test');
    vi.stubEnv(`GIT_${role}_EMAIL`, 'test@example.com');
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}
// The vault as a repository whose one commit holds the note and `other.md`.
function repository() {
  git(vault, 'init', '-q', '-b', 'main');
  writeFileSync(join(vault, 'other.md'), 'other\n');
  git(vault, 'add', '.');
  git(vault, 'commit', '-q', '-m', 'start');
  return git(vault, 'rev-parse', 'HEAD').trim();
}
const auditLines = () => readFileSync(join(home, 'audit.jsonl'), 'utf8').split('\n');
async function write(client = 'cli') {
  const events: VaultEvent[] = [];
  const [added] = await append(home, read(vault, path), [log], { client, onEvent: (event) => events.push(event) });
  return { id: added.id, events };
}

test('one batch gives one audit line without note text, one commit naming the client and one item.added', async () => {
  const start = repository();
  const { id, events } = await write();
  const head = git(vault, 'rev-parse', 'HEAD').trim();
  const lines = auditLines();
  expect(lines).toHaveLength(2);
  expect(lines[1]).toBe('');
  const entry = JSON.parse(lines[0]);
  expect(entry).toEqual({ at: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/), client: 'cli', op: 'append', ids: [id], commit: head });
  expect(git(vault, 'rev-parse', 'HEAD^').trim()).toBe(start);
  expect(git(vault, 'log', '-1', '--format=%s')).toBe(`cli: add ${id} to projects/billing.md\n`);
  expect(git(vault, 'show', 'HEAD:projects/billing.md')).toBe(`${plain}- 2026-12-12 Sent the invoices (source: chat) ^${id}\n`);
  expect(readFileSync(note, 'utf8')).toBe(`${plain}- 2026-12-12 Sent the invoices (source: chat) ^${id}\n`);
  expect(git(vault, 'status', '--porcelain')).toBe('');
  expect(events).toEqual([{ type: 'item.added', id, kind: 'log', note: path, client: 'cli', at: entry.at }]);
});

test('a note whose name has decomposed accents gets its commit', async () => {
  const name = 'projects/Jose\u0301.md';
  writeFileSync(join(vault, name), plain);
  repository();
  const [added] = await append(home, read(vault, name), [log], { client: 'cli' });
  expect(JSON.parse(auditLines()[0])).toMatchObject({ ids: [added.id], commit: git(vault, 'rev-parse', 'HEAD').trim() });
  expect(git(vault, 'status', '--porcelain')).toBe('');
});

test('the commit runs inside the lock and holds only batch files; staged changes stay staged', async () => {
  const start = repository();
  writeFileSync(join(vault, 'other.md'), 'other, staged\n');
  git(vault, 'add', 'other.md');
  writeFileSync(join(vault, 'other.md'), 'other, staged and edited\n');
  writeFileSync(join(vault, 'new.md'), 'new\n');
  // Records whether the vault lock exists when the branch moves.
  const hook = join(vault, '.git', 'hooks', 'reference-transaction');
  const seen = join(dir, 'seen');
  writeFileSync(hook, `#!/bin/sh\n[ "$1" = prepared ] || exit 0\nif [ -e ${JSON.stringify(join(home, 'vault.lock'))} ]; ` +
    `then echo locked; else echo unlocked; fi >> ${JSON.stringify(seen)}\n`);
  chmodSync(hook, 0o755);
  const status = git(vault, 'status', '--porcelain');
  const staged = git(vault, 'diff', '--cached');
  expect(status).toBe('MM other.md\n?? new.md\n');
  await write();
  expect(readFileSync(seen, 'utf8')).toBe('locked\n');
  expect(git(vault, 'rev-parse', 'HEAD^').trim()).toBe(start);
  expect(git(vault, 'show', '--name-only', '--format=', 'HEAD')).toBe('projects/billing.md\n');
  expect(git(vault, 'status', '--porcelain')).toBe(status);
  expect(git(vault, 'diff', '--cached')).toBe(staged);
  expect(readFileSync(join(vault, 'other.md'), 'utf8')).toBe('other, staged and edited\n');
});

test.each<[string, () => void, string, string]>([
  ['an unstaged edit', () => writeFileSync(note, `${plain}- user line\n`), 'note-not-clean', ' M'],
  ...['--assume-unchanged', '--skip-worktree'].map((flag): [string, () => void, string, string] => [`an edit under ${flag}`, () => {
    git(vault, 'update-index', flag, path);
    writeFileSync(note, `${plain}- user line\n`);
  }, 'note-not-clean', '']),
  ['a staged edit', () => {
    writeFileSync(note, `${plain}- user line\n`);
    git(vault, 'add', path);
  }, 'note-not-clean', 'MM'],
  ['an untracked note', () => {
    git(vault, 'rm', '-q', '--cached', path);
    git(vault, 'commit', '-q', '-m', 'untrack');
  }, 'note-not-clean', '??'],
  ['a detached head', () => git(vault, 'checkout', '-q', '--detach'), 'detached-head', ' M'],
])('no commit for a note with %s: the write lands and the audit line says why', async (_, change, reason, status) => {
  repository();
  change();
  const head = git(vault, 'rev-parse', 'HEAD').trim();
  const { id, events } = await write();
  expect(readFileSync(note, 'utf8')).toMatch(new RegExp(`\\(source: chat\\) \\^${id}\\n$`));
  expect(git(vault, 'rev-parse', 'HEAD').trim()).toBe(head);
  expect(git(vault, 'status', '--porcelain', '--untracked-files=all')).toBe(status && `${status} projects/billing.md\n`);
  expect(JSON.parse(auditLines()[0])).toMatchObject({ ids: [id], commit: null, uncommitted: reason });
  expect(events).toHaveLength(1);
});

test('no repository: the write lands, nothing runs git init and a repository above the vault stays as it was', async () => {
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'add', 'vault');
  git(dir, 'commit', '-q', '-m', 'outer');
  const outer = git(dir, 'rev-parse', 'HEAD').trim();
  const { id, events } = await write();
  expect(readFileSync(note, 'utf8')).toBe(`${plain}- 2026-12-12 Sent the invoices (source: chat) ^${id}\n`);
  expect(existsSync(join(vault, '.git'))).toBe(false);
  expect(git(dir, 'rev-parse', 'HEAD').trim()).toBe(outer);
  expect(git(dir, 'diff', '--cached', '--name-only')).toBe('');
  expect(JSON.parse(auditLines()[0])).toMatchObject({ ids: [id], commit: null, uncommitted: 'no-repository' });
  expect(events).toHaveLength(1);
});

test('a failed commit keeps the write and its audit line and names the written ids', async () => {
  const start = repository();
  writeFileSync(join(vault, '.git', 'index.lock'), '');
  const events: VaultEvent[] = [];
  await expect(append(home, read(vault, path), [log], { client: 'cli', onEvent: (event) => events.push(event) }))
    .rejects.toThrow(/^projects\/billing\.md: l[0-9a-z]{6} were written but not committed: git update-index failed/);
  const entry = JSON.parse(auditLines()[0]);
  expect(entry).toMatchObject({ commit: null, uncommitted: 'commit-failed' });
  expect(readFileSync(note, 'utf8')).toContain(` ^${entry.ids[0]}\n`);
  expect(git(vault, 'rev-parse', 'HEAD').trim()).toBe(start);
  expect(events.map((event) => event.id)).toEqual(entry.ids);
});

test('audit mode: audit.jsonl in the config folder has mode 0600', async () => {
  repository();
  const files = git(vault, 'ls-files', '--others', '--ignored', '--exclude-standard', '--cached');
  await write();
  await write('mcp');
  expect(statSync(join(home, 'audit.jsonl')).mode & 0o777).toBe(0o600);
  expect(auditLines().slice(0, 2).map((line) => JSON.parse(line).client)).toEqual(['cli', 'mcp']);
  expect(git(vault, 'ls-files', '--others', '--ignored', '--exclude-standard', '--cached')).toBe(files);
});

test('audit mode: an audit.jsonl readable by others becomes 0600 and keeps its lines', async () => {
  writeFileSync(join(home, 'audit.jsonl'), '{"old":true}\n', { mode: 0o644 });
  chmodSync(join(home, 'audit.jsonl'), 0o644);
  await write();
  expect(statSync(join(home, 'audit.jsonl')).mode & 0o777).toBe(0o600);
  expect(auditLines()[0]).toBe('{"old":true}');
  expect(auditLines()).toHaveLength(3);
});

test('no commit for a note in a submodule: the write lands and the audit line says why', async () => {
  repository();
  const sub = join(vault, 'sub');
  mkdirSync(sub);
  git(sub, 'init', '-q', '-b', 'main');
  writeFileSync(join(sub, 'n.md'), plain);
  git(sub, 'add', '.');
  git(sub, 'commit', '-q', '-m', 'sub');
  git(vault, '-c', 'advice.addEmbeddedRepo=false', 'add', 'sub');
  git(vault, 'commit', '-q', '-m', 'add sub');
  const head = git(vault, 'rev-parse', 'HEAD').trim();
  const [added] = await append(home, read(vault, 'sub/n.md'), [log], { client: 'cli' });
  expect(readFileSync(join(sub, 'n.md'), 'utf8')).toContain(` ^${added.id}\n`);
  expect(git(vault, 'rev-parse', 'HEAD').trim()).toBe(head);
  expect(JSON.parse(auditLines()[0])).toMatchObject({ ids: [added.id], commit: null, uncommitted: 'note-not-clean' });
});

test('a branch that moved before the commit leaves the user\'s index as it was', async () => {
  const start = repository();
  const hook = join(vault, '.git', 'hooks', 'reference-transaction');
  writeFileSync(hook, '#!/bin/sh\n[ "$1" = prepared ] && exit 1\nexit 0\n');
  chmodSync(hook, 0o755);
  await expect(write()).rejects.toThrow(/were written but not committed: git update-ref failed/);
  expect(git(vault, 'rev-parse', 'HEAD').trim()).toBe(start);
  expect(git(vault, 'status', '--porcelain')).toBe(' M projects/billing.md\n');
  expect(JSON.parse(auditLines()[0])).toMatchObject({ commit: null, uncommitted: 'commit-failed' });
});

test('an audit log it cannot write refuses the batch before any write', async () => {
  const start = repository();
  writeFileSync(join(home, 'audit.jsonl'), '', { mode: 0o400 });
  await expect(write()).rejects.toThrow(/EACCES/);
  expect(readFileSync(note, 'utf8')).toBe(plain);
  expect(git(vault, 'rev-parse', 'HEAD').trim()).toBe(start);
  expect(readFileSync(join(home, 'audit.jsonl'), 'utf8')).toBe('');
});

test('audit mode: a config folder inside the vault is refused before any write', async () => {
  const inside = join(vault, 'config');
  mkdirSync(inside);
  await expect(append(inside, read(vault, path), [log], { client: 'cli' })).rejects.toThrow(/lies inside the vault/);
  expect(readFileSync(note, 'utf8')).toBe(plain);
  expect(readdirSync(inside)).toEqual([]);
});

test.each(['', 'CLI', '-cli', 'cli\nx', 'a'.repeat(65)])('refuses the client %j', async (client) => {
  await expect(append(home, read(vault, path), [log], { client })).rejects.toThrow(/a client is a name/);
  expect(readFileSync(note, 'utf8')).toBe(plain);
  expect(readdirSync(home)).toEqual([]);
});
