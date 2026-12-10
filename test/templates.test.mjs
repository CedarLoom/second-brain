// Lint of the template packs: each pack in templates/ keeps the pack format and uses only the places, fields, values
// and headings that templates/core.md defines.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'vitest';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../templates/', import.meta.url));
const sectionsOf = (text) => Object.fromEntries(text.split(/^## /m).slice(1).map((s) => [s.slice(0, s.indexOf('\n')), s]));
const codeIn = (s) => [...s.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

function parseCore(text) {
  const s = sectionsOf(text);
  const places = [...s.Places.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
  const fields = { 'front matter': {}, inline: {} };
  for (const [, name, where, values] of s['Fields and values'].matchAll(/^\| `(\w+)` \| (front matter|inline)[^|]* \| ([^|]+) \|$/gm)) {
    // A cell of code values lists the allowed values; any other cell allows any value.
    const list = /^(`[^`]+`(, )?)+$/.test(values.trim()) ? codeIn(values) : null;
    const place = fields[where];
    place[name] = place[name] === undefined ? list : list && place[name] && [...place[name], ...list];
  }
  return { sections: Object.keys(s), places, fields, headings: codeIn(s.Headings).filter((c) => c.startsWith('## ')) };
}

const core = parseCore(readFileSync(`${dir}core.md`, 'utf8'));
const order = ['When', 'Ingest', 'Review', 'Ask', 'Never'];

function checkPack(text, file) {
  const errors = [];
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  const lines = (fm?.[1] ?? '').split('\n').map((l) => l.match(/^([\w-]+):(.*)$/) ?? [l, l, '']);
  const meta = Object.fromEntries(lines.map(([, key, value]) => [key, value.trim()]));
  if (lines.map(([, key]) => key).sort().join() !== 'id,setup,summary,title') errors.push(`front matter keys: ${lines.map(([, key]) => key).join()}`);
  if (meta.id !== file.replace(/\.md$/, '')) errors.push(`id ${meta.id} is not the file name`);
  if (!meta.title || !meta.summary) errors.push('empty title or summary');
  if (!['on', 'off'].includes(meta.setup)) errors.push(`setup ${meta.setup}`);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > 500) errors.push(`${words} words`);

  // A fence opens with three or more backticks or tildes and closes with the same run.
  const fence = /^(`{3,}|~{3,}).*\n([\s\S]*?)^\1$/gm;
  const fences = [...text.matchAll(fence)].map((m) => m[2]);
  const prose = text.replace(fence, '');
  const headings = [...prose.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  if (headings.join() !== order.join() && headings.join() !== [...order, 'Setup'].join()) errors.push(`sections: ${headings.join()}`);

  const spans = codeIn(prose);
  const pieces = [...spans, ...fences.flatMap((f) => f.split('\n'))];
  const check = (fields, key, value, shown) => {
    if (!(key in fields)) return errors.push(`field ${shown}`);
    if (value.includes('<') || key === 'criterion' || !fields[key]) return;
    const ok = fields[key].join() === 'YYYY-MM-DD' ? /^\d{4}-\d{2}-\d{2}$/.test(value) : fields[key].includes(value);
    if (!ok) errors.push(`value ${shown} ${value}`);
  };
  for (const f of fences) {
    for (const [, key, value] of (f.match(/^---\n([\s\S]*?)\n---$/m)?.[1] ?? '').matchAll(/^([\w-]+):(.*)$/gm)) check(core.fields['front matter'], key, value.trim(), `${key}:`);
  }
  for (const [, key, value] of spans.map((s) => s.match(/^([\w-]+): (.*)$/)).filter(Boolean)) check(core.fields['front matter'], key, value.trim(), `${key}:`);
  // Inline fields are checked anywhere in the pack, also outside code.
  for (const [, key, value] of text.matchAll(/\[([\w-]+)::\s*((?:\[\[[^\]]*\]\]|[^[\]])*)\]/g)) check(core.fields.inline, key, value.trim(), `${key}::`);
  for (const [, key] of text.matchAll(/\[([\w-]+)::/g)) if (!(key in core.fields.inline)) errors.push(`field ${key}::`);
  for (const piece of pieces) {
    const heading = piece.match(/^## .+$/)?.[0];
    if (heading && !core.headings.includes(heading)) errors.push(`heading ${heading}`);
    // A path token starts after whitespace or punctuation, not inside a word, a URL or a longer path.
    for (const [path] of piece.matchAll(/(?<![\w./-])[a-z][\w-]*(\/|\.md\b)/gi)) {
      if (!core.places.includes(path)) errors.push(`${path.endsWith('/') ? 'folder' : 'file'} ${path}`);
    }
  }
  return [...new Set(errors)];
}

test('the core defines its sections, places and field values', () => {
  for (const s of ['Places', 'Note shapes', 'Fields and values', 'Headings', 'Filing contract', 'Never', 'Daily run', 'Ask']) assert.ok(core.sections.includes(s), s);
  assert.deepEqual(core.places, ['inbox/', 'archive/', 'projects/', 'people/', 'daily/', 'research/', 'poc/', 'goals.md', 'rules.md']);
  assert.deepEqual(core.fields, {
    'front matter': {
      date: ['YYYY-MM-DD'], people: null, project: null, source: null, status: ['active', 'paused', 'done'],
      aliases: null, org: null, role: null, relation: ['manager', 'report', 'peer', 'stakeholder', 'external'], repos: null, keywords: null,
      refs: null, merged_into: null,
    },
    inline: {
      status: ['accepted', 'superseded'], owe: null, wait: null, due: ['YYYY-MM-DD'], completion: ['YYYY-MM-DD'], ref: null,
      kind: ['delivery', 'collaboration', 'docs', 'company', 'learned'], effect: null, seen: null, criterion: null, project: null,
    },
  });
  assert.deepEqual(core.headings, ['## Working with', '## Log', '## Log', '## Tasks', '## Decisions', '## Wins', '## Commitments', '## Log', '## Meetings', '## Wins',
    '## Commitments', '## Weekly status', '## Review', '## Goals', '## Audience', '## Review criteria', '## Employer rules', '## Your rules']);
});

test('every pack in templates/ keeps the format and uses only what the core defines', () => {
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'core.md')) {
    assert.deepEqual(checkPack(readFileSync(`${dir}${file}`, 'utf8'), file), [], file);
  }
});

const good = `---
id: wins
title: Wins
summary: Keeps the user's wins.
setup: on
---

## When

A task is done.

## Ingest

Add a line under \`## Wins\` in \`projects/<name>.md\`: \`- Shipped [kind:: delivery] [completion:: 2026-12-10] [criterion:: Ships often] (source: chat)\`.

\`\`\`md
---
date: 2026-12-10
---
- [ ] Send it [owe:: [[anna]]] [due:: 2026-12-10]
\`\`\`

## Review

First run of the week: list the wins in \`daily/<date>.md\`.

## Ask

Read \`goals.md\`.

## Never

Change a win.
`;

test('the pack check passes a good pack and names each break', () => {
  assert.deepEqual(checkPack(good, 'wins.md'), []);
  assert.deepEqual(checkPack(good.replace('title: Wins\n', '').replace('setup: on\n', 'setup: on\ntitle: Wins\n'), 'wins.md'), []);
  assert.deepEqual(checkPack(good.replace('## Never\n\nChange a win.\n', '## Never\n\nChange a win.\n\n## Setup\n\nWhich wins count?\n'), 'wins.md'), []);
  assert.deepEqual(checkPack(good.replace('`goals.md`', '`- See projects/<name>.md` and `status: active`'), 'wins.md'), []);
  assert.deepEqual(checkPack(good.replace('```md', '~~~md').replace('\n```\n', '\n~~~\n').replace('date: 2026-12-10', '## Log'), 'wins.md'), []);
  const cases = [
    [good, 'other.md', ['id wins is not the file name']],
    [good.replace('setup: on', 'setup: yes'), 'wins.md', ['setup yes']],
    [good.replace('setup: on\n', 'setup: on\nneeds: crm\n'), 'wins.md', ['front matter keys: id,title,summary,setup,needs']],
    [good.replace('setup: on\n', 'setup: on\nnot a key\n'), 'wins.md', ['front matter keys: id,title,summary,setup,not a key']],
    [good.replace('setup: on\n', 'setup: off\nsetup: on\n'), 'wins.md', ['front matter keys: id,title,summary,setup,setup']],
    [good.replace('title: Wins', 'title: '), 'wins.md', ['empty title or summary']],
    [good.replace('[kind:: delivery]', '[due-date:: 2026-12-10]'), 'wins.md', ['field due-date::']],
    [good.replace('date: 2026-12-10', 'created-at: 2026-12-10'), 'wins.md', ['field created-at:']],
    [good.replace('## Ask', '## Asks'), 'wins.md', ['sections: When,Ingest,Review,Asks,Never']],
    [good.replace('## Review\n', '## Extra\n\nMore.\n\n## Review\n'), 'wins.md', ['sections: When,Ingest,Extra,Review,Ask,Never']],
    [good + ' word'.repeat(500), 'wins.md', ['576 words']],
    [good.replace('[kind:: delivery]', '[mood:: happy]'), 'wins.md', ['field mood::']],
    [good.replace('Change a win.', 'Change a [mood:: see [doc](x)] win.'), 'wins.md', ['field mood::']],
    [good.replace('[kind:: delivery]', '[kind:: luck]'), 'wins.md', ['value kind:: luck']],
    [good.replace('[kind:: delivery]', '[status:: active]'), 'wins.md', ['value status:: active']],
    [good.replace('[kind:: delivery]', '[org:: Acme]'), 'wins.md', ['field org::']],
    [good.replace('[due:: 2026-12-10]', '[due:: Friday]'), 'wins.md', ['value due:: Friday']],
    [good.replace('date: 2026-12-10', 'mood: good'), 'wins.md', ['field mood:']],
    [good.replace('date: 2026-12-10', 'date: tomorrow'), 'wins.md', ['value date: tomorrow']],
    [good.replace('date: 2026-12-10', 'status: blocked'), 'wins.md', ['value status: blocked']],
    [good.replace('date: 2026-12-10', 'due: 2026-12-10'), 'wins.md', ['field due:']],
    [good.replace('`## Wins`', '`## Highlights`'), 'wins.md', ['heading ## Highlights']],
    [good.replace('`projects/<name>.md`', '`notes/<name>.md`'), 'wins.md', ['folder notes/']],
    [good.replace('`projects/<name>.md`', '`Notes/<name>.md`'), 'wins.md', ['folder Notes/']],
    [good.replace('`goals.md`', '`wins.md`'), 'wins.md', ['file wins.md']],
    [good.replace('`goals.md`', '`- See notes/<name>.md`'), 'wins.md', ['folder notes/']],
    [good.replace('`goals.md`', '`See wins.md`'), 'wins.md', ['file wins.md']],
    [good.replace('`goals.md`', '`status: blocked`'), 'wins.md', ['value status: blocked']],
    [good.replace('`goals.md`', '`mood: good`'), 'wins.md', ['field mood:']],
    [good.replace('```md', '~~~md').replace('\n```\n', '\n~~~\n').replace('date: 2026-12-10', 'date: tomorrow'), 'wins.md', ['value date: tomorrow']],
    [good.replace('```md', '````md').replace('\n```\n', '\n````\n').replace('date: 2026-12-10', 'date: tomorrow'), 'wins.md', ['value date: tomorrow']],
  ];
  for (const [text, file, errors] of cases) assert.deepEqual(checkPack(text, file), errors, errors[0]);
});

test('the crm pack stays off until the user agrees', () => {
  assert.match(readFileSync(`${dir}crm.md`, 'utf8'), /^---\nid: crm\ntitle: People notes\nsummary: .+\nsetup: off\n---\n/);
});
