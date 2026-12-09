import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const pack = (id, title) => `---\nid: ${id}\ntitle: ${title}\nsummary: The ${title} pack.\nsetup: on\n---\n\n## When\n`;

// A scratch HOME with a vault at ~/brain and a copy of the plugin holding three packs, so the tests own the pack files.
function scratch(templates = []) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  const plugin = join(home, 'plugin');
  cpSync(join(root, 'scripts'), join(plugin, 'scripts'), { recursive: true });
  cpSync(join(root, 'templates/core.md'), join(plugin, 'templates/core.md'));
  writeFileSync(join(plugin, 'templates/crm.md'), pack('crm', 'People'));
  writeFileSync(join(plugin, 'templates/focus.md'), pack('focus', 'Focus'));
  writeFileSync(join(plugin, 'templates/wins.md'), pack('wins', 'Wins'));
  const run = (script, args) => spawnSync(process.execPath, [join(plugin, 'scripts', script), ...args], { env: { PATH: process.env.PATH, HOME: home }, encoding: 'utf8' });
  assert.equal(run('vault.mjs', ['init', '--vault', '~/brain']).status, 0);
  writeFileSync(join(home, '.config/second-brain/config.json'), JSON.stringify({ vault: '~/brain', templates }));
  const vault = join(home, 'brain');
  const planFile = join(home, 'plan.json');
  const command = (name) => (plan) => {
    writeFileSync(planFile, JSON.stringify(plan));
    return run('daily.mjs', [name, planFile]);
  };
  return { home, vault, at: (p) => join(vault, p), apply: command('apply'), weekly: command('weekly') };
}

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const pointer = 'session-2026-12-06T17-30-00-000Z-claude-code-s1.json';

// The plan the agent writes after reading the fixture inbox: core shapes, a line of the wins pack, its review and a conflict.
const plan = {
  files: [
    {
      file: 'billing.eml',
      source: 'mail 2026-12-05 "Billing draft"',
      add: [
        { note: 'projects/billing.md', heading: 'Tasks', lines: ['- [ ] Send the billing draft to Riya [due:: 2020-01-02]'] },
        { note: 'projects/billing.md', heading: 'Wins', lines: ['- Billing draft done [kind:: delivery]'] },
      ],
      meetings: [
        { date: '2020-01-05', time: '09:30', title: 'Billing sync', lines: ['- Sam asked for the draft'] },
        { date: '2020-01-05', time: '14:00', title: 'Billing review', lines: ['- Sam asked for the draft'] },
      ],
    },
    {
      file: 'staging.eml',
      source: 'mail 2026-12-06 "Staging access"',
      add: [
        { note: 'projects/billing.md', heading: 'Decisions', lines: ['- The billing page launches in March [status:: accepted]'] },
        { note: 'projects/billing.md', heading: 'Log', lines: ['- 2026-12-06 Riya may need staging access'] },
      ],
    },
    {
      file: pointer,
      source: 'session web-shop 2026-12-06',
      add: [{ note: 'projects/web-shop.md', heading: 'Tasks', lines: ['- [ ] Add the checkout tests'] }],
      fixes: [{ slug: 'checkout-timeout', error: 'Error: ETIMEDOUT checkout', lines: ['- Raise the client timeout to 30 s'] }],
    },
    // A due marker in the source is not the task's due date.
    { file: '.meeting.txt', source: 'file .meeting.txt \u{1F4C5} 2020-01-03', add: [{ note: 'projects/web-shop.md', heading: 'Tasks', lines: ['- [ ] Book the room'] }] },
  ],
  review: { wins: ['  - Billing draft done (source: [billing](<../projects/billing.md>))'] },
  conflicts: [{ note: 'projects/web-shop.md', rule: 'Customer data stays out of notes' }],
};

test('two mails and a session pointer give project notes, a meeting, a fix, archive moves and the review', () => {
  const { at, apply } = scratch(['wins', 'focus']);
  const day = today();
  writeFileSync(at('rules.md'), '# Rules\n\n## Employer rules\n\n## Your rules\n\n### No notes from #payroll\nSkip: #payroll\n');
  writeFileSync(at('inbox/billing.eml'), 'From: Sam Lee <sam@example.com>\nDate: Sat, 5 Dec 2026 09:00:00 +0100\nSubject: Billing draft\n\nPlease send the draft to Riya by January 2.\n');
  writeFileSync(at('inbox/staging.eml'), 'From: Riya Patel <riya@example.com>\nDate: Sun, 6 Dec 2026 10:00:00 +0100\nSubject: Staging access\n\nThe page launches in March. I may need staging access.\n');
  writeFileSync(at(`inbox/${pointer}`), JSON.stringify({ agent: 'claude-code', project: 'web-shop', session_id: 's1', transcript_path: null, ended_at: '2026-12-06T17:30:00.000Z' }));
  writeFileSync(at('inbox/.meeting.txt'), 'Nothing to keep.\n');
  writeFileSync(at('inbox/Unread.MD'), 'not in the plan');
  writeFileSync(at('inbox/scan.pdf'), 'not read by the daily run');
  mkdirSync(at(`archive/${day}`));
  writeFileSync(at(`archive/${day}/billing.eml`), 'an older mail');
  const billing = [
    '# billing', '', 'The new billing page.', '', '```md', '~~~', '## Tasks', '- [ ] Example [due:: 2020-01-03]', '```', '',
    '## Tasks', '', '- [ ] My own task [due:: 2999-01-01]', '', '### Later', '', '- [ ] Someday', '',
    '## Log', '', '- [ ] Stray box [due:: 2020-01-01]', '',
  ];
  writeFileSync(at('projects/billing.md'), billing.join('\n'));
  writeFileSync(at('projects/hr.md'), '# hr\n\nFrom #payroll.\n');

  const r = apply(plan);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^files left in inbox\/: 1$/m);

  assert.equal(readFileSync(at('projects/billing.md'), 'utf8'), [
    '# billing', '', 'The new billing page.', '', '```md', '~~~', '## Tasks', '- [ ] Example [due:: 2020-01-03]', '```', '',
    '## Tasks', '', '- [ ] My own task [due:: 2999-01-01]',
    '- [ ] Send the billing draft to Riya [due:: 2020-01-02] (source: mail 2026-12-05 "Billing draft")', '',
    '### Later', '', '- [ ] Someday', '',
    '## Log', '', '- [ ] Stray box [due:: 2020-01-01]',
    '- 2026-12-06 Riya may need staging access (source: mail 2026-12-06 "Staging access")', '',
    '## Wins', '', '- Billing draft done [kind:: delivery] (source: mail 2026-12-05 "Billing draft")', '',
    '## Decisions', '', '- The billing page launches in March [status:: accepted] (source: mail 2026-12-06 "Staging access")', '',
  ].join('\n'));
  assert.equal(readFileSync(at('projects/web-shop.md'), 'utf8'),
    '# web-shop\n\n## Tasks\n\n- [ ] Add the checkout tests (source: session web-shop 2026-12-06)\n- [ ] Book the room (source: file .meeting.txt \u{1F4C5} 2020-01-03)\n');
  assert.equal(readFileSync(at('research/fix-checkout-timeout.md'), 'utf8'), '# Error: ETIMEDOUT checkout\n\n- Raise the client timeout to 30 s (source: session web-shop 2026-12-06)\n');
  assert.equal(readFileSync(at('daily/2020-01-05.md'), 'utf8'), [
    '# 2020-01-05', '', '## Meetings', '',
    '### 09:30 Billing sync', '', '- Sam asked for the draft (source: mail 2026-12-05 "Billing draft")', '',
    '### 14:00 Billing review', '', '- Sam asked for the draft (source: mail 2026-12-05 "Billing draft")', '',
  ].join('\n'));

  assert.deepEqual(readdirSync(at('inbox')).sort(), ['Unread.MD', 'scan.pdf']);
  assert.deepEqual(readdirSync(at(`archive/${day}`)).sort(), ['.meeting.txt', 'billing-1.eml', 'billing.eml', pointer, 'staging.eml']);
  assert.equal(readFileSync(at(`archive/${day}/billing.eml`), 'utf8'), 'an older mail');

  const review = [
    '## Review', '',
    '### Tasks', '', '- Overdue 2020-01-02: Send the billing draft to Riya (source: [billing](<../projects/billing.md>))', '',
    '### Wins', '', '- Billing draft done (source: [billing](<../projects/billing.md>))', '',
    '### Focus', '', '- None', '',
    '### Visibility chances', '', '- None', '',
    '### Possible rule conflicts', '',
    '- [projects/hr.md](<../projects/hr.md>): No notes from #payroll (source: rules.md)',
    '- [projects/web-shop.md](<../projects/web-shop.md>): Customer data stays out of notes (source: rules.md)', '',
  ].join('\n');
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), `# ${day}\n\n${review}`);

  // A second run's audit does not flag the first review's conflicts, which name the rule; a third flags a pack line of the second.
  const payroll = '- Paid through #payroll (source: [billing](<../projects/billing.md>))';
  const again = apply({ files: [], review: { wins: [payroll] }, conflicts: plan.conflicts });
  assert.equal(again.status, 0, again.stderr);
  const second = review.replace('- Billing draft done (source: [billing](<../projects/billing.md>))', payroll);
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), `# ${day}\n\n${review}\n${second}`);
  assert.equal(apply({ files: [] }).status, 0);
  assert.match(readFileSync(at(`daily/${day}.md`), 'utf8'), new RegExp(`- \\[daily/${day}\\.md\\]\\(<\\.\\./daily/${day}\\.md>\\): No notes from #payroll \\(source: rules\\.md\\)\\n`));
});

test('a note written before its archive move fails is printed, and a rerun adds its lines once, also after a tick', () => {
  const { vault, at, apply } = scratch();
  writeFileSync(at('inbox/call.txt'), 'Call Sam.\n');
  const calls = {
    files: [{
      file: 'call.txt',
      source: 'file call.txt 2026-12-06',
      add: [{ note: 'projects/calls.md', heading: 'Tasks', lines: ['- [ ] Call Sam'] }],
      fixes: [{ slug: 'dial-error', error: 'Error: no line', lines: ['- Dial 0 first'] }],
    }],
  };
  chmodSync(join(vault, 'archive'), 0o500);
  const r = apply(calls);
  chmodSync(join(vault, 'archive'), 0o700);
  assert.equal(r.status, 1);
  assert.equal(r.stdout, 'added call.txt to projects/calls.md\nadded call.txt to research/fix-dial-error.md\n');
  assert.ok(existsSync(at('inbox/call.txt')));
  writeFileSync(at('projects/calls.md'), '# calls\n\n## Tasks\n\n- [x] Call Sam (source: file call.txt 2026-12-06) [completion:: 2026-12-07]\n');
  writeFileSync(at('research/fix-dial-error.md'), '# Error: no line\n\n- Dial 0 first (source: file call.txt 2026-12-06)\n- My own note\n');
  assert.equal(apply(calls).status, 0);
  assert.equal(readFileSync(at('projects/calls.md'), 'utf8'), '# calls\n\n## Tasks\n\n- [x] Call Sam (source: file call.txt 2026-12-06) [completion:: 2026-12-07]\n');
  assert.equal(readFileSync(at('research/fix-dial-error.md'), 'utf8'), '# Error: no line\n\n- Dial 0 first (source: file call.txt 2026-12-06)\n- My own note\n');
});

test('a plan with a bad entry after a good one changes nothing', () => {
  const { at, apply } = scratch(['wins']);
  writeFileSync(at('inbox/a.txt'), 'a');
  writeFileSync(at('inbox/b.txt'), 'b');
  writeFileSync(at('inbox/scan.pdf'), 'pdf');
  writeFileSync(at('research/fix-taken.md'), '# Error: other\n');
  const good = { file: 'a.txt', source: 'file a.txt 2026-12-06', add: [{ note: 'projects/a.md', heading: 'Log', lines: ['- 2026-12-06 A'] }] };
  const bad = (more) => ({ files: [good, { file: 'b.txt', source: 'file b.txt 2026-12-06', ...more }] });
  const cases = [
    [bad({ add: [{ note: 'people/sam.md', heading: 'Log', lines: ['- 2026-12-06 Sam'] }] }), /crm pack/],
    [bad({ add: [{ note: 'projects/a.md', heading: 'Mentioned', lines: ['- x'] }] }), /heading must be one of/],
    [bad({ add: [{ note: 'daily/2026-12-11.md', heading: 'Weekly status', lines: ['- x'] }] }), /heading must be one of/],
    [{ ...bad({}), weekly: ['- Shipped it'] }, /weekly\[0\] must be/],
    [{ ...bad({}), weekly: ['- Shipped it [kind:: delivery] (source: chat)'] }, /may not hold a \[field::\]/],
    [{ ...bad({}), weekly: Array.from({ length: 21 }, (_, k) => `- Win ${k} (source: chat)`) }, /at most 20/],
    [{ ...bad({}), weekly: ['- Shipped it (kind:: delivery) (source: chat)'] }, /may not hold a \[field::\]/],
    [{ ...bad({}), weekly: ['-  [x] Shipped it (source: chat)'] }, /weekly\[0\] must be/],
    [{ ...bad({}), visibility: ['- Show the win to Riya (source: chat)'] }, /goals\.md/],
    [{ ...bad({}), visibility: ['- Show the win to Riya (source: chat; people/riya.md)'] }, /goals\.md/],
    [bad({ add: [{ note: 'projects/../x.md', heading: 'Log', lines: ['- x'] }] }), /note must be/],
    [bad({ add: [{ note: 'projects/a.md', heading: 'Tasks', lines: ['- x'] }] }), /open task/],
    [bad({ add: [{ note: 'projects/a.md', heading: 'Tasks', lines: ['- [ ] x [due:: 2026-02-30]'] }] }), /due:: 2026-02-30/],
    [bad({ fixes: [{ slug: 'a/b', error: 'E', lines: ['- x'] }] }), /slug/],
    [bad({ fixes: [{ slug: 'taken', error: 'Error: new', lines: ['- x'] }] }), /exists with other text/],
    [{ ...bad({}), review: { focus: ['- x (source: chat)'] } }, /not an active pack/],
    [{ ...bad({}), conflicts: [{ note: '../x.md', rule: 'R' }] }, /inside the vault/],
    [{ ...bad({}), conflicts: [{ note: 'projects/a](x) [b.md', rule: 'R' }] }, /inside the vault/],
    [{ ...bad({}), review: { wins: ['- [ ] x (source: chat)'] } }, /without a checkbox/],
    [bad({ file: 'scan.pdf' }), /is not a/],
  ];
  for (const [p, error] of cases) {
    const r = apply(p);
    assert.equal(r.status, 1, String(error));
    assert.match(r.stderr, error);
    assert.deepEqual(readdirSync(at('inbox')).sort(), ['a.txt', 'b.txt', 'scan.pdf']);
    assert.deepEqual(readdirSync(at('projects')), []);
    assert.deepEqual(readdirSync(at('archive')), []);
    assert.deepEqual(readdirSync(at('daily')), []);
  }
});

test('an unreadable .md folder in projects/ is skipped with a log line so the review still writes', () => {
  const { at, apply } = scratch();
  const locked = at('projects/locked.md');
  writeFileSync(at('projects/billing.md'), '# billing\n\n## Tasks\n\n- [ ] Send draft [due:: 2020-01-02]\n');
  mkdirSync(locked);
  chmodSync(locked, 0o000);
  const r = apply({ files: [] });
  chmodSync(locked, 0o700);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /projects\/locked\.md/);
  const day = today();
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), [
    `# ${day}`, '', '## Review', '',
    '### Tasks', '', '- Overdue 2020-01-02: Send draft (source: [billing](<../projects/billing.md>))', '',
    '### Visibility chances', '', '- None', '',
    '### Possible rule conflicts', '', '- None', '',
  ].join('\n'));
});

test('a broken symlink at daily/<date>.md is refused and writes nothing outside the vault', () => {
  const { home, at, apply } = scratch();
  const outside = join(home, 'outside.md');
  symlinkSync(outside, at(`daily/${today()}.md`));
  const r = apply({ files: [] });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /symlink/);
  assert.equal(existsSync(outside), false);
});

test('files in inbox/<project>/ and inbox/general/ file and archive by their folder, and a project folder files into its note alone', () => {
  // General/ in any case is general/, and a name stored decomposed (NFD) is found under its composed (NFC) form.
  const { home, at, apply } = scratch();
  const day = today();
  for (const d of ['inbox/web-shop/deeper', 'inbox/General', 'inbox/skipped']) mkdirSync(at(d), { recursive: true });
  mkdirSync(join(home, 'outside'));
  writeFileSync(join(home, 'outside/p.txt'), 'outside');
  symlinkSync(join(home, 'outside'), at('inbox/linked'));
  for (const f of ['web-shop/a.txt', 'web-shop/left.txt', 'web-shop/deeper/d.txt', 'web-shop/Cafe\u0301.txt', 'General/b.txt', 'skipped/x.txt', 'c.txt']) writeFileSync(at(`inbox/${f}`), f);
  const tree = () => ['', 'web-shop', 'web-shop/deeper', 'General', 'skipped'].map((d) => readdirSync(at(`inbox/${d}`)).sort());
  const before = tree();
  const entry = (file, note) => ({ file, source: `file ${file.split('/').pop()} 2026-12-06`, add: [{ note, heading: 'Log', lines: [`- 2026-12-06 ${file}`] }] });

  for (const [file, error] of [['web-shop/a.txt', /files into projects\/web-shop\.md/], ['skipped/x.txt'], ['web-shop/deeper/d.txt'], ['web-shop/../c.txt'], ['linked/p.txt']]) {
    const r = apply({ files: [entry('c.txt', 'projects/billing.md'), entry(file, 'projects/billing.md')] });
    assert.equal(r.status, 1, file);
    assert.match(r.stderr, error ?? /is not a .* file in inbox\/ or one of its folders/);
    assert.deepEqual(tree(), before);
    assert.deepEqual(readdirSync(at('projects')), []);
    assert.equal(readFileSync(join(home, 'outside/p.txt'), 'utf8'), 'outside');
  }

  const files = [entry('web-shop/a.txt', 'projects/web-shop.md'), entry('web-shop/Caf\u00e9.txt', 'projects/web-shop.md'), entry('General/b.txt', 'projects/billing.md'), entry('c.txt', 'projects/billing.md')];
  const r = apply({ files });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^files left in inbox\/: 1$/m);
  assert.equal(readFileSync(at('projects/web-shop.md'), 'utf8'),
    '# web-shop\n\n## Log\n\n- 2026-12-06 web-shop/a.txt (source: file a.txt 2026-12-06)\n- 2026-12-06 web-shop/Caf\u00e9.txt (source: file Caf\u00e9.txt 2026-12-06)\n');
  assert.deepEqual(readdirSync(at(`archive/${day}`)).sort(), ['General', 'c.txt', 'web-shop']);
  assert.deepEqual(readdirSync(at(`archive/${day}/web-shop`)).map((f) => f.normalize('NFC')).sort(), ['Caf\u00e9.txt', 'a.txt']);
  assert.deepEqual(readdirSync(at(`archive/${day}/General`)), ['b.txt']);
  assert.deepEqual(tree(), [['General', 'linked', 'skipped', 'web-shop'], ['deeper', 'left.txt'], ['d.txt'], [], ['x.txt']]);
});

test('a project folder files into its note as stored, also when the folder and the plan name it in another Unicode form', () => {
  const { at, apply } = scratch();
  const [nfc, nfd] = ['Caf\u00e9', 'Cafe\u0301'];
  writeFileSync(at(`projects/${nfc}.md`), `# ${nfc}\n`);
  mkdirSync(at(`inbox/${nfd}`));
  writeFileSync(at(`inbox/${nfd}/menu.txt`), 'menu');
  const r = apply({ files: [{ file: `${nfd}/menu.txt`, source: 'file menu.txt 2026-12-06', add: [{ note: `projects/${nfd}.md`, heading: 'Log', lines: ['- 2026-12-06 New menu'] }] }] });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(at('projects')), [`${nfc}.md`]);
  assert.equal(readFileSync(at(`projects/${nfc}.md`), 'utf8'), `# ${nfc}\n\n## Log\n\n- 2026-12-06 New menu (source: file menu.txt 2026-12-06)\n`);
});

test('a folder whose archive name an earlier run gave to a file archives under a numbered name, and both stay', () => {
  const { at, apply } = scratch();
  const day = today();
  writeFileSync(at('inbox/x.md'), 'top');
  assert.equal(apply({ files: [{ file: 'x.md', source: 'file x.md 2026-12-06' }] }).status, 0);
  mkdirSync(at('inbox/x.md'));
  writeFileSync(at('inbox/x.md/a.txt'), 'inner');
  const r = apply({ files: [{ file: 'x.md/a.txt', source: 'file a.txt 2026-12-06' }] });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(at(`archive/${day}/x.md`), 'utf8'), 'top');
  assert.equal(readFileSync(at(`archive/${day}/x.md-1/a.txt`), 'utf8'), 'inner');
});

const win = '- Shipped the billing page (source: [billing](<../projects/billing.md>))';
const chance = '- Show the billing page to Riya Patel, who asked for it (source: [billing](<../projects/billing.md>); goals.md)';

test('the daily run writes the weekly status before the review, and the visibility chances into it', () => {
  const { at, apply } = scratch();
  const day = today();
  const r = apply({ files: [], weekly: [win], visibility: [chance] });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`^weekly status in daily/${day}\\.md\nreview in daily/${day}\\.md\n`));
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), [
    `# ${day}`, '', '## Weekly status', '', win, '',
    '## Review', '', '### Tasks', '', '- None', '', '### Visibility chances', '', chance, '', '### Possible rule conflicts', '', '- None', '',
  ].join('\n'));
});

test('the weekly command writes only the weekly status, adds a line once and keeps the user\'s text', () => {
  const { at, weekly } = scratch();
  const day = today();
  writeFileSync(at('inbox/call.txt'), 'Call Sam.\n');
  writeFileSync(at(`daily/${day}.md`), `# ${day}\n\nMy own note.\n`);
  assert.equal(weekly({ files: [{ file: 'call.txt', source: 'file call.txt 2026-12-06' }], weekly: [win] }).status, 1);
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), `# ${day}\n\nMy own note.\n`);
  const r = weekly({ weekly: [win] });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, `weekly status in daily/${day}.md\n`);
  assert.equal(weekly({ weekly: [win, '- Decided to launch in March (source: [billing](<../projects/billing.md>))'] }).status, 0);
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'),
    `# ${day}\n\nMy own note.\n\n## Weekly status\n\n${win}\n- Decided to launch in March (source: [billing](<../projects/billing.md>))\n`);
  assert.deepEqual(readdirSync(at('inbox')), ['call.txt']);
  assert.deepEqual(readdirSync(at('archive')), []);
  // The limit holds for the whole section, and an empty draft adds no "- None" to it.
  const more = Array.from({ length: 19 }, (_, k) => `- Win ${k} (source: chat)`);
  assert.match(weekly({ weekly: more }).stderr, /would hold 21 weekly status lines/);
  assert.deepEqual([weekly({ weekly: [] })].map((r) => [r.status, r.stdout]), [[0, '']]);
  assert.equal(weekly([win]).status, 1);
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'),
    `# ${day}\n\nMy own note.\n\n## Weekly status\n\n${win}\n- Decided to launch in March (source: [billing](<../projects/billing.md>))\n`);
});

test('a daily run whose weekly status would pass the limit moves no file', () => {
  const { at, apply } = scratch();
  const day = today();
  const full = Array.from({ length: 20 }, (_, k) => `- Win ${k} (source: chat)`);
  writeFileSync(at(`daily/${day}.md`), `# ${day}\n\n## Weekly status\n\n${full.join('\n')}\n`);
  writeFileSync(at('inbox/a.txt'), 'a');
  const r = apply({ files: [{ file: 'a.txt', source: 'file a.txt 2026-12-06', add: [{ note: 'projects/a.md', heading: 'Log', lines: ['- 2026-12-06 A'] }] }], weekly: [win] });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /would hold 21/);
  assert.deepEqual(readdirSync(at('inbox')), ['a.txt']);
  assert.deepEqual(readdirSync(at('projects')), []);
  // A section the user grew past the limit takes a run that adds nothing.
  writeFileSync(at(`daily/${day}.md`), `# ${day}\n\n## Weekly status\n\n${full.join('\n')}\n${win}\n`);
  assert.equal(apply({ files: [], weekly: [win] }).status, 0);
});

test('a plan with weekly null writes no weekly status, and a people/ note names a person only while the crm pack is on', () => {
  const { at, apply } = scratch(['crm']);
  const people = '- Show the billing page to Sam (source: [billing](<../projects/billing.md>); people/sam.md)';
  assert.equal(apply({ files: [], weekly: null, visibility: [people] }).status, 0);
  const text = readFileSync(at(`daily/${today()}.md`), 'utf8');
  assert.doesNotMatch(text, /Weekly status/);
  assert.match(text, /### Visibility chances\n\n- Show the billing page to Sam/);
});

test('an empty weekly status says none', () => {
  const { at, weekly } = scratch();
  const day = today();
  assert.equal(weekly({ weekly: [] }).status, 0);
  assert.equal(readFileSync(at(`daily/${day}.md`), 'utf8'), `# ${day}\n\n## Weekly status\n\n- None\n`);
});
