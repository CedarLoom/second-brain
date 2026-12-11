// `pnpm vt <path> '<name>'`: runs the Vitest tests under a path whose name matches, and fails unless a test passed and
// none failed. `vitest run -t` alone exits 0 when the name matches no test, so this reads the run's JSON report.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const [path, name, ...extra] = process.argv.slice(2);
if (!path || !name || extra.length > 0) {
  console.error("usage: pnpm vt <path> '<test name>'");
  process.exit(2);
}

const vitest = fileURLToPath(new URL('../../node_modules/vitest/vitest.mjs', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'vt-'));
try {
  const report = join(dir, 'report.json');
  const run = spawnSync(
    process.execPath,
    [vitest, 'run', path, '-t', name, '--reporter=default', '--reporter=json', `--outputFile.json=${report}`],
    { stdio: 'inherit' },
  );
  if (run.error) throw run.error;
  const { numPassedTests, numFailedTests } = JSON.parse(readFileSync(report, 'utf8'));
  if (run.status !== 0 || numFailedTests > 0 || numPassedTests === 0) {
    console.error(`vt: ${numPassedTests} passed, ${numFailedTests} failed under ${path} for "${name}"`);
    process.exitCode = 1;
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
