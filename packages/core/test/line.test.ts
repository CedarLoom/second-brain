import { globSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { parseLine, serializeLine } from '../src/index.ts';

const golden = fileURLToPath(new URL('../../../test/golden/', import.meta.url));

// The list lines of the line records table in docs/architecture/data-model.md.
test.each([
  [
    '- [ ] Send billing draft [due:: 2026-12-09] [ref:: JIRA-12] (source: mail 2026-12-05 "Billing draft") ^t8f2k1',
    {
      indent: '', marker: '-', checkbox: ' ', text: 'Send billing draft [due:: 2026-12-09] [ref:: JIRA-12]',
      source: 'mail 2026-12-05 "Billing draft"', id: 't8f2k1', eol: '',
      fields: { due: ['2026-12-09'], ref: ['JIRA-12'] }, author: 'agent',
    },
  ],
  [
    '- [ ] Pricing review [owe:: [[Riya Patel]]] [due:: 2026-12-11] (source: chat 2026-12-08) ^c3n9q0',
    {
      indent: '', marker: '-', checkbox: ' ', text: 'Pricing review [owe:: [[Riya Patel]]] [due:: 2026-12-11]',
      source: 'chat 2026-12-08', id: 'c3n9q0', eol: '',
      fields: { owe: ['[[Riya Patel]]'], due: ['2026-12-11'] }, author: 'agent',
    },
  ],
  [
    '- 2026-12-10 Keep old checkout until March [status:: accepted] **[supersedes:: ^d1a2b3]** (source: chat) ^d7xk2p',
    {
      indent: '', marker: '-', text: '2026-12-10 Keep old checkout until March [status:: accepted] **[supersedes:: ^d1a2b3]**',
      source: 'chat', id: 'd7xk2p', eol: '',
      fields: { status: ['accepted'], supersedes: ['^d1a2b3'] }, author: 'agent',
    },
  ],
  [
    '- 2026-12-09 Moves to platform team in January [project:: platform] (source: chat) ^l0p9zz',
    {
      indent: '', marker: '-', text: '2026-12-09 Moves to platform team in January [project:: platform]',
      source: 'chat', id: 'l0p9zz', eol: '', fields: { project: ['platform'] }, author: 'agent',
    },
  ],
  [
    '- 2026-12-09 Shipped new billing page [type:: win] [kind:: delivery] [effect:: support tickets down a third] ' +
      '[part:: built the page and the migration] [seen:: Riya Patel] [criterion:: Customer impact] [goal:: ^g-cust] ' +
      '(source: chat) ^a5m1rt',
    {
      indent: '', marker: '-',
      text: '2026-12-09 Shipped new billing page [type:: win] [kind:: delivery] [effect:: support tickets down a third] ' +
        '[part:: built the page and the migration] [seen:: Riya Patel] [criterion:: Customer impact] [goal:: ^g-cust]',
      source: 'chat', id: 'a5m1rt', eol: '',
      fields: {
        type: ['win'], kind: ['delivery'], effect: ['support tickets down a third'], part: ['built the page and the migration'],
        seen: ['Riya Patel'], criterion: ['Customer impact'], goal: ['^g-cust'],
      },
      author: 'agent',
    },
  ],
  [
    '- 2026-11-20 Thanked for incident write-up [type:: praise] [kind:: docs] [said:: clearest postmortem this year] ' +
      '[seen:: Sam Lee] (source: notes) ^a2w7nc',
    {
      indent: '', marker: '-',
      text: '2026-11-20 Thanked for incident write-up [type:: praise] [kind:: docs] [said:: clearest postmortem this year] ' +
        '[seen:: Sam Lee]',
      source: 'notes', id: 'a2w7nc', eol: '',
      fields: { type: ['praise'], kind: ['docs'], said: ['clearest postmortem this year'], seen: ['Sam Lee'] },
      author: 'agent',
    },
  ],
  [
    '- 2026-09-10 Asked to lead billing project [type:: ask] [kind:: company] [asked:: lead billing next quarter] ' +
      '[answer:: yes from Q1] (source: notes) ^a9d4hs',
    {
      indent: '', marker: '-',
      text: '2026-09-10 Asked to lead billing project [type:: ask] [kind:: company] [asked:: lead billing next quarter] ' +
        '[answer:: yes from Q1]',
      source: 'notes', id: 'a9d4hs', eol: '',
      fields: { type: ['ask'], kind: ['company'], asked: ['lead billing next quarter'], answer: ['yes from Q1'] },
      author: 'agent',
    },
  ],
  [
    '- [claim:: Paylane fees drop above 10k tx/month] [status:: supported] [confidence:: medium] [src:: s2] ' +
      '(source: dig 2026-12-10) ^k4r8vj',
    {
      indent: '', marker: '-',
      text: '[claim:: Paylane fees drop above 10k tx/month] [status:: supported] [confidence:: medium] [src:: s2]',
      source: 'dig 2026-12-10', id: 'k4r8vj', eol: '',
      fields: {
        claim: ['Paylane fees drop above 10k tx/month'], status: ['supported'], confidence: ['medium'], src: ['s2'],
      },
      author: 'agent',
    },
  ],
])('line records: %s', (line, record) => {
  expect(parseLine(line)).toEqual(record);
});

// Every line of a golden note that starts like a list item, found without the parser, so a line it rejects fails.
const goldenLines = globSync('**/*.md', { cwd: golden }).flatMap((path) =>
  (readFileSync(golden + path, 'utf8').match(/[^\n]*\n|[^\n]+$/g) ?? []).filter((line) =>
    /^[ \t]*([-*+]|\d+[.)]) /.test(line),
  ),
);

test('line round trip', () => {
  expect(goldenLines.length).toBeGreaterThan(0);
  expect(goldenLines.map((line) => serializeLine(parseLine(line)!))).toEqual(goldenLines);
});

test('line round trip of irregular lines', () => {
  const lines = [
    '  1. [x] Done  (source: a (b)) ^id-1\r\n',
    '* Read the (source: book) chapter (source: chat)',
    '+ [ ]no blank after the box [due:: 2026-12-01',
    '- ',
    '- text ^not an id',
  ];
  expect(lines.map((line) => serializeLine(parseLine(line)!))).toEqual(lines);
  expect(parseLine(lines[0])).toEqual({
    indent: '  ', marker: '1.', checkbox: 'x', text: 'Done ', source: 'a (b)', id: 'id-1', eol: '\r\n', fields: {},
    author: 'agent',
  });
  expect(parseLine(lines[1])).toMatchObject({ text: 'Read the (source: book) chapter', source: 'chat' });
  expect(parseLine(lines[2])).toMatchObject({ text: '[ ]no blank after the box [due:: 2026-12-01', fields: {} });
});

test('legacy due marker', () => {
  expect(parseLine('- [ ] Renew the domain \u{1F4C5} 2026-12-20 (source: chat)\n')).toEqual({
    indent: '', marker: '-', checkbox: ' ', text: 'Renew the domain \u{1F4C5} 2026-12-20', source: 'chat', eol: '\n',
    fields: { due: ['2026-12-20'] }, author: 'agent',
  });
});

test('user line', () => {
  expect(parseLine('- [ ] Budget review with finance next week [due:: 2026-12-18]\n')).toEqual({
    indent: '', marker: '-', checkbox: ' ', text: 'Budget review with finance next week [due:: 2026-12-18]', eol: '\n',
    fields: { due: ['2026-12-18'] }, author: 'user',
  });
});

test.each(['## Tasks\n', '---\n', '- - -\n', '* * *', '-no blank\n', 'Plain text\n', '**bold**\n'])(
  'not a list line: %j',
  (line) => {
    expect(parseLine(line)).toBeUndefined();
  },
);
