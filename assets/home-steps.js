// Homepage steps 1-4: the road, the line under it, the score circles and the terms pop-up.
(() => {
  const $ = (id) => document.getElementById(id), fx = $('fx');
  if (!fx) return;
  const LINES = ['How close are you to owning a home? Find out in about 2 minutes.',
    'You’re one step away from your score. Hometown Heroes funds are first come, first served.',
    'Watch your score climb with every answer. Your best guess is fine.'];
  let ready = false;
  const show = () => ready && setTimeout(() => fx.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  window.DpaSteps = {
    show,
    mark(step, repeat) {
      $('gaPage').classList.toggle('in-form', step > 1); // the banner is only for the first step
      $('fxRoad').style.setProperty('--p', step > 3 ? 4 / 3 : (step - 1) / 3);
      [...$('fxRoad').querySelectorAll('li')].forEach((li, i) => {
        li.className = i + 1 < step ? 'ok' : i + 1 === step ? 'on' : '';
        if (i + 1 === step) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
      });
      $('hook').hidden = step > 3;
      $('hookText').textContent = step === 2 && repeat ? 'Tell us how to reach you.' : LINES[step - 1] || '';
      if (step > 1) show();
    },
  };
  for (const id of ['readinessScore', 'finalScoreNum']) {
    const num = $(id), ring = num.parentElement;
    const draw = () => {
      const v = Number(num.dataset.ring) || parseInt(num.textContent, 10) || 0;
      ring.querySelector('.v').style.strokeDashoffset = 615.8 * (1 - v / 100);
      ring.querySelector('g').style.transform = `rotate(${v * 3.6}deg)`;
    };
    new MutationObserver(draw).observe(num, { childList: true, characterData: true, subtree: true });
    draw();
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-sheet]')) $('sheet').showModal();
    else if (e.target.closest('[data-close]') || e.target === $('sheet')) $('sheet').close();
  });
  // Step 1 is open as soon as the page loads, without moving the visitor.
  window.dpaOpenGeorgiaMatch();
  document.activeElement?.blur();
  ready = true;
})();
