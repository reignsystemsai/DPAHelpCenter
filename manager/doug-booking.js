(() => {
  const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const eastern = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York',
  });
  const dialog = document.createElement('dialog');
  dialog.className = 'call-history';
  dialog.innerHTML = `<header><h2>Doug’s available hours</h2><button type="button" data-close aria-label="Close">×</button></header>
    <section style="padding:18px">
      <p>All hours are Eastern. Each appointment is 30 minutes.</p>
      <form><div data-hours></div><button type="button" class="secondary" data-add>Add hours</button>
        <button type="submit" class="primary">Save hours</button>
      </form>
      <p role="status"></p>
      <h3>Booked calls</h3><div data-bookings></div>
    </section>`;
  document.body.append(dialog);
  const hours = dialog.querySelector('[data-hours]');
  const bookings = dialog.querySelector('[data-bookings]');
  const status = dialog.querySelector('[role=status]');

  function addRow(block = {}) {
    const row = document.createElement('fieldset');
    row.innerHTML = `<label>Day <select name="weekday">${weekdays.map((day, index) =>
      `<option value="${index}">${day}</option>`).join('')}</select></label>
      <label>From <input name="opens" type="time" step="1800" required></label>
      <label>To <input name="closes" type="time" step="1800" required></label>
      <button type="button">Remove</button>`;
    row.querySelector('select').value = block.weekday ?? 1;
    row.querySelector('[name=opens]').value = block.opens || '';
    row.querySelector('[name=closes]').value = block.closes || '';
    row.querySelector('button').addEventListener('click', () => row.remove());
    hours.append(row);
  }

  async function ownerRequest(action, parameters = {}) {
    const { data, error } = await supabaseClient.rpc('doug_booking_owner', { p_action: action, ...parameters });
    if (error) throw new Error(error.message);
    return data;
  }

  function show(data) {
    hours.replaceChildren();
    data.hours.forEach(addRow);
    bookings.replaceChildren();
    if (!data.bookings.length) bookings.textContent = 'No calls booked.';
    for (const booking of data.bookings) {
      const item = document.createElement('p');
      item.textContent = `${booking.name} · ${eastern.format(new Date(booking.slot))} ET · ${booking.method === 'video' ? 'Video' : booking.phone || 'Phone'}`;
      if (booking.method === 'video' && !booking.completed_at) {
        const link = document.createElement('a');
        link.href = '/booking/#host=' + booking.id;
        link.textContent = 'Join live room';
        link.target = '_blank';
        link.rel = 'noopener';
        item.append(' ', link);
      }
      if (!booking.completed_at && Date.parse(booking.slot) <= Date.now()) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Mark call held';
        button.onclick = async () => {
          button.disabled = true;
          try { show(await ownerRequest('complete', { p_booking: booking.id })); }
          catch (error) { status.textContent = error.message; }
          finally { button.disabled = false; }
        };
        item.append(' ', button);
      } else if (booking.completed_at) item.append(' · Held');
      bookings.append(item);
    }
  }

  async function open() {
    if (!managerSession || dialog.open) return;
    dialog.showModal();
    status.textContent = 'Loading availability…';
    try { show(await ownerRequest('list')); status.textContent = ''; }
    catch (error) { status.textContent = error.message; }
  }
  dialog.querySelector('[data-close]').onclick = () => dialog.close();
  dialog.querySelector('[data-add]').onclick = () => addRow();
  dialog.querySelector('form').onsubmit = async event => {
    event.preventDefault();
    const button = event.submitter;
    button.disabled = true;
    try {
      const blocks = [...hours.children].map(row => ({
        weekday: Number(row.querySelector('select').value),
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
