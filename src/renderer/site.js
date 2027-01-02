import './main.js';

// Use the normal example action, including the first-use autosave choice.
// On repeat visits the welcome dialog opens after IndexedDB has responded.
if (location.search === '?example=linwan') {
  history.replaceState(null, '', location.pathname);
  const welcome = document.getElementById('welcomeDialog');
  const openExample = () => document.getElementById('welcomeExample').click();
  if (welcome.open) openExample();
  else welcome.addEventListener('toggle', openExample, { once: true });
}
