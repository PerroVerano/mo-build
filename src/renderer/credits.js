import { newId } from './browser-store.js';
import { getPreference, setPreference } from './ui/preferences.js';

// Use native text tooltips, never links or markup supplied by an imported file.
export function creditTitle(name, { author, sourceUrl }) {
  return [name, author && '作者　' + author, sourceUrl && '来源　' + sourceUrl]
    .filter(Boolean)
    .join('\n');
}

export function boardTitle(board, project) {
  const lines = [project ? creditTitle(board.name, project) : board.name];
  for (const { origin } of board.stack.steps)
    if (origin) lines.push(creditTitle('谷地工坊 · ' + origin.name, origin), origin.description);
  return [...new Set(lines.filter(Boolean))].join('\n');
}

// Keep a separate random receipt for each new design. No user name or
// persistent device identifier is shared between unrelated projects.
export function localCreations(view) {
  const session = new Set();
  const key = (id) => 'mobuild.creation.' + id;
  function register(part) {
    part.creationId = newId();
    session.add(part.creationId);
    return setPreference(view, key(part.creationId), '1');
  }
  function owns(part) {
    const id = part?.creationId;
    return (
      !!id &&
      !part.author &&
      !part.sourceUrl &&
      !part.habitat &&
      (session.has(id) || getPreference(view, key(id)) === '1')
    );
  }
  return { register, owns };
}
