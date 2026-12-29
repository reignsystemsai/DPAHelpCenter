(() => {
  const project = 'https://fklchtsxahepzfzgcqdp.supabase.co';
  const key = 'sb_publishable_TUIi5-8ISzGLtdFKxO-k6g_HCHz7nOk';
  const identity = location.hash.slice(1);
  const host = identity.startsWith('host=');
  const status = document.getElementById('status');
  const heading = document.getElementById('booking-heading');
  const form = document.getElementById('schedule');
  const controls = document.getElementById('room');
  const join = document.getElementById('join');
  const leave = document.getElementById('leave');
  const participants = document.getElementById('participants');
  const formatter = new Intl.DateTimeFormat('en-US', {
    dateStyle: 'full', timeStyle: 'short', timeZone: 'America/New_York',
  });
  let liveRoom;

  async function request(action, args = {}) {
    const headers = { apikey: key, 'Content-Type': 'application/json' };
    if (host) {
      const client = window.supabase.createClient(project, key);
      const { data } = await client.auth.getSession();
      if (!data.session) throw new Error('Sign in to the Manager, then reopen this call.');
      headers.Authorization = 'Bearer ' + data.session.access_token;
    }

    const response = await fetch(project + '/functions/v1/doug-live-booking', {
      method: 'POST', headers,
      body: JSON.stringify({ action, ...(host ? { booking: identity.slice(5) } : { token: identity }), ...args }),
    });
    const result = await response.json();
    if (!response.ok || result.error) throw new Error(result.error || 'Booking is temporarily unavailable.');
    return result;
  }

  const days = document.getElementById('booking-days');
  const times = document.getElementById('booking-times');
  const monthLabel = document.getElementById('booking-month');
  const previous = document.getElementById('previous-month');
  const next = document.getElementById('next-month');
  const timeSection = document.getElementById('times');
  const details = document.getElementById('details');
  const submit = form.querySelector('[type=submit]');
  const addCalendar = document.getElementById('add-calendar');
  const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York' });
  const monthFormat = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const dayFormat = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const timeFormat = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York' });
  const slotsByDay = new Map();
  let visibleMonth;
  let lastMonth;
  let firstMonth;
  let selectedDay;
  let selectedSlot;
  let confirmedBooking;
  let qaInvitation = false;

  function monthStart(day) {
    return new Date(day.slice(0, 7) + '-01T00:00:00Z');
  }

  function dayDate(day) {
    return new Date(day + 'T00:00:00Z');
  }

  function drawMonth() {
    const year = visibleMonth.getUTCFullYear();
    const month = visibleMonth.getUTCMonth();
    monthLabel.textContent = monthFormat.format(visibleMonth);
    previous.disabled = visibleMonth <= firstMonth;
    next.disabled = visibleMonth >= lastMonth;
    days.replaceChildren();
    for (let gap = 0; gap < visibleMonth.getUTCDay(); gap++) days.append(document.createElement('span'));
    const dayCount = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    for (let date = 1; date <= dayCount; date++) {
      const day = new Date(Date.UTC(year, month, date));
      const key = day.toISOString().slice(0, 10);
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = date;
      button.className = 'calendar-day';
      button.disabled = !slotsByDay.has(key);
      button.setAttribute('aria-label', dayFormat.format(day));
      button.setAttribute('aria-pressed', String(key === selectedDay));
      button.onclick = () => {
        selectedDay = key;
        selectedSlot = null;
        days.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        drawTimes();
      };
      days.append(button);
    }
  }

  function drawTimes() {
    timeSection.hidden = !selectedDay;
    details.hidden = !selectedSlot;
    times.replaceChildren();
    if (!selectedDay) return;
    document.getElementById('slot-heading').textContent = dayFormat.format(dayDate(selectedDay));
    for (const slot of slotsByDay.get(selectedDay)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = timeFormat.format(new Date(slot));
      button.setAttribute('aria-pressed', String(slot === selectedSlot));
      button.onclick = () => {
        selectedSlot = slot;
        times.querySelector('[aria-pressed=true]')?.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-pressed', 'true');
        details.hidden = false;
      };
      times.append(button);
    }
  }

  function moveMonth(offset) {
    const target = new Date(Date.UTC(visibleMonth.getUTCFullYear(), visibleMonth.getUTCMonth() + offset, 1));
    if (target < firstMonth || target > lastMonth) return;
    visibleMonth = target;
    selectedDay = null;
    selectedSlot = null;
    drawMonth();
    drawTimes();
  }

  previous.onclick = () => moveMonth(-1);
  next.onclick = () => moveMonth(1);

  function render(data) {
    qaInvitation=data.qa===true;
    submit.hidden=qaInvitation;
    form.hidden = true;
    controls.hidden = true;
    addCalendar.hidden = true;
    status.classList.toggle('booking-confirmed', Boolean(data.booking));
    if (data.booking) {
      const { method, slot, completed } = data.booking;
      confirmedBooking = data.booking;
      heading.textContent = completed ? 'Appointment complete' : 'Booking confirmed';
      status.textContent = completed ? 'Your call with your DPA specialist is complete.'
        : `Your ${method === 'video' ? 'video call' : 'phone call'} is booked for ${formatter.format(new Date(slot))} ET.`;
      controls.hidden = completed || method !== 'video';
      addCalendar.hidden = completed;
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      return;
    }

    slotsByDay.clear();
    for (const slot of [...new Set(data.slots || [])].sort((a, b) => Date.parse(a) - Date.parse(b))) {
      const key = dateKey.format(new Date(slot));
      if (!slotsByDay.has(key)) slotsByDay.set(key, []);
      slotsByDay.get(key).push(slot);
    }
    heading.textContent = qaInvitation?'QA booking invitation':'Choose your appointment';
    status.textContent = slotsByDay.size ? 'All appointment times are Eastern.' : 'No times are available yet. Please check back soon.';
    if(qaInvitation)status.textContent='QA calendar · review only. No appointment can be reserved.';
    if (!slotsByDay.size) return;
    const availableDays = [...slotsByDay.keys()];
    firstMonth = monthStart(dateKey.format(new Date()));
    lastMonth = monthStart(availableDays.at(-1));
    visibleMonth = visibleMonth >= firstMonth && visibleMonth <= lastMonth ? visibleMonth : monthStart(availableDays[0]);
    if (!slotsByDay.has(selectedDay)) selectedDay = null;
    selectedSlot = null;
    drawMonth();
    drawTimes();
    form.hidden = false;
  }

  addCalendar.onclick = () => {
    const { method, slot } = confirmedBooking;
    const start = new Date(slot);
    const end = new Date(start.getTime() + 30 * 60 * 1000);
    const calendarDate = date => date.toISOString().replace(/[-:]|\.\d{3}/g, '');
    const location = method === 'video' ? 'Video call' : 'Phone call';
    const calendar = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//DPA Help Center//Booking//EN', 'BEGIN:VEVENT',
      'UID:' + calendarDate(start) + '@dpahelpcenter.com', 'DTSTAMP:' + calendarDate(new Date()),
      'DTSTART:' + calendarDate(start), 'DTEND:' + calendarDate(end),
      'SUMMARY:Appointment with your DPA specialist', 'LOCATION:' + location,
      'DESCRIPTION:See your booking confirmation for call details.', 'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
    const download = document.createElement('a');
    download.href = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }));
    download.download = 'dpa-specialist-appointment.ics';
    download.click();
    setTimeout(() => URL.revokeObjectURL(download.href), 1000);
  };

  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (qaInvitation || !selectedSlot || submit.disabled) return;
    submit.disabled = true;
    form.inert = true;
    try {
      render(await request('book', { slot: selectedSlot, method: form.elements.method.value }));
    } catch (error) {
      try { render(await request('list')); } catch {}
      if (!confirmedBooking) status.textContent = error.message;
    } finally {
      submit.disabled = false;
      form.inert = false;
    }
  });

  join.addEventListener('click', async () => {
    join.disabled = true;
    try {
      const credentials = await request(host ? 'host' : 'join');
      const { Room, RoomEvent } = window.LivekitClient;
      liveRoom = new Room();
      liveRoom.on(RoomEvent.TrackSubscribed, track => participants.append(track.attach()));
      liveRoom.on(RoomEvent.TrackUnsubscribed, track => track.detach().forEach(element => element.remove()));
      liveRoom.on(RoomEvent.Disconnected, () => {
        participants.replaceChildren();
        join.hidden = false;
        leave.hidden = true;
      });
      await liveRoom.connect(credentials.url, credentials.token, { autoSubscribe: true });
      await liveRoom.startAudio();
      await liveRoom.localParticipant.enableCameraAndMicrophone();
      status.textContent = 'Connected to your video call.';
      join.hidden = true;
      leave.hidden = false;
    } catch (error) {
      await liveRoom?.disconnect().catch(() => {});
      status.textContent = error.message;
    } finally { join.disabled = false; }
  });
  leave.addEventListener('click', async () => {
    await liveRoom?.disconnect();
    status.textContent = 'You left the call.';
  });

  if (host) {
    heading.textContent = 'Video call';
    status.textContent = 'Join your scheduled video call.';
    controls.hidden = false;
  } else {
    request('list').then(render).catch(error => { status.textContent = error.message; });
  }
})();
