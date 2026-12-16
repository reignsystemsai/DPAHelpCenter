(() => {
  const sidebar = document.getElementById('managerSidebar');
  const opener = document.querySelector('.manager-menu-open');
  const closer = sidebar.querySelector('.manager-menu-close');
  const backdrop = document.querySelector('.manager-menu-backdrop');
  const main = document.querySelector('.main');
  const narrow = matchMedia('(max-width: 760px)');

  function setOpen(open, restoreFocus = false) {
    const shown = narrow.matches && open;
    if (shown) main.inert = true;
    else main.inert = false;
    sidebar.inert = narrow.matches && !shown;
    sidebar.classList.toggle('manager-sidebar-open',shown);
    backdrop.hidden = !shown;
    opener.setAttribute('aria-expanded',String(shown));
    document.body.classList.toggle('manager-menu-visible',shown);
    if (shown) closer.focus();
    else if (restoreFocus && narrow.matches) opener.focus();
  }

  opener.addEventListener('click',() => setOpen(true));
  closer.addEventListener('click',() => setOpen(false,true));
  backdrop.addEventListener('click',() => setOpen(false,true));
  sidebar.addEventListener('click',event => {
    if (narrow.matches && event.target.closest('.nav-btn:not(:disabled)')) setOpen(false,true);
  });
  document.addEventListener('keydown',event => {
    if (event.key === 'Escape' && !backdrop.hidden) setOpen(false,true);
  });
  narrow.addEventListener('change',() => setOpen(false));
  setOpen(false);
})();
