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

// Ends before trailing punctuation, so "see https://x.com." doesn't swallow the dot.
const LINK = /\b(?:https?:\/\/|www\.)[^\s<>]*[^\s<>.,;:!?)\]'"]/gi;

/** Address to open for a link as written (www.x.com → https://www.x.com). */
export function linkTarget(raw: string): string {
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

// One markdown piece at a time, earliest first. The underscore form needs a
// non-word character (or the start) before it so snake_case names stay intact.
const MARKDOWN =
  /(\*\*([^*\n]+?)\*\*)|(~~([^~\n]+?)~~)|(`([^`\n]+?)`)|(\*([^*\s](?:[^*\n]*?[^*\s])?)\*)|((^|[^\w])_([^_\s](?:[^_\n]*?[^_\s])?)_(?!\w))/;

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
    else if (m[7]) [inner, style] = [m[8], { ...base, italic: true }];
    else {
      // Keep the character before the underscore as plain text.
      start += m[10].length;
      [inner, style] = [m[11], { ...base, italic: true }];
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
    for (const link of run.text.matchAll(LINK)) {
      if (link.index! > at) markdown(run.text.slice(at, link.index), run.style, spans);
      spans.push({ text: link[0], ...run.style, url: linkTarget(link[0]) });
      at = link.index! + link[0].length;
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
