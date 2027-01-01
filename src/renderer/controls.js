import { icon } from './icons.js';

// A modal needs its own status element above the backdrop. Each toast keeps
// its own timer so it cannot cancel a message in the workspace.
export function createToast(window, element) {
  let timer;
  return (message) => {
    clearTimeout(timer);
    element.hidden = !message;
    element.textContent = message;
    if (message) timer = window.setTimeout(() => (element.hidden = true), 3000);
  };
}

export function control(document, name, title, click, label) {
  const button = document.createElement('button');
  button.title = title;
  button.setAttribute('aria-label', title);
  if (name) button.innerHTML = icon(name);
  if (label !== undefined) {
    const text = document.createElement('span');
    text.textContent = label;
    button.append(text);
  }
  button.onclick = click;
  return button;
}
