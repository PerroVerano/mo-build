import { formatKeys } from './commands.js';

function normalize(value) {
  return formatKeys(value.normalize('NFKC'), false)
    .toLowerCase()
    .replace(/\b(cmd|command)\b/g, 'ctrl')
    .replace(/\boption\b/g, 'alt');
}

export function queryWords(value) {
  return normalize(value).trim().split(/\s+/).filter(Boolean);
}

export function matchesWords(value, words) {
  const haystack = normalize(value);
  return words.every((word) => haystack.includes(word));
}

// Highlight literal text only. Shortcuts and aliases can match a query even
// when the matching word is not part of the displayed string.
export function appendMatches(parent, value, words) {
  const text = value.toLowerCase();
  let start = 0;
  while (start < value.length) {
    let end = value.length,
      length = 0;
    for (const word of words) {
      const index = text.indexOf(word, start);
      if (index < 0 || index > end || (index === end && length >= word.length)) continue;
      end = index;
      length = word.length;
    }
    parent.append(value.slice(start, end));
    if (!length) return;
    const mark = parent.ownerDocument.createElement('mark');
    mark.textContent = value.slice(end, end + length);
    parent.append(mark);
    start = end + length;
  }
}
