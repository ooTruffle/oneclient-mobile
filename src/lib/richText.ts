// Turns a chat message into styled pieces: links, Minecraft "§" formatting
// codes (colours, bold, italic, ...) and a little markdown (**bold**, *italic*,
// _italic_, ~~strike~~, `code`). Nothing nests inside code or links.

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  /** "#rrggbb", from a § colour code. */
  color?: string;
  /** Set on links: the address to open. */
  url?: string;
}

type Style = Omit<Span, 'text' | 'url'>;

/** Minecraft's chat colours, §0 to §f. */
const MC_COLORS: Record<string, string> = {
  '0': '#000000',
  '1': '#0000AA',
  '2': '#00AA00',
  '3': '#00AAAA',
  '4': '#AA0000',
  '5': '#AA00AA',
  '6': '#FFAA00',
  '7': '#AAAAAA',
  '8': '#555555',
  '9': '#5555FF',
  a: '#55FF55',
  b: '#55FFFF',
  c: '#FF5555',
  d: '#FF55FF',
  e: '#FFFF55',
  f: '#FFFFFF',
};

const MC_CODE = /§([0-9a-fk-or])/gi;

/** Splits on § codes. A colour code resets the other styles, as in Minecraft. */
function minecraftRuns(text: string): { text: string; style: Style }[] {
  const runs: { text: string; style: Style }[] = [];
  let style: Style = {};
  let at = 0;
  for (const match of text.matchAll(MC_CODE)) {
    if (match.index! > at) runs.push({ text: text.slice(at, match.index), style });
    const code = match[1].toLowerCase();
    if (MC_COLORS[code]) style = { color: MC_COLORS[code] };
    else if (code === 'r') style = {};
    else if (code === 'l') style = { ...style, bold: true };
    else if (code === 'o') style = { ...style, italic: true };
    else if (code === 'n') style = { ...style, underline: true };
    else if (code === 'm') style = { ...style, strike: true };
    // §k (obfuscated) has no sensible look outside the game; ignore it.
    at = match.index! + match[0].length;
  }
  if (at < text.length) runs.push({ text: text.slice(at), style });
  return runs;
}

const LINK = /\b(?:https?:\/\/|www\.)[^\s<>]+/gi;

/**
 * Drops what follows a link rather than belonging to it: "see https://x.com."
 * and "**https://x.com**". A closing bracket stays if the link opened it, as in
 * ".../wiki/Foo_(bar)". Null if nothing but the prefix is left.
 */
function trimLink(raw: string): string | null {
  let end = raw.length;
  for (; end > 0; end--) {
    const last = raw[end - 1];
    if (last === ')') {
      const link = raw.slice(0, end);
      if (link.split(')').length <= link.split('(').length) break;
    } else if (!'.,;:!?]\'"*_~`'.includes(last)) break;
  }
  const link = raw.slice(0, end);
  return /^(?:https?:\/\/|www\.)./i.test(link) ? link : null;
}

/** Marks that can wrap a whole link, longest first. */
const LINK_MARKS: [string, Style][] = [
  ['**', { bold: true }],
  ['~~', { strike: true }],
  ['*', { italic: true }],
  ['_', { italic: true }],
  ['`', { code: true }],
];

/** Address to open for a link as written (www.x.com → https://www.x.com). */
export function linkTarget(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

// One markdown piece at a time, earliest first. Single * and _ need
// a non-word character (or the start or end) outside them, so 2*3*4 and
// snake_case stay intact.
const MARKDOWN =
  /(\*\*([^*\n]+?)\*\*)|(~~([^~\n]+?)~~)|(`([^`\n]+?)`)|((^|[^\w*])\*([^*\s](?:[^*\n]*?[^*\s])?)\*(?![\w*]))|((^|[^\w])_([^_\s](?:[^_\n]*?[^_\s])?)_(?!\w))/;

function markdown(text: string, base: Style, out: Span[]) {
  let rest = text;
  while (rest) {
    const m = MARKDOWN.exec(rest);
    if (!m) {
      out.push({ text: rest, ...base });
      return;
    }
    let start = m.index;
    let inner: string;
    let style: Style;
    if (m[1]) [inner, style] = [m[2], { ...base, bold: true }];
    else if (m[3]) [inner, style] = [m[4], { ...base, strike: true }];
    else if (m[5]) [inner, style] = [m[6], { ...base, code: true }];
    else {
      // Keep the character before the mark as plain text.
      start += (m[7] ? m[8] : m[11]).length;
      [inner, style] = [m[7] ? m[9] : m[12], { ...base, italic: true }];
    }
    if (start > 0) out.push({ text: rest.slice(0, start), ...base });
    out.push({ text: inner, ...style });
    rest = rest.slice(m.index + m[0].length);
  }
}

/** Styled pieces of a message, in order. Joined, their text is the message minus formatting marks. */
export function parseRichText(text: string): Span[] {
  const spans: Span[] = [];
  for (const run of minecraftRuns(text)) {
    let at = 0;
    for (const found of run.text.matchAll(LINK)) {
      const link = trimLink(found[0]);
      if (!link) continue;
      let before = run.text.slice(at, found.index);
      at = found.index! + link.length;
      const mark = LINK_MARKS.find(([m]) => before.endsWith(m) && run.text.startsWith(m, at));
      if (mark) {
        before = before.slice(0, -mark[0].length);
        at += mark[0].length;
      }
      if (before) markdown(before, run.style, spans);
      spans.push({ text: link, ...run.style, ...mark?.[1], url: linkTarget(link) });
    }
    if (at < run.text.length) markdown(run.text.slice(at), run.style, spans);
  }
  return spans;
}

/** True when the message has anything to style, so plain messages skip the extra work. */
export function hasRichText(text: string): boolean {
  return /§|\*|_|~~|`|https?:\/\/|www\./i.test(text);
}

/** The message with § codes removed, for previews and notifications. */
export function stripFormatting(text: string): string {
  return text.replace(MC_CODE, '');
}
