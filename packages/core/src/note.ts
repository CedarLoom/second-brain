// A note split into its front matter and heading sections. Every part keeps its lines with their line endings, so
// serialize(parse(text)) returns the text byte for byte, CRLF and a missing final newline included.
import { parseDocument } from 'yaml';

// The block from the `---` line that opens a note to the next `---` line, both included. A block whose YAML fails or
// holds no mapping carries the error instead of data. A block that never closes takes the whole note: a write must
// not guess where the user meant it to end.
export type FrontMatter = { lines: string[] } & ({ data: Record<string, unknown> } | { error: string });
// A heading line and the lines up to the next heading of any level.
export type Section = { level: number; title: string; heading: string; lines: string[] };
// `lines` holds the lines between the front matter and the first heading.
export type Note = { front?: FrontMatter; lines: string[]; sections: Section[] };

const content = (line: string) => line.replace(/\r?\n$/, '');

function frontMatter(lines: string[]): FrontMatter | undefined {
  if (lines.length === 0 || content(lines[0]) !== '---') return undefined;
  const close = lines.findIndex((line, i) => i > 0 && content(line) === '---');
  if (close === -1) return { lines, error: 'the front matter opened on line 1 has no closing ---' };
  const block = lines.slice(0, close + 1);
  const doc = parseDocument(block.slice(1, -1).join(''));
  if (doc.errors.length > 0) return { lines: block, error: doc.errors[0].message };
  const data: unknown = doc.toJS() ?? {};
  if (typeof data !== 'object' || Array.isArray(data)) return { lines: block, error: 'the front matter is not a mapping' };
  return { lines: block, data: data as Record<string, unknown> };
}

export function parse(text: string): Note {
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const front = frontMatter(lines);
  const note: Note = { front, lines: [], sections: [] };
  // The opening marker of the code block the line is in: a `#` line in it is code, not a heading.
  let fence: string | undefined;
  for (const line of lines.slice(front?.lines.length ?? 0)) {
    const text = content(line);
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(text)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && text.trim() === marker) fence = undefined;
    } else if (marker) {
      fence = marker;
    } else {
      const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(text);
      if (heading) {
        note.sections.push({ level: heading[1].length, title: heading[2] ?? '', heading: line, lines: [] });
        continue;
      }
    }
    (note.sections.at(-1)?.lines ?? note.lines).push(line);
  }
  return note;
}

export const serialize = (note: Note) =>
  [...(note.front?.lines ?? []), ...note.lines, ...note.sections.flatMap((s) => [s.heading, ...s.lines])].join('');
