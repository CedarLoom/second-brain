// The batch commit of the write gateway: commits the text it wrote to one note, and nothing else, into the vault's own
// git repository. It never creates a repository and never changes another path of the user's index.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Why a batch has no commit.
export type Uncommitted = 'no-repository' | 'detached-head' | 'note-not-clean' | 'commit-failed';
// A note that can take the batch's commit: the branch head and the note's mode and blob in it.
export type Base = { root: string; path: string; head: string; mode: string; blob: string };

// Variables that point git at another repository, index or object store, as `git rev-parse --local-env-vars` lists
// them. A caller such as a git hook sets them; the vault's repository must not depend on them.
const local = [
  'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_CONFIG', 'GIT_CONFIG_PARAMETERS', 'GIT_CONFIG_COUNT', 'GIT_OBJECT_DIRECTORY',
  'GIT_DIR', 'GIT_WORK_TREE', 'GIT_IMPLICIT_WORK_TREE', 'GIT_GRAFT_FILE', 'GIT_INDEX_FILE', 'GIT_NO_REPLACE_OBJECTS',
  'GIT_REPLACE_REF_BASE', 'GIT_PREFIX', 'GIT_SHALLOW_FILE', 'GIT_COMMON_DIR',
];

// Runs git in the vault `root`, never in a repository above it, and returns its exit status and output.
function run(root: string, args: string[], { input, index }: { input?: string; index?: string } = {}) {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const name of local) delete env[name];
  Object.assign(env, { GIT_CEILING_DIRECTORIES: dirname(root), GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
  if (index) env.GIT_INDEX_FILE = index;
  const result = spawnSync('git', ['--literal-pathspecs', '-C', root, ...args], {
    env, input, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'],
  });
  if (result.error) throw result.error;
  return result;
}

function git(root: string, args: string[], options?: Parameters<typeof run>[2]) {
  const result = run(root, args, options);
  if (result.status !== 0) throw new Error(`git ${args[0]} failed in ${root}: ${result.stderr.trim()}`);
  return result.stdout.trim();
}

// The base of the note's commit, or why the batch gets none. `root` is the vault's real path, `path` the note's path
// in it and `text` the note as the gateway read it. A note with changes that are not in HEAD, staged or not, gets no
// commit: the commit would carry them. So does a note that HEAD holds under another case or in a submodule.
export function prepare(root: string, path: string, text: string): Base | { uncommitted: Uncommitted } {
  if (!existsSync(join(root, '.git'))) return { uncommitted: 'no-repository' };
  if (run(root, ['symbolic-ref', '-q', 'HEAD']).status !== 0) return { uncommitted: 'detached-head' };
  // Nothing staged and nothing untracked or ignored at the note's path.
  if (git(root, ['status', '--porcelain=v1', '-z', '--ignored', '--untracked-files=all', '--', path]) !== '') {
    return { uncommitted: 'note-not-clean' };
  }
  const head = git(root, ['rev-parse', '--verify', 'HEAD^{commit}']);
  const entry = /^(100644|100755) blob ([0-9a-f]+)\t([^\0]*)\0$/.exec(run(root, ['ls-tree', '-z', head, '--', path]).stdout);
  // The text read, not the working tree as status sees it: status skips a note marked assume-unchanged or
  // skip-worktree. Git on macOS lists a name with decomposed accents composed, so names compare in NFC.
  if (!entry || entry[3].normalize('NFC') !== path.normalize('NFC') || git(root, ['hash-object', `--path=${path}`, '--stdin'], { input: text }) !== entry[2]) {
    return { uncommitted: 'note-not-clean' };
  }
  return { root, path, head, mode: entry[1], blob: entry[2] };
}

// Commits `text` as the note of `base` on top of its head and returns the commit. The tree is the head's with only the
// note changed, built in a temporary index, so the user's staged changes stay staged. The branch moves only if it
// still points at the head; else the user's index gets the note's entry of the head back.
export function commit({ root, path, head, mode, blob: before }: Base, text: string, message: string) {
  const blob = git(root, ['hash-object', '-w', `--path=${path}`, '--stdin'], { input: text });
  const dir = mkdtempSync(join(tmpdir(), 'sb-index-'));
  try {
    const index = join(dir, 'index');
    git(root, ['read-tree', head], { index });
    git(root, ['update-index', '--cacheinfo', `${mode},${blob},${path}`], { index });
    const tree = git(root, ['write-tree'], { index });
    const sha = git(root, ['commit-tree', tree, '-p', head, '-F', '-'], { input: message });
    // The user's index takes the note as committed, so the next commit keeps the batch's lines.
    git(root, ['update-index', '--cacheinfo', `${mode},${blob},${path}`]);
    try {
      git(root, ['update-ref', '-m', message, 'HEAD', sha, head]);
    } catch (error) {
      git(root, ['update-index', '--cacheinfo', `${mode},${before},${path}`]);
      throw error;
    }
    return sha;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
