import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const vaultScript = fileURLToPath(new URL('../scripts/vault.mjs', import.meta.url));
const dailyScript = fileURLToPath(new URL('../scripts/daily.mjs', import.meta.url));

const pointer = 'session-2026-12-06T17-30-00-000Z-claude-code-s1.json';

// The plan the agent writes after reading the fixture inbox.
const plan = [
  {
    file: 'billing.eml',
    source: 'Sam Lee <sam@example.com>, 2026-12-05, Billing draft',
    project: 'billing',
    tasks: [{ text: 'Send the billing draft to Riya', due: '2020-01-02' }],
  },
  {
    file: 'staging.eml',
    source: 'Riya Patel <riya@example.com>, 2026-12-06, Staging access',
    project: 'billing',
    mentions: ['Riya may need staging access'],
    notes: ['The billing page launches in March'],
  },
  {
    file: pointer,
    source: 'session s1 (claude-code, web-shop), 2026-12-06',
    project: 'web-shop',
    tasks: [{ text: 'Add the checkout tests' }],
  },
];

test('two mails and a session pointer give notes, tasks, archive moves and the review', () => {
  const home = mkdtempSync(join(tmpdir(), 'second-brain-'));
  try {
    const env = { PATH: process.env.PATH, HOME: home };
    const run = (file, args) => spawnSync(process.execPath, [file, ...args], { env, encoding: 'utf8' });
    assert.equal(run(vaultScript, ['init', '--vault', '~/brain']).status, 0);
    const vault = join(home, 'brain');
    const at = (p) => join(vault, p);
    writeFileSync(at('inbox/billing.eml'), 'From: Sam Lee <sam@example.com>\nDate: Sat, 5 Dec 2026 09:00:00 +0100\nSubject: Billing draft\n\nPlease send the draft to Riya by January 2.\n');
    writeFileSync(at('inbox/staging.eml'), 'From: Riya Patel <riya@example.com>\nDate: Sun, 6 Dec 2026 10:00:00 +0100\nSubject: Staging access\n\nThe page launches in March. I may need staging access.\n');
    writeFileSync(at(`inbox/${pointer}`), JSON.stringify({ agent: 'claude-code', project: 'web-shop', session_id: 's1', transcript_path: null, ended_at: '2026-12-06T17:30:00.000Z' }));
    writeFileSync(at('inbox/scan.pdf'), 'not in the plan');
    writeFileSync(at('projects/billing.md'), '# billing\n\nThe new billing page.\n');
    writeFileSync(at('projects/old-site.md'), '# old-site\n\n## Tasks\n\n- [ ] Renew the domain [due:: 2999-01-01]\n');
    const old = new Date(2020, 0, 1, 12);
    utimesSync(at('projects/old-site.md'), old, old);
    const planFile = join(home, 'plan.json');
    writeFileSync(planFile, JSON.stringify(plan));

    const r = run(dailyScript, ['apply', planFile]);
    assert.equal(r.status, 0, r.stderr);

    assert.equal(readFileSync(at('projects/billing.md'), 'utf8'), [
      '# billing',
      '',
      'The new billing page.',
      '',
      '## Tasks',
      '',
      '- [ ] Send the billing draft to Riya [due:: 2020-01-02]',
      '  - Source: Sam Lee <sam@example.com>, 2026-12-05, Billing draft',
      '',
      '## Mentioned',
      '',
      '- Riya may need staging access',
      '  - Source: Riya Patel <riya@example.com>, 2026-12-06, Staging access',
      '',
      '## Notes',
      '',
      '- The billing page launches in March',
      '  - Source: Riya Patel <riya@example.com>, 2026-12-06, Staging access',
      '',
    ].join('\n'));
    assert.equal(readFileSync(at('projects/web-shop.md'), 'utf8'), [
      '# web-shop',
      '',
      '## Tasks',
      '',
      '- [ ] Add the checkout tests',
      '  - Source: session s1 (claude-code, web-shop), 2026-12-06',
      '',
    ].join('\n'));

    assert.deepEqual(readdirSync(at('inbox')).sort(), ['scan.pdf']);
    const [day] = readdirSync(at('archive'));
    assert.match(day, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(readdirSync(at(`archive/${day}`)).sort(), ['billing.eml', pointer, 'staging.eml']);

    assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), [
      `# ${day}`,
      '',
      '## Review',
      '',
      '### Due or overdue',
      '',
      '- Overdue 2020-01-02: Send the billing draft to Riya ([billing](<../projects/billing.md>))',
      '',
      '### Stale projects',
      '',
      '- [old-site](<../projects/old-site.md>): no change since 2020-01-01',
      '',
      '### Mentioned, not yet a task',
      '',
      '- Riya may need staging access ([billing](<../projects/billing.md>))',
      '',
    ].join('\n'));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
