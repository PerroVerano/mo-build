// File URLs and private windows may deny access to localStorage itself.
// Treat persistence as optional and leave the active editor usable.
export function getPreference(view, key) {
  try {
    return view.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function setPreference(view, key, value) {
  try {
    if (value === null) view.localStorage.removeItem(key);
    else view.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
