import { matchesWords, queryWords, appendMatches } from '../ui/search.js';
import { control } from '../controls.js';
import { formatKeys } from '../ui/commands.js';
import { guide } from './guide.js';
import { shortcuts } from './shortcuts.js';

export function attachHelp({ document, $, select }, mac) {
  const dialog = $('about'),
    input = $('helpSearch'),
    nav = $('helpTopics'),
    content = $('helpContent');
  const pages = [guide, shortcuts];
  let mode, topics, active, terms;
  const last = [0, 0];
  const keys = (value) => formatKeys(value, mac);

  function addText(parent, value, tag) {
    const el = document.createElement(tag);
    appendMatches(el, value, terms);
    parent.append(el);
    return el;
  }
  function show(index) {
    active = index;
    if (!input.value && topics.length) last[mode] = index;
    const entry = topics[index];
    $('helpEmpty').hidden = !!entry;
    content.hidden = !entry;
    $('helpHeading').replaceChildren();
    if (entry) appendMatches($('helpHeading'), entry.title, terms);
    else $('helpHeading').textContent = '没有找到相关内容';
    content.replaceChildren();
    if (!entry) return;
    [...nav.children].forEach((button, i) =>
      button.setAttribute('aria-current', String(index === i)),
    );
    nav.children[index].scrollIntoView({ block: 'nearest', inline: 'nearest' });
    for (const [title, ...values] of entry.rows) {
      const row = document.createElement('div');
      addText(row, title, 'dt');
      const description = document.createElement('dd');
      if (mode) {
        for (const key of values) addText(description, keys(key), 'kbd');
      } else {
        values[0].split('`').forEach((value, i) => {
          if (i % 2) addText(description, keys(value), 'kbd');
          else appendMatches(description, value, terms);
        });
      }
      row.append(description);
      content.append(row);
    }
    content.scrollTop = 0;
  }
  function filter() {
    terms = queryWords(input.value);
    nav.replaceChildren();
    topics = [];
    for (const [title, icon, rows] of pages[mode]) {
      const results = rows.filter((row) => matchesWords(title + ' ' + keys(row.join(' ')), terms));
      if (!results.length) continue;
      const index = topics.length;
      topics.push({ title, rows: results });
      nav.append(control(document, icon, title, () => show(index), title));
    }
    show(terms.length ? 0 : last[mode]);
  }
  function switchPage(index) {
    mode = index;
    select('helpModes', mode);
    content.classList.toggle('key-table', !!mode);
    input.value = '';
    input.placeholder = mode ? '搜索操作或按键' : '搜索帮助';
    input.setAttribute('aria-label', input.placeholder);
    filter();
    input.focus();
  }
  for (const [index, id] of ['help', 'shortcuts'].entries()) {
    $('helpModes').children[index].onclick = () => switchPage(index);
    $(id).onclick = () => {
      dialog.showModal();
      switchPage(index);
    };
  }
  input.oninput = filter;
  $('helpClear').onclick = () => switchPage(mode);
  dialog.onkeydown = (event) => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const { key, target } = event;
    if (key === 'Escape' && input.value) {
      event.preventDefault();
      switchPage(mode);
    } else if (
      topics.length &&
      (input === target || nav.contains(target)) &&
      ['ArrowDown', 'ArrowUp'].includes(key)
    ) {
      event.preventDefault();
      show((active + (key === 'ArrowDown' ? 1 : -1) + topics.length) % topics.length);
      if (input !== target) nav.children[active].focus();
    }
  };
}
