// A one-line text field with a cursor, for Vim mode's search line: the readline keys a shell
// offers. Offsets are UTF-16 and always on a character boundary. No Pi imports.

export interface Line {
  text: string;
  // Where the cursor is: before the character at this offset.
  at: number;
}

function previousStart(text: string, at: number): number {
  if (at <= 0) return 0;
  const low = text.charCodeAt(at - 1);
  return at >= 2 && low >= 0xdc00 && low <= 0xdfff ? at - 2 : at - 1;
}

function nextStart(text: string, at: number): number {
  if (at >= text.length) return text.length;
  return text.codePointAt(at)! > 0xffff ? at + 2 : at + 1;
}

// The start of the word before `at`, skipping blanks first, as Alt+Left and Ctrl+W do.
function wordStart(text: string, at: number): number {
  let start = at;
  while (start > 0 && /\s/.test(text[start - 1])) start--;
  while (start > 0 && !/\s/.test(text[start - 1])) start--;
  return start;
}

// The end of the word after `at`, as Alt+Right does.
function wordEnd(text: string, at: number): number {
  let end = at;
  while (end < text.length && /\s/.test(text[end])) end++;
  while (end < text.length && !/\s/.test(text[end])) end++;
  return end;
}

export function insert(line: Line, typed: string): Line {
  return { text: line.text.slice(0, line.at) + typed + line.text.slice(line.at),
    at: line.at + typed.length };
}

// The line after `key`, or undefined when `key` does not edit or move in a line.
export function editLine(line: Line, key: string): Line | undefined {
  const { text, at } = line;
  switch (key) {
    case "left":
    case "ctrl+b":
      return { text, at: previousStart(text, at) };
    case "right":
    case "ctrl+f":
      return { text, at: nextStart(text, at) };
    case "alt+left":
    case "ctrl+left":
    case "alt+b":
      return { text, at: wordStart(text, at) };
    case "alt+right":
    case "ctrl+right":
    case "alt+f":
      return { text, at: wordEnd(text, at) };
    case "home":
    case "ctrl+a":
      return { text, at: 0 };
    case "end":
    case "ctrl+e":
      return { text, at: text.length };
    case "backspace": {
      const start = previousStart(text, at);
      return { text: text.slice(0, start) + text.slice(at), at: start };
    }
    case "delete":
    case "ctrl+d":
      return { text: text.slice(0, at) + text.slice(nextStart(text, at)), at };
    case "ctrl+w":
    case "alt+backspace": {
      const start = wordStart(text, at);
      return { text: text.slice(0, start) + text.slice(at), at: start };
    }
    case "alt+d": {
      const end = wordEnd(text, at);
      return { text: text.slice(0, at) + text.slice(end), at };
    }
    case "ctrl+u":
      return { text: text.slice(at), at: 0 };
    case "ctrl+k":
      return { text: text.slice(0, at), at };
  }
  return undefined;
}
