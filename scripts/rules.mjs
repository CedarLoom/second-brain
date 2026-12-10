#!/usr/bin/env node
// The user's rules in rules.md, applied to the vault. Each rule sits under its own heading; a line `Skip: <text>`
// in a rule names text that marks a file the rule forbids (case-insensitive, in the file's name or content; an inbox file's
// name includes its folder, such as web-shop/notes.txt).
//   node scripts/rules.mjs screen                  move inbox files a rule forbids to inbox/skipped/, log each, print the log lines
//   node scripts/rules.mjs skip <file> <heading>   the same for one inbox file, under the rule with that heading
// The inbox files are those inboxFiles lists: the top of inbox/ and one level of subfolders, such as inbox/web-shop/.
//   node scripts/rules.mjs audit                   print the notes that may break a rule, with the rule's heading, and each note
//                                                  line that may hold a secret, with its line number and the secret's kind
import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuredVault, isSkipped, localDate, moveInto } from './vault.mjs';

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

// The name is the file's name, or for an inbox file its path in inbox/, so a rule also matches the project folder it sits in.
// shortcut: reads files as UTF-8, so only plain-text content matches; in .msg (UTF-16), .docx, .pdf and other binary formats only the
// name does, and the daily run's agent judges the content by the rules it has in context. Decode per format if that matters.
const ruleFor = (rules, name, content) => {
  const text = `${name}\n${content}`.toLowerCase();
  return rules.find((r) => r.terms.some((t) => text.includes(t)));
};

// Likely secrets, by kind. A finding names the kind, never the match. Every quantified class excludes the character that
// must follow it, so a long line costs linear time.
const SECRETS = [
  ['private key', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/],
  ['AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google API key', /AIza[0-9A-Za-z_-]{35}/],
  ['GitHub token', /gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{20,}/],
  ['GitLab token', /glpat-[A-Za-z0-9_-]{20}/],
  ['Slack token', /(?:xox[abposr]|xapp)-\d+-[A-Za-z0-9-]{8,}/],
  ['Slack webhook', /hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+/],
  ['Stripe secret key', /[sr]k_live_[A-Za-z0-9]{20,}/],
  ['Anthropic API key', /sk-ant-[A-Za-z0-9_-]{20,}/],
  ['OpenAI API key', /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,}/],
  // Characters a URL cannot hold unencoded end it, so JSON, HTML and tables give no finding and placeholders such as
  // <db_password>, ${DB_PASS} or [password] are none; the lookahead skips $DB_PASS and ****.
  ['URL with password', /:\/\/[^\s\/?#@:"<>`{}|\\^[\]]*:(?!\$[A-Z_][A-Z0-9_]*@|\*+@)[^\s\/?#@"<>`{}|\\^[\]]+@/],
];

// The conflicts block of a daily review, up to the next heading or the end. Its lines name each rule, so it would flag itself.
const CONFLICTS = /^### Possible rule conflicts[ \t]*\r?\n[\s\S]*?(?=\n#{1,6} |(?![\s\S]))/gm;

// The files the screen and the daily run read, as paths relative to inbox/: the regular files at its top and in each real
// subfolder one level down (a project folder or general/), but not in skipped/ or a dot-folder. Symlinks are left out.
export function inboxFiles(vault) {
  const inbox = join(vault, 'inbox');
  const entries = readdirSync(inbox, { withFileTypes: true });
  const sub = entries.filter((e) => e.isDirectory() && !e.name.startsWith('.') && !isSkipped(e.name));
  return [
    ...entries.filter((e) => e.isFile()).map((e) => e.name),
    ...sub.flatMap((d) => readdirSync(join(inbox, d.name), { withFileTypes: true }).filter((e) => e.isFile()).map((e) => `${d.name}/${e.name}`)),
  ];
}

// Moves the file out of the inbox's way without overwriting anything, and logs the date, its stored name and the rule, never its content.
export function skip(vault, file, heading) {
  const inbox = realpathSync(join(vault, 'inbox'));
  const src = resolve(file);
  // The real folder, so a file reached through a symlinked folder counts as outside the inbox. macOS ignores Unicode
  // normalization in names, so the path matches a listed one in any normalization; a symlink beside it on Linux stays refused.
  const rel = existsSync(src) && lstatSync(src).isFile() ? relative(inbox, join(realpathSync(dirname(src)), basename(src))).split(sep).join('/').normalize('NFC') : null;
  if (!rel || !inboxFiles(vault).some((f) => f.normalize('NFC') === rel)) throw new Error(`not a file in ${inbox} or one of its folders: ${file}`);
  if (!readRules(vault).some((r) => r.heading === heading)) throw new Error(`no rule with the heading "${heading}" in ${join(vault, 'rules.md')}`);
  const dest = moveInto(src, join(inbox, 'skipped'));
  const line = `${localDate()}\t${basename(dest).replace(/[\t\r\n]/g, ' ')}\t${heading}`;
  appendFileSync(join(vault, 'skipped.log'), line + '\n');
  return line;
}

// The files inboxFiles lists. An unreadable file is reported and the screen goes on; an unreadable folder stops it.
export function screen(vault) {
  const rules = readRules(vault);
  const inbox = join(vault, 'inbox');
  return inboxFiles(vault)
    .flatMap((name) => {
      try {
        const rule = ruleFor(rules, name, readFileSync(join(inbox, name), 'utf8'));
        return rule ? [skip(vault, join(inbox, name), rule.heading)] : [];
      } catch (err) {
        console.error(`second-brain: ${name} not screened: ${err.message}`);
        process.exitCode = 1;
        return [];
      }
    });
}

// Markdown notes outside the inbox, which screen covers; nothing is moved or changed. An unreadable entry is reported and the audit goes on.
// Rows: [note, heading] for a rule, [note, 'line <n>', kind] for a likely secret. The rule check leaves out rules.md and goals.md,
// which name the rules, and the conflicts block of a daily review, which names each rule, so the next audit would flag it.
// The secret check reads every line of every note, fenced code included.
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
      else if (e.isFile() && e.name.endsWith('.md')) {
        try {
          const note = relative(vault, p);
          const text = readFileSync(p, 'utf8');
          const rule = !(dir === vault && (e.name === 'rules.md' || e.name === 'goals.md')) && ruleFor(rules, e.name, dir === join(vault, 'daily') ? text.replace(CONFLICTS, '') : text);
          if (rule) found.push([note, rule.heading]);
          text.split(/\r?\n/).forEach((line, k) => SECRETS.forEach(([kind, re]) => re.test(line) && found.push([note, `line ${k + 1}`, kind])));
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
  if (command === 'audit') return audit(vault).map((row) => row.join('\t'));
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
