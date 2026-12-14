(() => {
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const eastern = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York',
  });
  const time = new Intl.DateTimeFormat('en-US', {
    hour: 'numeric', minute: '2-digit', timeZone: 'UTC',
  });
  const timeOptions = Array.from({ length: 48 }, (_, i) =>
    String(Math.floor(i / 2)).padStart(2, '0') + ':' + (i % 2 ? '30' : '00'));
  const timeLabel = value => value === '24:00' ? '12:00 AM (next day)'
    : time.format(new Date('2000-01-01T' + value + ':00Z'));

  const dialog = document.createElement('dialog');
  dialog.className = 'premium-panel';
  dialog.setAttribute('aria-labelledby', 'doug-availability-title');
  dialog.innerHTML = `<header class="premium-panel-header"><div>
      <p class="premium-kicker">DPA Help Center</p><h2 id="doug-availability-title">Doug’s available hours</h2>
    </div><button type="button" class="premium-close" data-close aria-label="Close">×</button></header>
    <div class="premium-panel-body">
      <p class="premium-note">Weekly availability · Eastern time · 30-minute calls</p>
      <form>
        <div class="premium-week" data-week></div>
        <details class="premium-weekend-wrap"><summary>Weekend hours</summary><div class="premium-weekend" data-weekend></div></details>
        <div class="premium-form-footer"><p class="premium-status" role="status"></p>
          <button type="submit" class="premium-save">Save hours</button></div>
      </form>
      <section class="premium-section"><h3>Booked calls</h3><ul class="premium-card-list" data-bookings></ul></section>
      <details class="premium-section"><summary>PREPHUB Live dates</summary><ul class="premium-card-list" data-live-dates></ul></details>
    </div>`;
  document.body.append(dialog);
  const form = dialog.querySelector('form');
  const bookings = dialog.querySelector('[data-bookings]');
  const status = dialog.querySelector('[role=status]');
  const days = new Map();

  function fillDays() {
    for (const day of [1, 2, 3, 4, 5, 6, 0]) {
      const card = document.createElement('section');
      card.className = 'premium-day';
      card.innerHTML = `<h4>${weekdays[day]}</h4><div data-hours></div>
        <button type="button" class="premium-action" aria-label="Add hours for ${weekdays[day]}">Add hours</button>`;
      const root = dialog.querySelector(day === 0 || day === 6 ? '[data-weekend]' : '[data-week]');
      root.append(card);
      days.set(day, card.querySelector('[data-hours]'));
      card.querySelector('button').onclick = () => addRow({ weekday: day }, true);
    }
  }

  function addRow(block, editing = false) {
    const row = document.createElement('details');
    row.className = 'premium-hours-block';
    row.open = editing;
    row.innerHTML = `<summary class="premium-time-chip"></summary><div class="premium-time-fields">
      <label>Day <select name="weekday">${weekdays.map((day, index) =>
        `<option value="${index}">${day}</option>`).join('')}</select></label>
      <label>From <select name="opens" required></select></label>
      <label>To <select name="closes" required></select></label>
      <button class="premium-remove" type="button">Remove hours</button>
    </div>`;
    const weekday = row.querySelector('[name=weekday]');
    const opens = row.querySelector('[name=opens]');
    const closes = row.querySelector('[name=closes]');
    weekday.value = block.weekday;
    for (const control of [opens, closes]) {
      const times = control === closes ? [...timeOptions, '24:00'] : timeOptions;
      control.replaceChildren(new Option('Choose time', ''), ...times.map(value => new Option(timeLabel(value), value)));
    }
    opens.value = String(block.opens || '').slice(0, 5);
    closes.value = String(block.closes || '').slice(0, 5);
    function updateChip() {
      const label = row.querySelector('summary');
      if (!opens.value || !closes.value) { label.textContent = 'New time block'; return; }
      const end = timeLabel(closes.value);
      let start = timeLabel(opens.value);
      if (/ [AP]M$/.test(end) && start.slice(-2) === end.slice(-2)) start = start.slice(0, -3);
      label.textContent = start + ' – ' + end;
    }
    row.addEventListener('change', event => {
      updateChip();
      if (event.target === weekday) {
        days.get(Number(weekday.value)).append(row);
        if (['0', '6'].includes(weekday.value)) dialog.querySelector('.premium-weekend-wrap').open = true;
        weekday.focus();
      }
    });
    row.querySelector('button').onclick = () => row.remove();
    updateChip();
    days.get(Number(block.weekday)).append(row);
    if (editing) opens.focus();
  }

  async function ownerRequest(action, parameters = {}) {
    const { data, error } = await supabaseClient.rpc('doug_booking_owner', { p_action: action, ...parameters });
    if (error) throw new Error(error.message);
    return data;
  }

  function show(data) {
    for (const day of days.values()) day.replaceChildren();
    data.hours.forEach(block => addRow(block));
    dialog.querySelector('.premium-weekend-wrap').open = data.hours.some(block => block.weekday === 0 || block.weekday === 6);
    bookings.replaceChildren();
    if (!data.bookings.length) {
      const empty = document.createElement('li');
      empty.className = 'premium-card premium-meta';
      empty.textContent = 'No calls booked.';
      bookings.append(empty);
    }
    for (const booking of data.bookings) {
      const item = document.createElement('li');
      item.className = 'premium-card';
      const name = document.createElement('strong');
      name.textContent = booking.name;
      const detail = document.createElement('p');
      detail.className = 'premium-meta';
      const method = booking.method === 'video' ? 'FaceTime-style video · DPA Live Room'
        : ['Phone', booking.phone].filter(Boolean).join(' · ');
      detail.textContent = `${eastern.format(new Date(booking.slot))} ET · ${method}${booking.completed_at ? ' · Held' : ''}`;
      item.append(name, detail);
      const actions = document.createElement('div');
      actions.className = 'premium-card-actions';
      if (booking.method === 'video' && !booking.completed_at) {
        const link = document.createElement('a');
        link.className = 'premium-action';
        link.href = '/booking/#host=' + booking.id;
        link.textContent = 'Join live room';
        link.target = '_blank';
        link.rel = 'noopener';
        actions.append(link);
      }
      if (!booking.completed_at && Date.parse(booking.slot) <= Date.now()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'premium-action';
        button.textContent = 'Mark call held';
        button.onclick = async () => {
          button.disabled = true;
          try { show(await ownerRequest('complete', { p_booking: booking.id })); }
          catch (error) { status.textContent = error.message; }
          finally { button.disabled = false; }
        };
        actions.append(button);
      }
      if (actions.childElementCount) item.append(actions);
      bookings.append(item);
    }
  }

  fillDays();
  async function open() {
    if (!managerSession || dialog.open) return;
    dialog.showModal();
    void window.prepHubLiveCalendar?.(dialog.querySelector('[data-live-dates]'));
    status.textContent = 'Loading availability…';
    try { show(await ownerRequest('list')); status.textContent = ''; }
    catch (error) { status.textContent = error.message; }
  }

  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  form.addEventListener('invalid', event => {
    const block = event.target.closest('details');
    if (block) block.open = true;
    const weekend = event.target.closest('.premium-weekend-wrap');
    if (weekend) weekend.open = true;
  }, true);
  form.onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const blocks = [...form.querySelectorAll('.premium-hours-block')].map(row => ({
        weekday: Number(row.querySelector('[name=weekday]').value),
        opens: row.querySelector('[name=opens]').value,
        closes: row.querySelector('[name=closes]').value,
      }));
      show(await ownerRequest('save_hours', { p_hours: blocks }));
      status.textContent = 'Availability saved.';
    } catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };

  document.getElementById('dougBooking').addEventListener('click', open);
  window.addEventListener('hashchange', () => {
    if (location.hash === '#doug-booking') void open();
  });
  const initialLink = setInterval(() => {
    if (location.hash !== '#doug-booking' || managerSession) {
      clearInterval(initialLink);
      if (location.hash === '#doug-booking') void open();
    }
  }, 500);
})();
