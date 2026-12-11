#!/usr/bin/env node
// The user's rules in rules.md, applied to the vault. Each rule sits under its own heading; a line `Skip: <text>`
// in a rule names text that marks a file the rule forbids (case-insensitive, in the file's name or content; an inbox file's
// name includes its folder, such as web-shop/notes.txt). A line `Skip line: <text>` names text that marks the lines a rule
// forbids: the screen files a .txt or .md file without them and skips any other file, or one with the text in its name, whole.
// A line `Lines: <note glob> <pattern>` names notes whose lines must each match the pattern; the health check reports the others.
//   node scripts/rules.mjs screen                  move inbox files a rule forbids to inbox/skipped/, log each, print the log lines;
//                                                  for dropped lines, file a copy without them in the original's place
//   node scripts/rules.mjs skip <file> <heading>   the same for one inbox file, under the rule with that heading
// The inbox files are those inboxFiles lists: the top of inbox/ and one level of subfolders, such as inbox/web-shop/.
//   node scripts/rules.mjs audit                   print the notes that may break a rule, with the rule's heading, and each note
//                                                  line that may hold a secret, with its line number and the secret's kind
import { isUtf8 } from 'node:buffer';
import { appendFileSync, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { configuredVault, findTranscript, isSkipped, localDate, moveInto, writeNew } from './vault.mjs';

export function readRules(vault) {
  const rules = [];
  let heading = null;
  for (const line of readFileSync(join(vault, 'rules.md'), 'utf8').split(/\r?\n/)) {
    const h = line.match(/^#{1,6}\s+(.*\S)/);
    if (h) rules.push({ heading: (heading = h[1]), terms: [], lineTerms: [], lines: [] });
    const skip = line.match(/^Skip( line)?:\s*(.*\S)/i);
    if (skip && heading) rules.at(-1)[skip[1] ? 'lineTerms' : 'terms'].push(skip[2].toLowerCase());
    const lines = line.match(/^Lines:\s*(\S+)\s+(.*\S)/i);
    if (lines && heading) rules.at(-1).lines.push({ glob: lines[1], pattern: lines[2] });
  }
  return rules;
}

// The first rule with a term of the given kinds (terms, lineTerms) in the name or content.
// The name is the file's name, or for an inbox file its path in inbox/, so a rule also matches the project folder it sits in.
// shortcut: reads files as UTF-8, so only plain-text content matches; in .msg (UTF-16), .docx, .pdf and other binary formats only the
// name does, and the daily run's agent judges the content by the rules it has in context. Decode per format if that matters.
const ruleFor = (rules, name, content, kinds = ['terms', 'lineTerms']) => {
  const text = `${name}\n${content}`.toLowerCase();
  return rules.find((r) => kinds.some((k) => r[k].some((t) => text.includes(t))));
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
  // The quote, brackets and bar end a URL, so JSON, HTML and tables give no finding and placeholders such as
  // <db_password>, ${DB_PASS} or [password] are none; the lookahead skips $(DB_PASS), $DB_PASS and ****.
  ['URL with password', /:\/\/[^\s\/?#@:"<>{|[\]]*:(?!\$\([A-Z_][A-Z0-9_]*\)@|\$[A-Z_][A-Z0-9_]*@|\*+@)[^\s\/?#@"<>{|[\]]+@/],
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

// Logs a file moved to inbox/skipped/: the date, its stored name, the rule and the given fields, never its content.
function log(vault, dest, ...fields) {
  const line = [localDate(), basename(dest).replace(/[\t\r\n]/g, ' '), ...fields].join('\t');
  appendFileSync(join(vault, 'skipped.log'), line + '\n');
  return line;
}

// Moves an inbox file to inbox/skipped/ without overwriting anything and returns its new path; any other file is refused.
function moveSkipped(vault, file) {
  const inbox = realpathSync(join(vault, 'inbox'));
  const src = resolve(file);
  // The real folder, so a file reached through a symlinked folder counts as outside the inbox. macOS ignores Unicode
  // normalization in names, so the path matches a listed one in any normalization; a symlink beside it on Linux stays refused.
  const rel = existsSync(src) && lstatSync(src).isFile() ? relative(inbox, join(realpathSync(dirname(src)), basename(src))).split(sep).join('/').normalize('NFC') : null;
  if (!rel || !inboxFiles(vault).some((f) => f.normalize('NFC') === rel)) throw new Error(`not a file in ${inbox} or one of its folders: ${file}`);
  return moveInto(src, join(inbox, 'skipped'));
}

// Moves the file out of the inbox's way and logs it.
export function skip(vault, file, heading) {
  if (!readRules(vault).some((r) => r.heading === heading)) throw new Error(`no rule with the heading "${heading}" in ${join(vault, 'rules.md')}`);
  return log(vault, moveSkipped(vault, file), heading);
}

// Moves the file to inbox/skipped/ and files in its place a copy, with its mode and times, without the lines that hold a
// Skip line term; logs their count, never their text. The log comes first, so a failed copy leaves the original logged.
// A file that changed since it was read stays skipped whole: a copy of the read bytes would miss its new lines.
function dropLines(vault, src, buf, rules, heading) {
  const dest = moveSkipped(vault, src);
  if (!readFileSync(dest).equals(buf)) return log(vault, dest, heading);
  const terms = rules.flatMap((r) => r.lineTerms);
  const lines = buf.toString('utf8').split(/(?<=\n)/);
  const kept = lines.filter((l) => !terms.some((t) => l.toLowerCase().includes(t)));
  const line = log(vault, dest, heading, `dropped lines: ${lines.length - kept.length}`);
  try {
    writeNew(src, kept.join(''), statSync(dest));
  } catch (e) {
    throw new Error(`the original is in inbox/skipped/ as ${basename(dest)} and logged, but its copy was not written: ${e.message}`);
  }
  return line;
}

// The text a rule is matched against: a session pointer whose host gave no transcript path is matched with the path its
// transcript is found at, as if the host had given it, so a rule on the path skips it either way.
function screened(name, content) {
  if (!/\.json$/i.test(name)) return content;
  let p;
  try {
    p = JSON.parse(content);
  } catch {
    return content;
  }
  return p?.session_id !== undefined && p.transcript_path === null ? `${content}\n${findTranscript(p.agent, p.session_id) ?? ''}` : content;
}

// The files inboxFiles lists. A Skip term anywhere skips the file whole; so does a Skip line term in its name, or in a file
// other than valid UTF-8 .txt or .md: mail wraps a sentence over lines, JSON breaks, a session pointer stands for a whole
// transcript and binary formats corrupt. An unreadable file is reported and the screen goes on; an unreadable folder stops it.
export function screen(vault) {
  const rules = readRules(vault);
  const inbox = join(vault, 'inbox');
  return inboxFiles(vault)
    .flatMap((name) => {
      try {
        const path = join(inbox, name);
        const buf = readFileSync(path);
        const content = screened(name, buf.toString('utf8'));
        const plain = /\.(txt|md)$/i.test(name) && isUtf8(buf);
        const rule = ruleFor(rules, name, content, ['terms']) ?? ruleFor(rules, name, plain ? '' : content, ['lineTerms']);
        if (rule) return [skip(vault, path, rule.heading)];
        const lineRule = ruleFor(rules, '', content, ['lineTerms']);
        return lineRule ? [dropLines(vault, path, buf, rules, lineRule.heading)] : [];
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
