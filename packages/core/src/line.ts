// A list line split into its parts: indent, marker, checkbox, text, source and block id. serializeLine joins the parts
// with the blanks the parser removed, so serializeLine(parseLine(line)) returns the line byte for byte.
// `fields` and `author` are read from the parts; serializeLine does not write them.
export type Line = {
  indent: string;
  // `-`, `*`, `+`, or an ordered marker such as `1.` or `1)`.
  marker: string;
  // The character between the brackets of `[ ]`, such as ` `, `x` or `-`.
  checkbox?: string;
  // The rest of the line before the source, inline fields included.
  text: string;
  // The value of the `(source: ...)` suffix.
  source?: string;
  // The block id of the ` ^id` suffix, without the caret.
  id?: string;
  // `\n`, `\r\n`, or empty on a last line without a line ending.
  eol: string;
  // The `[key:: value]` fields of the text by key, in line order. A due date of the Tasks plugin counts as `due`.
  fields: Record<string, string[]>;
  // An agent line ends with a source; a line without one is the user's.
  author: 'agent' | 'user';
};

// A marker and one blank; a checkbox counts only with a blank after it.
const head = /^([ \t]*)([-*+]|\d{1,9}[.)]) (?:\[(.)\] )?/u;
// `- - -` and `* * *` are thematic breaks, not list items.
const rule = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const blockId = / \^([A-Za-z0-9-]+)$/;
const sourceOpen = ' (source: ';
const fieldKey = /\[([\w-]+)::/y;
// The due date the Obsidian Tasks plugin writes: the calendar emoji, an optional variation selector, then the date.
const tasksDue = /\u{1F4C5}\u{FE0F}?[ \t]*(\d{4}-\d{2}-\d{2})/gu;

function fieldsOf(text: string) {
  // No prototype: a field named `__proto__` is a key like any other.
  const fields: Record<string, string[]> = Object.create(null);
  const add = (key: string, value: string) => (fields[key] ??= []).push(value);
  for (let i = text.indexOf('['); i !== -1; i = text.indexOf('[', i + 1)) {
    fieldKey.lastIndex = i;
    const key = fieldKey.exec(text);
    if (!key) continue;
    // The value ends at the bracket that closes the field, so `[owe:: [[Riya Patel]]]` keeps its link.
    let depth = 0;
    let end = i;
    for (; end < text.length; end++) {
      if (text[end] === '[') depth++;
      else if (text[end] === ']' && --depth === 0) break;
    }
    // A field that never closes ends the scan: every later bracket lies inside it.
    if (end === text.length) break;
    add(key[1], text.slice(i + key[0].length, end).trim());
    i = end;
  }
  for (const due of text.matchAll(tasksDue)) add('due', due[1]);
  return fields;
}

// The record of a list line with or without its line ending, or undefined for any other line.
export function parseLine(line: string): Line | undefined {
  const eol = /\r?\n$/.exec(line)?.[0] ?? '';
  let rest = line.slice(0, line.length - eol.length);
  const match = head.exec(rest);
  if (!match || rule.test(rest)) return undefined;
  rest = rest.slice(match[0].length);
  const id = blockId.exec(rest);
  if (id) rest = rest.slice(0, id.index);
  // The last `(source: ` that the closing parenthesis at the end matches, so the text may hold one of its own.
  const open = rest.endsWith(')') ? rest.lastIndexOf(sourceOpen) : -1;
  const source = open === -1 ? undefined : rest.slice(open + sourceOpen.length, -1);
  const text = open === -1 ? rest : rest.slice(0, open);
  return {
    indent: match[1],
    marker: match[2],
    ...(match[3] !== undefined && { checkbox: match[3] }),
    text,
    ...(source !== undefined && { source }),
    ...(id && { id: id[1] }),
    eol,
    fields: fieldsOf(text),
    author: source === undefined ? 'user' : 'agent',
  };
}

export const serializeLine = (line: Line) =>
  `${line.indent}${line.marker} ${line.checkbox === undefined ? '' : `[${line.checkbox}] `}${line.text}` +
  `${line.source === undefined ? '' : `${sourceOpen}${line.source})`}${line.id === undefined ? '' : ` ^${line.id}`}${line.eol}`;
