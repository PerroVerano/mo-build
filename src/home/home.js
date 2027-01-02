const menu = document.querySelector('.menu');
const bar = document.querySelector('.bar');

function setMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
  bar.classList.toggle('expanded', open);
}
menu.addEventListener('click', (event) => {
  const open = !bar.classList.contains('expanded');
  setMenu(open);
  if (open && !event.detail) bar.querySelector('nav a').focus();
});
document.addEventListener('click', (event) => {
  if (!menu.contains(event.target)) setMenu(false);
});
bar.addEventListener('focusout', (event) => {
  if (!bar.contains(event.relatedTarget)) setMenu(false);
});
bar.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && bar.classList.contains('expanded')) {
    setMenu(false);
    menu.focus();
  }
});

const choices = document.querySelectorAll('.views button');
function chooseView(active) {
  for (const button of choices) {
    const selected = button === active;
    button.setAttribute('aria-pressed', String(selected));
    document.getElementById(button.getAttribute('aria-controls')).hidden = !selected;
  }
}
for (const button of choices) button.addEventListener('click', () => chooseView(button));
chooseView(document.querySelector('.views [aria-pressed="true"]'));
document.documentElement.classList.add('interactive');

const zoom = document.querySelector('#zoom');
const large = zoom.querySelector('img');
const picture = zoom.querySelector('.picture');
large.addEventListener('load', () => {
  picture.scrollLeft = (picture.scrollWidth - picture.clientWidth) / 2;
  picture.scrollTop = (picture.scrollHeight - picture.clientHeight) / 2;
});
for (const link of document.querySelectorAll('.gallery a')) {
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    large.alt = link.querySelector('img').alt;
    large.src = link.href;
    zoom.showModal();
  });
}
zoom.addEventListener('click', (event) => {
  if (event.target === zoom || event.target.closest('button')) zoom.close();
});
