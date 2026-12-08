// Lint of the template packs: each pack in templates/ keeps the pack format and uses only the places, fields, values
// and headings that templates/core.md defines.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../templates/', import.meta.url));
const sectionsOf = (text) => Object.fromEntries(text.split(/^## /m).slice(1).map((s) => [s.slice(0, s.indexOf('\n')), s]));
const codeIn = (s) => [...s.matchAll(/`([^`\n]+)`/g)].map((m) => m[1]);

function parseCore(text) {
  const s = sectionsOf(text);
  const places = [...s.Places.matchAll(/^- `([^`]+)`/gm)].map((m) => m[1]);
  const fields = {};
  for (const [, name, values] of s['Fields and values'].matchAll(/^\| `(\w+)` \| [^|]+ \| ([^|]+) \|$/gm)) {
    // A cell of code values lists the allowed values; any other cell allows any value.
    const list = /^(`[^`]+`(, )?)+$/.test(values.trim()) ? codeIn(values) : null;
    fields[name] = fields[name] === undefined ? list : list && fields[name] && [...fields[name], ...list];
  }
  return { sections: Object.keys(s), places, fields, headings: codeIn(s.Headings).filter((c) => c.startsWith('## ')) };
}

const core = parseCore(readFileSync(`${dir}core.md`, 'utf8'));
const order = ['When', 'Ingest', 'Review', 'Ask', 'Never'];

function checkPack(text, file) {
  const errors = [];
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = Object.fromEntries((fm?.[1] ?? '').split('\n').map((l) => l.match(/^(\w+): *(.*)$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  if (Object.keys(meta).join() !== 'id,title,summary,setup') errors.push(`front matter keys: ${Object.keys(meta).join()}`);
  if (meta.id !== file.replace(/\.md$/, '')) errors.push(`id ${meta.id} is not the file name`);
  if (!meta.title || !meta.summary) errors.push('empty title or summary');
  if (!['on', 'off'].includes(meta.setup)) errors.push(`setup ${meta.setup}`);
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words > 500) errors.push(`${words} words`);

  const fences = [...text.matchAll(/^```.*\n([\s\S]*?)^```$/gm)].map((m) => m[1]);
  const prose = text.replace(/^```.*\n[\s\S]*?^```$/gm, '');
  const headings = [...prose.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  if (headings.join() !== order.join() && headings.join() !== [...order, 'Setup'].join()) errors.push(`sections: ${headings.join()}`);

  const pieces = [...codeIn(prose), ...fences.flatMap((f) => f.split('\n'))];
  const frontMatterKeys = fences.flatMap((f) => [...(f.match(/^---\n([\s\S]*?)\n---$/m)?.[1] ?? '').matchAll(/^(\w+):/gm)].map((m) => m[1]));
  for (const key of frontMatterKeys) if (!(key in core.fields)) errors.push(`field ${key}`);
  for (const piece of pieces) {
    for (const [, key, value] of piece.matchAll(/\[(\w+)::\s*((?:\[\[[^\]]*\]\]|[^[\]])*)\]/g)) {
      if (!(key in core.fields)) errors.push(`field ${key}`);
      else if (value.includes('<') || key === 'criterion') continue;
      else if (core.fields[key]?.join() === 'YYYY-MM-DD' ? !/^\d{4}-\d{2}-\d{2}$/.test(value) : core.fields[key] && !core.fields[key].includes(value.trim())) errors.push(`value ${key}:: ${value}`);
    }
    const heading = piece.match(/^## .+$/)?.[0];
    if (heading && !core.headings.includes(heading)) errors.push(`heading ${heading}`);
    const folder = piece.match(/^([a-z][\w-]*\/)/)?.[1];
    if (folder && !core.places.includes(folder)) errors.push(`folder ${folder}`);
    if (/^[a-z][\w-]*\.md$/.test(piece) && !core.places.includes(piece)) errors.push(`file ${piece}`);
  }
  return errors;
}

test('the core defines its sections, places and field values', () => {
  for (const s of ['Places', 'Note shapes', 'Fields and values', 'Headings', 'Filing contract', 'Never', 'Daily run', 'Ask']) assert.ok(core.sections.includes(s), s);
  assert.deepEqual(core.places, ['inbox/', 'archive/', 'projects/', 'people/', 'daily/', 'research/', 'poc/', 'goals.md', 'rules.md']);
  assert.deepEqual(core.fields, {
    date: ['YYYY-MM-DD'], people: null, project: null, source: null, status: ['active', 'paused', 'done', 'accepted', 'superseded'],
    aliases: null, org: null, role: null, relation: ['manager', 'report', 'peer', 'stakeholder', 'external'], repos: null, keywords: null,
    owe: null, wait: null, due: ['YYYY-MM-DD'], completion: ['YYYY-MM-DD'], kind: ['delivery', 'collaboration', 'docs', 'company', 'learned'],
    effect: null, seen: null, criterion: null,
  });
  assert.deepEqual(core.headings, ['## Working with', '## Log', '## Log', '## Tasks', '## Decisions', '## Wins', '## Commitments', '## Meetings', '## Wins',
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
  assert.deepEqual(checkPack(good.replace('## Never\n\nChange a win.\n', '## Never\n\nChange a win.\n\n## Setup\n\nWhich wins count?\n'), 'wins.md'), []);
  const cases = [
    [good, 'other.md', ['id wins is not the file name']],
    [good.replace('setup: on', 'setup: yes'), 'wins.md', ['setup yes']],
    [good.replace('setup: on\n', 'setup: on\nneeds: crm\n'), 'wins.md', ['front matter keys: id,title,summary,setup,needs']],
    [good.replace('## Ask', '## Asks'), 'wins.md', ['sections: When,Ingest,Review,Asks,Never']],
    [good.replace('## Review\n', '## Extra\n\nMore.\n\n## Review\n'), 'wins.md', ['sections: When,Ingest,Extra,Review,Ask,Never']],
    [good + ' word'.repeat(500), 'wins.md', [`${good.split(/\s+/).filter(Boolean).length + 500} words`]],
    [good.replace('[kind:: delivery]', '[mood:: happy]'), 'wins.md', ['field mood']],
    [good.replace('[kind:: delivery]', '[kind:: luck]'), 'wins.md', ['value kind:: luck']],
    [good.replace('[due:: 2026-12-10]', '[due:: Friday]'), 'wins.md', ['value due:: Friday']],
    [good.replace('date: 2026-12-10', 'mood: good'), 'wins.md', ['field mood']],
    [good.replace('`## Wins`', '`## Highlights`'), 'wins.md', ['heading ## Highlights']],
    [good.replace('`projects/<name>.md`', '`notes/<name>.md`'), 'wins.md', ['folder notes/']],
    [good.replace('`goals.md`', '`wins.md`'), 'wins.md', ['file wins.md']],
  ];
  for (const [text, file, errors] of cases) assert.deepEqual(checkPack(text, file), errors, errors[0]);
});
