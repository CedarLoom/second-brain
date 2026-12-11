import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const sb = fileURLToPath(new URL('../src/sb.ts', import.meta.url));

test('prints the version', () => {
  const result = spawnSync(process.execPath, [sb, '--version'], { encoding: 'utf8' });
  expect(result.stdout).toBe('0.0.0\n');
  expect(result.status).toBe(0);
});
