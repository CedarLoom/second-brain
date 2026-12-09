import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

// A scratch HOME with a vault at ~/brain and the config folder in $SECOND_BRAIN_HOME.
function scratch() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  const env = { PATH: process.env.PATH, HOME: home, SECOND_BRAIN_HOME: join(home, 'config') };
  const run = (script, args = []) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { env, encoding: 'utf8' });
  assert.equal(run('vault.mjs', ['init', '--vault', '~/brain']).status, 0);
  const write = (path, text) => {
    mkdirSync(join(home, 'brain', path, '..'), { recursive: true });
    writeFileSync(join(home, 'brain', path), text);
  };
  return { home, run, write };
}

// Free text the page must not carry: log, win, effect and meeting text, an alias and a mail address.
const PLANTED = ['PLANTED-LOG', 'PLANTED-WIN', 'PLANTED-EFFECT', 'PLANTED-MEETING', 'Sammy', 'sam@example.com'];

function fixture(write) {
  write('people/Sam Lee.md', '---\naliases: [Sammy, sam@example.com]\norg: Acme\nrelation: manager\n---\n\n## Working with\n\n## Log\n- 2026-12-01 PLANTED-LOG review [project:: [[billing]]] (source: chat)\n');
  write('people/Riya Patel.md', '---\naliases:\n  - Riya\norg: Globex\nrelation: stakeholder\n---\n\n## Log\n- 2026-11-15 Asked for pricing (source: chat)\n');
  write(
    'goals.md',
    '# Goals\n\n## Audience\n- Riya Patel\n- Dana Fox\n\n## Review criteria\n\n### Criteria\n- Customer impact: at Senior: ships; at Staff: shapes (source: Ladder, Impact)\n- Mentoring: at Senior: helps; at Staff: grows (source: Ladder, Leadership)\n- Technical scope: at Senior: team; at Staff: org (source: Ladder, Scope)\n',
  );
  write(
    'projects/billing.md',
    [
      '# billing',
      '',
      '## Log',
      '- 2026-11-01 Started the PLANTED-LOG work (source: chat)',
      '',
      '## Wins',
      '- 2026-11-20 Shipped the PLANTED-WIN page [kind:: delivery] [effect:: PLANTED-EFFECT] [seen:: Riya Patel] [criterion:: Customer impact] (source: chat)',
      '- 2026-11-25 Wrote the docs [kind:: docs] [criterion:: mentoring] (source: chat)',
      '',
      '## Commitments',
      '- [ ] Send the review [owe:: [[Riya Patel]]] [due:: 2026-11-01] (source: chat 2026-10-20)',
      '  - moved to 2026-12-30 (source: chat 2026-10-25)',
      '- [x] Budget [wait:: sam@example.com] [completion:: 2026-11-02] (source: chat 2026-10-21)',
      '- [ ] Numbers [wait:: Kim Ng] (source: mail 2026-11-03 "Numbers")',
      '',
    ].join('\n'),
  );
  // The review repeats a commitment line: a view, so it adds no interaction.
  write('daily/2026-11-30.md', '# 2026-11-30\n\n## Meetings\n\n### 10:00 Billing sync\n- Sammy asked for PLANTED-MEETING numbers [project:: billing] (source: mail)\n\n## Review\n\n- [ ] Send the review [owe:: Riya Patel] (source: chat 2026-10-20)\n');
}

test('the dashboard embeds the counts of the vault and none of its free text, aliases or mail addresses', () => {
  const { home, run, write } = scratch();
  fixture(write);
  const r = run('dashboard.mjs');
  assert.equal(r.status, 0, r.stderr);
  const out = join(home, 'config/dashboard.html');
  assert.equal(r.stdout.trim(), out);
  assert.equal(statSync(out).mode & 0o777, 0o600);
  const html = readFileSync(out, 'utf8');
  for (const text of PLANTED) assert.ok(!html.includes(text), `the page carries ${text}`);

  const data = JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]);
  assert.deepEqual(data.people, [
    { name: 'Riya Patel', org: 'Globex', relation: 'stakeholder' },
    { name: 'Sam Lee', org: 'Acme', relation: 'manager' },
    { name: 'Dana Fox', org: null, relation: null },
    { name: 'Kim Ng', org: null, relation: null },
  ]);
  assert.deepEqual(data.projects, ['billing']);
  assert.deepEqual(data.criteria, ['Customer impact', 'Mentoring', 'Technical scope']);
  assert.deepEqual(data.audience, [0, 2]);
  const key = (x) => `${x.d} ${x.s} ${x.p} ${x.j}`;
  assert.deepEqual(data.interactions.map(key).sort(), [
    '2026-10-20 owe 0 0',
    '2026-10-21 wait 1 0',
    '2026-11-03 wait 3 0',
    '2026-11-15 log 0 -1',
    '2026-11-20 seen 0 0',
    '2026-11-30 meeting 1 0',
    '2026-12-01 log 1 0',
  ]);
  assert.deepEqual(data.wins, [
    { d: '2026-11-20', k: 0, e: true, c: 0, seen: [0], j: 0 },
    { d: '2026-11-25', k: 2, e: false, c: 1, seen: [], j: 0 },
  ]);
  assert.deepEqual(data.commitments, [
    { p: 0, dir: 'owe', open: true, due: '2026-12-30' },
    { p: 1, dir: 'wait', open: false, due: null },
    { p: 3, dir: 'wait', open: true, due: null },
  ]);
});

test('the page allows only its own inline scripts, by hash, and loads nothing', () => {
  const { home, run } = scratch();
  assert.equal(run('dashboard.mjs').status, 0);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  assert.match(csp, /^default-src 'none'; script-src /);
  const scripts = [...html.matchAll(/<script>(.*?)<\/script>/gs)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  assert.equal(scripts.length, 4);
  assert.equal(csp.split('; ')[1], `script-src ${scripts.join(' ')}`);
  assert.doesNotMatch(html, /<script[^>]*\ssrc=|<link\b/);
});
