#!/usr/bin/env node
// The user's rules in rules.md, applied to the vault. Each rule sits under its own heading; a line `Skip: <text>`
// in a rule names text that marks a file the rule forbids (case-insensitive, in the file's name or content).
//   node scripts/rules.mjs screen                  move inbox files a rule forbids to inbox/skipped/, log each, print the log lines
//   node scripts/rules.mjs skip <file> <heading>   the same for one inbox file, under the rule with that heading
//   node scripts/rules.mjs audit                   print the notes that may break a rule, with the rule's heading
import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuredVault, localDate, moveInto } from './vault.mjs';

export function readRules(vault) {
  const rules = [];
  let heading = null;
  for (const line of readFileSync(join(vault, 'rules.md'), 'utf8').split(/\r?\n/)) {
    const h = line.match(/^#{1,6}\s+(.*\S)/);
    if (h) rules.push({ heading: (heading = h[1]), terms: [] });
    const skip = line.match(/^Skip:\s*(.*\S)/i);
    if (skip && heading) rules.at(-1).terms.push(skip[1].toLowerCase());
  }
  return rules;
}

// shortcut: reads files as UTF-8, so only plain-text content matches; in .msg (UTF-16), .docx, .pdf and other binary formats only the
// file name does, and the ingest agent judges the content by the rules it has in context. Decode per format if that matters.
const ruleFor = (rules, file, content = readFileSync(file, 'utf8')) => {
  const text = `${basename(file)}\n${content}`.toLowerCase();
  return rules.find((r) => r.terms.some((t) => text.includes(t)));
};

// The conflicts block of a daily review, up to the next heading or the end. Its lines name each rule, so it would flag itself.
const CONFLICTS = /^### Possible rule conflicts[ \t]*\r?\n[\s\S]*?(?=\n#{1,6} |(?![\s\S]))/gm;

// Moves the file out of the inbox's way without overwriting anything, and logs the date, its stored name and the rule, never its content.
export function skip(vault, file, heading) {
  const inbox = realpathSync(join(vault, 'inbox'));
  const src = resolve(file);
  if (!existsSync(src) || !lstatSync(src).isFile() || realpathSync(dirname(src)) !== inbox) throw new Error(`not a file in ${inbox}: ${file}`);
  if (!readRules(vault).some((r) => r.heading === heading)) throw new Error(`no rule with the heading "${heading}" in ${join(vault, 'rules.md')}`);
  const dest = moveInto(src, join(inbox, 'skipped'));
  const line = `${localDate()}\t${basename(dest).replace(/[\t\r\n]/g, ' ')}\t${heading}`;
  appendFileSync(join(vault, 'skipped.log'), line + '\n');
  return line;
}

// The top level of the inbox: ingest reads no subfolders. An unreadable file is reported and the screen goes on.
export function screen(vault) {
  const rules = readRules(vault);
  const inbox = join(vault, 'inbox');
  return readdirSync(inbox, { withFileTypes: true })
    .filter((e) => e.isFile())
    .flatMap((e) => {
      try {
        const rule = ruleFor(rules, join(inbox, e.name));
        return rule ? [skip(vault, join(inbox, e.name), rule.heading)] : [];
      } catch (err) {
        console.error(`second-brain: ${e.name} not screened: ${err.message}`);
        process.exitCode = 1;
        return [];
      }
    });
}

// Markdown notes outside the inbox, which screen covers; nothing is moved or changed. An unreadable entry is reported and the audit goes on.
// The conflicts block of a daily review is left out: it names each rule, so the next audit would flag it.
export function audit(vault) {
  const rules = readRules(vault);
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      console.error(`second-brain: ${relative(vault, dir)} not audited: ${err.message}`);
      return;
    }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory() && p !== join(vault, 'inbox')) walk(p);
      else if (e.isFile() && e.name.endsWith('.md') && !(dir === vault && (e.name === 'rules.md' || e.name === 'goals.md'))) {
        try {
          const text = readFileSync(p, 'utf8');
          const rule = ruleFor(rules, p, dir === join(vault, 'daily') ? text.replace(CONFLICTS, '') : text);
          if (rule) found.push(`${relative(vault, p)}\t${rule.heading}`);
        } catch (err) {
          console.error(`second-brain: ${relative(vault, p)} not audited: ${err.message}`);
        }
      }
    }
  };
  walk(vault);
  return found;
}

function main([command, file, heading]) {
  const vault = configuredVault();
  if (command === 'screen') return screen(vault);
  if (command === 'skip' && file && heading) return [skip(vault, file, heading)];
  if (command === 'audit') return audit(vault);
  throw new Error('usage: rules.mjs screen | rules.mjs skip <file> <heading> | rules.mjs audit');
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    for (const line of main(process.argv.slice(2))) console.log(line);
  } catch (e) {
    console.error(`second-brain: ${e.message}`);
    process.exit(1);
  }
}
