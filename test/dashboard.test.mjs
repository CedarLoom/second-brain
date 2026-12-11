import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'vitest';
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

// Free text the page must not carry: log, win, effect, meeting, audience and field text, a source, a task of a people note,
// an alias and a mail address.
const PLANTED = ['PLANTED-STATUS', 'PLANTED-DSTATUS', 'PLANTED-TASKFIELD', 'PLANTED-TASKSOURCE', 'PLANTED-PEOPLETASK', 'PLANTED-AUDIENCE', 'PLANTED-ROLE', 'PLANTED-LINKNOTE', 'PLANTED-DASH', 'PLANTED-SUBJECT', 'PLANTED-OWE', 'PLANTED-FENCE', 'PLANTED-LOG', 'PLANTED-WIN', 'PLANTED-EFFECT', 'PLANTED-MEETING', 'Sammy', 'sam@example.com', 'ops@example.com'];

function fixture(write) {
  // Aliases as a flow list, a quoted alias keeps its comma; "May" is also an everyday word.
  write('people/Sam Lee.md', '---\naliases: [Sammy, "Lee, Sam", sam@example.com]\norg: Acme\nrelation: manager\n---\n\n## Working with\n\n## Log\n- 2026-12-01 PLANTED-LOG review [project:: [[billing]]] (source: chat)\n\n## Tasks\n- [ ] PLANTED-PEOPLETASK [due:: 2026-11-01]\n');
  write('people/Riya Patel.md', '---\naliases:\n  - Riya\n  - May\norg: Globex\nrelation: stakeholder\n---\n\n## Log\n- 2026-11-15 Asked for pricing (source: chat "[project:: billing]")\n');
  // A project note named with a mail address stays off the page.
  write('projects/ops@example.com.md', '# ops\n');
  write(
    'goals.md',
    '# Goals\n\n## Audience\n- Riya Patel: PLANTED-AUDIENCE\n- Dana Fox (PLANTED-ROLE)\n- [[Kim Ng]] PLANTED-LINKNOTE\n- Lee Wu \u2014 PLANTED-DASH\n\n## Review criteria\n\n### Criteria\n- Customer impact (IC): at Senior: ships; at Staff: shapes (source: Ladder, Impact)\n- Mentoring: at Senior: helps; at Staff: grows (source: Ladder, Leadership)\n- Technical scope: at Senior: team; at Staff: org (source: Ladder, Scope)\n',
  );
  write(
    'projects/billing.md',
    [
      // A status outside the core's values stays off the page.
      '---',
      'status: PLANTED-STATUS',
      '---',
      '# billing',
      '',
      '## Log',
      '- 2026-11-01 Started the PLANTED-LOG work (source: chat)',
      // A tilde line inside a backtick fence closes nothing.
      '```md',
      '~~~',
      '- [ ] Fenced [owe:: PLANTED-FENCE] (source: chat 2026-11-06)',
      '~~~',
      '```',
      '',
      '## Wins',
      '- 2026-11-20 Shipped the PLANTED-WIN page [kind:: delivery] [effect:: PLANTED-EFFECT] [seen:: Riya Patel] [criterion:: Customer impact (IC)] (source: chat)',
      '- 2026-11-25 Wrote the docs [kind:: docs] [criterion:: mentoring] (source: chat)',
      '',
      '## Commitments',
      '- [ ] Send the review [owe:: [[Riya Patel]]] [due:: 2026-11-01] (source: chat 2026-10-20)',
      '  - moved to 2026-12-30 (source: chat 2026-10-25)',
      '- [x] Budget [wait:: [[Lee, Sam]]] [completion:: 2026-11-02] (source: chat 2026-10-21)',
      // A field and a due marker in the source belong to the source.
      '- [ ] Numbers [wait:: Kim Ng] (source: file notes.txt \u{1F4C5} 2026-11-03 "Re: [owe:: PLANTED-SUBJECT]")',
      '- [ ] Pair on it [owe:: Ann Bell, Bo Chen] [due:: 2026-11-02] (source: chat 2026-11-01)',
      '  - moved to 2026-12-31 (source: chat 2026-11-02)',
      '- [ ] Talk [owe:: the finance team about the PLANTED-OWE plan] (source: chat 2026-11-05)',
      // A comma inside a link is part of the name.
      // A commitment in progress is open.
      '- [/] Intro [owe:: [[Doe, Jane]]] (source: chat 2026-11-07)',
      '',
      '## Decisions',
      // A status in another case still counts; markup stays text; a link shows its target, not its alias.
      '- Drop the <b>old</b> invoices with [[Sam Lee|Sammy]] [status:: Superseded] (source: chat 2026-11-20)',
      '',
    ].join('\n'),
  );
  write(
    'projects/web-shop.md',
    [
      '---',
      // A YAML comment is no part of the value.
      'status: active # Q4 launch',
      '---',
      '# web-shop',
      '',
      '## Log',
      // A future date is no last dated line.
      '- 2099-01-01 Planned the launch (source: chat)',
      '',
      '## Tasks',
      // A task's text drops its fields and source and shows a link's target, not its alias.
      '- [ ] Fix the cart for [[Sam Lee|Sammy]] [due:: 2026-11-10] [kind:: PLANTED-TASKFIELD] (source: chat PLANTED-TASKSOURCE 2026-11-02)',
      // A task in progress counts as open.
      '- [/] Ship coupons \u{1F4C5} 2026-11-12 (source: chat)',
      '- [ ] Move the CI [due:: 2026-11-11] (source: chat 2026-11-03)',
      '  - moved to 2099-01-01 (source: chat 2026-11-04)',
      // A due date in the source is not the task's.
      '- [ ] Plan the launch (source: file plan.txt 2026-12-05 "[due:: 2026-01-01]")',
      '- [x] Old task [due:: 2026-10-01] [completion:: 2026-10-02] (source: chat 2026-09-30)',
      '',
      '## Decisions',
      '- 2026-12-02 Keep the PLANTED-DECISION checkout [status:: accepted] (source: chat)',
      // A status outside the core's values stays off the page.
      '- Use the card provider [status:: PLANTED-DSTATUS] (source: chat 2026-10-15)',
      '- Undated [status:: superseded] (source: chat)',
      // A decision is dated by its source, not by the date it names.
      '- 2099-03-01 is the cut-over date [status:: accepted] (source: chat 2026-11-20)',
      '',
    ].join('\n'),
  );
  // A meeting without lines still names its person; the review repeats a commitment line: a view, so it adds no interaction.
  write(
    'daily/2026-11-30.md',
    '# 2026-11-30\n\n## Meetings\n\n### 09:00 1:1 with Sam Lee\n### 10:00 Billing sync\n- Sammy asked, we may ship PLANTED-MEETING numbers [project:: billing] (source: mail)\n\n## Review\n\n- [ ] Send the review [owe:: Riya Patel] (source: chat 2026-10-20)\n',
  );
}

test('the dashboard embeds the counts and decisions of the vault and none of its other free text, aliases or mail addresses', () => {
  const { home, run, write } = scratch();
  fixture(write);
  const r = run('dashboard.mjs');
  assert.equal(r.status, 0, r.stderr);
  const out = join(home, 'config/dashboard.html');
  assert.equal(r.stdout.trim(), out);
  // One descriptor for the mode and the text, so both come from the same file.
  const fd = openSync(out);
  assert.equal(fstatSync(fd).mode & 0o777, 0o600);
  const html = readFileSync(fd, 'utf8');
  closeSync(fd);
  for (const text of PLANTED) assert.ok(!html.includes(text), `the page carries ${text}`);
  assert.ok(!html.includes('<b>old'), 'decision text can end the data script');

  const data = JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]);
  const plain = (name) => ({ name, org: null, relation: null });
  assert.deepEqual(data.people, [
    { name: 'Riya Patel', org: 'Globex', relation: 'stakeholder' },
    { name: 'Sam Lee', org: 'Acme', relation: 'manager' },
    plain('Dana Fox'),
    plain('Kim Ng'),
    plain('Lee Wu'),
    plain('Ann Bell'),
    plain('Bo Chen'),
    plain('Doe, Jane'),
  ]);
  assert.deepEqual(data.projects, [
    { name: 'billing', status: null, open: 0, overdue: 0, done: 0, last: '2026-11-25', note: 'projects/billing.md', notes: [] },
    { name: 'web-shop', status: 'active', open: 4, overdue: 2, done: 1, last: '2026-12-05', note: 'projects/web-shop.md', notes: [] },
  ]);
  // Newest first, one date in the notes' order reversed, undated last.
  assert.deepEqual(data.decisions, [
    { d: '2026-12-02', j: 1, t: 'Keep the PLANTED-DECISION checkout', s: 'accepted' },
    { d: '2026-11-20', j: 1, t: '2099-03-01 is the cut-over date', s: 'accepted' },
    { d: '2026-11-20', j: 0, t: 'Drop the <b>old</b> invoices with Sam Lee', s: 'superseded' },
    { d: '2026-10-15', j: 1, t: 'Use the card provider', s: null },
    { d: null, j: 1, t: 'Undated', s: 'superseded' },
  ]);
  assert.deepEqual(data.criteria, ['Customer impact (IC)', 'Mentoring', 'Technical scope']);
  assert.deepEqual(data.audience, [0, 2, 3, 4]);
  const key = (x) => `${x.d} ${x.s} ${x.p} ${x.j}`;
  assert.deepEqual(data.interactions.map(key).sort(), [
    '2026-10-20 owe 0 0',
    '2026-10-21 wait 1 0',
    '2026-11-01 owe 5 0',
    '2026-11-01 owe 6 0',
    '2026-11-03 wait 3 0',
    '2026-11-07 owe 7 0',
    '2026-11-15 log 0 -1',
    '2026-11-20 seen 0 0',
    '2026-11-30 meeting 1 -1',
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
    { p: 5, dir: 'owe', open: true, due: '2026-12-31' },
    { p: 6, dir: 'owe', open: true, due: '2026-12-31' },
    { p: 7, dir: 'owe', open: true, due: null },
  ]);
  const task = (text, state, due, overdue) => ({ j: 1, text, state, due, overdue, note: 'projects/web-shop.md' });
  assert.deepEqual(data.tasks, [
    task('Fix the cart for Sam Lee', 'open', '2026-11-10', true),
    task('Ship coupons', 'doing', '2026-11-12', true),
    task('Move the CI', 'open', '2099-01-01', false),
    task('Plan the launch', 'open', null, false),
    task('Old task', 'done', '2026-10-01', false),
  ]);
});

test('--json prints the data the page embeds and writes no file', () => {
  const { home, run, write } = scratch();
  fixture(write);
  const r = run('dashboard.mjs', ['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readdirSync(join(home, 'config')), ['config.json']);
  assert.equal(run('dashboard.mjs').status, 0);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  const data = JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]);
  assert.deepEqual(JSON.parse(r.stdout), data);
  // The Obsidian links name the vault by its folder name, never by its path.
  assert.equal(data.vault, 'brain');
  assert.ok(!html.includes(home));
});

test('the Obsidian links name a linked vault by its link', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  mkdirSync(join(home, 'storage/id123'), { recursive: true });
  symlinkSync(join(home, 'storage/id123'), join(home, 'Work'));
  const env = { PATH: process.env.PATH, HOME: home, SECOND_BRAIN_HOME: join(home, 'config') };
  const run = (script, args = []) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { env, encoding: 'utf8' });
  assert.equal(run('vault.mjs', ['init', '--vault', '~/Work']).status, 0);
  const r = run('dashboard.mjs', ['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).vault, 'Work');
});

test('each run appends its task counts to tasks.csv and the page shows the last counts of each week', () => {
  const { home, run, write } = scratch();
  fixture(write);
  const csv = join(home, 'config/tasks.csv');
  // Runs in one week up to its Sunday, two on that Sunday, rows in another form or with an impossible or future date, and a
  // last line without a line break.
  const rows = '2026-11-02,3,0\n2026-11-08,5,1\n2026-11-08,6,2\nPLANTED,1,1\n2026-02-30,8,8\n2026-11-03,9,9\n2099-01-05,7,7\n2026-11-09,2,4';
  writeFileSync(csv, rows);
  const r = run('dashboard.mjs', ['--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(readFileSync(csv, 'utf8'), rows);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const day = new Date(`${today}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  // --json shows today's row without writing it.
  assert.deepEqual(JSON.parse(r.stdout).trend, [
    { w: '2026-11-02', open: 6, done: 2 },
    { w: '2026-11-09', open: 2, done: 4 },
    { w: day.toISOString().slice(0, 10), open: 4, done: 1 },
  ]);
  assert.equal(run('dashboard.mjs').status, 0);
  assert.equal(readFileSync(csv, 'utf8'), `${rows}\n${today},4,1\n`);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  assert.deepEqual(JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]).trend, JSON.parse(r.stdout).trend);
});

test('the first run creates tasks.csv readable only by its owner', () => {
  const { home, run } = scratch();
  assert.equal(run('dashboard.mjs').status, 0);
  const csv = join(home, 'config/tasks.csv');
  // One descriptor for the mode and the text, so both come from the same file.
  const fd = openSync(csv);
  assert.equal(fstatSync(fd).mode & 0o777, 0o600);
  assert.match(readFileSync(fd, 'utf8'), /^\d{4}-\d{2}-\d{2},0,0\n$/);
  closeSync(fd);
});

test('a meeting names a person in another Unicode form of the same name', () => {
  const { home, run, write } = scratch();
  write('people/Jos\u00e9.md', '# Jos\u00e9\n');
  write('daily/2026-11-30.md', '# 2026-11-30\n\n## Meetings\n\n### 09:00 Lunch with Jose\u0301\n');
  const r = run('dashboard.mjs');
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  const data = JSON.parse(html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)[1]);
  assert.deepEqual(data.interactions, [{ p: 0, d: '2026-11-30', s: 'meeting', j: -1 }]);
});

test('the dashboard refuses a config folder inside the vault and writes nothing there', () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'second-brain-')));
  dirs.push(home);
  // A folder name that starts with two dots is still inside the vault.
  const env = { PATH: process.env.PATH, HOME: home, SECOND_BRAIN_HOME: join(home, 'brain/..cfg') };
  const run = (script, args = []) => spawnSync(process.execPath, [join(root, 'scripts', script), ...args], { env, encoding: 'utf8' });
  assert.equal(run('vault.mjs', ['init', '--vault', '~/brain']).status, 0);
  const r = run('dashboard.mjs');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /lies in the vault/);
  assert.deepEqual(readdirSync(join(home, 'brain/..cfg')), ['config.json']);
});

test('the page allows only its own inline scripts, by hash, and loads nothing', () => {
  const { home, run } = scratch();
  assert.equal(run('dashboard.mjs').status, 0);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  assert.match(csp, /^default-src 'none'; script-src /);
  const scripts = [...html.matchAll(/<script>(.*?)<\/script[^>]*>/gis)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  assert.equal(scripts.length, 2);
  assert.equal(csp.split('; ')[1], `script-src ${scripts.join(' ')}`);
  assert.doesNotMatch(html, /<script[^>]*\ssrc=|<link\b/);
  // One style element, allowed by its hash; it carries the brand fonts as data, so it loads no file.
  const styles = [...html.matchAll(/<style>(.*?)<\/style>/gis)].map((m) => m[1]);
  assert.equal(styles.length, 1);
  assert.equal(csp.split('; ')[2], `style-src 'sha256-${createHash('sha256').update(styles[0]).digest('base64')}'`);
  assert.equal(csp.split('; ')[3], 'font-src data:');
  assert.equal(styles[0].match(/url\("data:font\/woff2;base64,/g).length, 4);
  assert.doesNotMatch(styles[0], /url\((?!"data:font\/woff2;base64,)/);
});

test('in roles mode the page counts only the group labels and holds no person name', () => {
  const { home, run, write } = scratch();
  const file = join(home, 'config/config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), people: 'roles' }));
  // Notes from before the switch still name people.
  write('people/Sam Lee.md', '---\norg: Acme\nrelation: manager\n---\n\n## Log\n- 2026-12-01 Review [project:: billing] (source: chat)\n');
  write('people/customer side.md', '## Log\n- 2026-12-02 Asked for a discount [project:: billing] (source: chat)\n');
  write('goals.md', '# Goals\n\n## Audience\n- Riya Patel\n- management: cares about costs\n');
  write(
    'projects/billing.md',
    '# billing\n\n## Commitments\n- [ ] Send the review [owe:: [[Riya Patel]]] [due:: 2026-12-01] (source: chat 2026-11-20)\n- [ ] Price list [owe:: customer side] (source: chat 2026-11-21)\n- [ ] Budget [wait:: Management] (source: chat 2026-11-22)\n\n## Wins\n- 2026-12-03 Shipped [kind:: delivery] [seen:: Riya Patel, team] (source: chat)\n',
  );
  write('daily/2026-12-04.md', '# 2026-12-04\n\n## Meetings\n\n### 09:00 1:1 with Sam Lee\n- Team agreed with Sam Lee [project:: billing] (source: chat)\n');
  const r = run('dashboard.mjs', ['--json']);
  assert.equal(r.status, 0, r.stderr);
  for (const planted of ['Sam', 'Lee', 'Riya', 'Patel', 'Acme']) assert.ok(!r.stdout.includes(planted), planted);
  const data = JSON.parse(r.stdout);
  assert.equal(data.roles, true);
  assert.deepEqual(data.people, ['team', 'management', 'customer side', 'other org'].map((name) => ({ name, org: null, relation: null })));
  assert.deepEqual(data.audience, [1]);
  assert.deepEqual(data.commitments, [
    { p: 2, dir: 'owe', open: true, due: null },
    { p: 1, dir: 'wait', open: true, due: null },
  ]);
  assert.deepEqual(data.interactions, [
    { p: 2, d: '2026-12-02', s: 'log', j: 0 },
    { p: 2, d: '2026-11-21', s: 'owe', j: 0 },
    { p: 1, d: '2026-11-22', s: 'wait', j: 0 },
    { p: 0, d: '2026-12-03', s: 'seen', j: 0 },
    { p: 0, d: '2026-12-04', s: 'meeting', j: 0 },
  ]);
  assert.equal(run('dashboard.mjs').status, 0);
  const html = readFileSync(join(home, 'config/dashboard.html'), 'utf8');
  for (const planted of ['Sam Lee', 'Riya', 'Patel', 'Acme']) assert.ok(!html.includes(planted), planted);
});

test('with the dashboard off, neither run writes or prints the data', () => {
  const { home, run, write } = scratch();
  fixture(write);
  const file = join(home, 'config/config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), dashboard: 'off' }));
  for (const args of [[], ['--json']]) {
    const r = run('dashboard.mjs', args);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, `dashboard off in ${file}: nothing written\n`);
  }
  assert.deepEqual(readdirSync(join(home, 'config')), ['config.json']);
});

test('a folder project counts with its notes and lists them under it; a person in a group folder counts', () => {
  const { home, run, write } = scratch();
  write('projects/flat.md', '# flat\n\n## Tasks\n- [ ] Flat task\n');
  // Beside a flat note of the same name, a folder is no project; a merged flat note gives way to the folder project.
  write('projects/flat/flat.md', '# flat\n\n## Tasks\n- [ ] Second flat task\n');
  write('projects/big.md', '---\nmerged_into: "[[projects/big/big]]"\n---\n# big\n\n## Tasks\n- [ ] Merged task\n');
  write('projects/big/big.md', '---\nstatus: active\n---\n# big\n\n## Tasks\n- [ ] Big task\n');
  write('projects/big/designs/cart.md', '# cart\n\n## Tasks\n- [x] Cart task\n\n## Decisions\n- 2026-11-02 Cart stays (source: chat)\n');
  write('projects/big/kickoff.md', '# kickoff\n\n## Tasks\n- [ ] Kickoff task [due:: 2020-01-01]\n');
  // A note named with a mail address stays off the page; a folder without its project note is no project.
  write('projects/big/sam@example.com.md', '# mail\n');
  write('projects/loose/notes.md', '# notes\n\n## Tasks\n- [ ] Loose task\n');
  write('people/team/Kim Ng.md', '# Kim Ng\n\n## Log\n- 2026-11-03 Paired [project:: big] (source: chat)\n');
  const r = run('dashboard.mjs', ['--json']);
  assert.equal(r.status, 0, r.stderr);
  const data = JSON.parse(r.stdout);
  assert.deepEqual(data.projects, [
    { name: 'big', status: 'active', open: 2, overdue: 1, done: 1, last: '2026-11-02', note: 'projects/big/big.md', notes: ['designs/cart', 'kickoff'] },
    { name: 'flat', status: null, open: 1, overdue: 0, done: 0, last: null, note: 'projects/flat.md', notes: [] },
  ]);
  assert.deepEqual(data.tasks.map((t) => [t.j, t.text, t.note]), [
    [0, 'Big task', 'projects/big/big.md'],
    [1, 'Flat task', 'projects/flat.md'],
    [0, 'Cart task', 'projects/big/designs/cart.md'],
    [0, 'Kickoff task', 'projects/big/kickoff.md'],
  ]);
  assert.deepEqual(data.decisions, [{ d: '2026-11-02', j: 0, t: 'Cart stays', s: null }]);
  assert.deepEqual(data.people.map((p) => p.name), ['Kim Ng']);
  assert.deepEqual(data.interactions, [{ p: 0, d: '2026-11-03', s: 'log', j: 0 }]);
  assert.doesNotMatch(r.stdout, /sam@example\.com|Loose|Second|Merged/);
  // In roles mode a note's name could be a person's, so no note is listed.
  const file = join(home, 'config/config.json');
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), people: 'roles' }));
  const roles = run('dashboard.mjs', ['--json']);
  assert.equal(roles.status, 0, roles.stderr);
  assert.deepEqual(JSON.parse(roles.stdout).projects.map((x) => x.notes), [[], []]);
  // A task names its project note in place of its own note.
  assert.deepEqual(JSON.parse(roles.stdout).tasks.map((t) => t.note), ['projects/big/big.md', 'projects/flat.md', 'projects/big/big.md', 'projects/big/big.md']);
  assert.doesNotMatch(roles.stdout, /cart|kickoff/);
});

test('a folder in projects/ that cannot be read stops the run, and no counts are recorded', () => {
  const { home, run, write } = scratch();
  write('projects/big/big.md', '# big\n\n## Tasks\n- [ ] Big task\n');
  write('projects/big/private/plan.md', '# plan\n\n## Tasks\n- [ ] Plan task\n');
  const locked = join(home, 'brain/projects/big/private');
  chmodSync(locked, 0o000);
  const r = run('dashboard.mjs');
  chmodSync(locked, 0o700);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /cannot read projects\/big\/private \(EACCES\)/);
  assert.equal(existsSync(join(home, 'config/tasks.csv')), false);
});
