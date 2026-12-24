// Phone menu: one button in the top bar opens the sidebar full screen; picking a page closes it.
const bar = document.querySelector('.app>.sidebar'), root = document.documentElement;
if (bar) {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'm-menu';
  const set = on => { root.classList.toggle('m-open', on); b.setAttribute('aria-expanded', on); b.replaceChildren(document.createElement('i'), on ? 'Close' : 'Menu'); };
  b.onclick = () => set(!root.classList.contains('m-open'));
  bar.append(b); set(false);
  // Drop-down rows (Calls, Texts, Emails) only open and shut, so the menu stays up for them.
  bar.querySelector('.nav').addEventListener('click', e => { const n = e.target.closest('.nav-btn'); if (n) setTimeout(() => { if (n.classList.contains('active')) set(false); }); });
  addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  matchMedia('(min-width:761px)').addEventListener('change', e => { if (e.matches) set(false); });
}
